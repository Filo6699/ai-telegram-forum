import { GrammyError, type Api } from "grammy";
import { cfg } from "../config/env.ts";
import { getTopic, listTopics, setIcon } from "../storage/db.ts";

/**
 * What a topic's icon says at a glance in the topic list: the agent is
 * working, it needs the user, it's done for now, or nothing has happened for
 * `TOPIC_CLOSED_AFTER_HOURS`.
 */
export type TopicMood = "working" | "waiting" | "done" | "closed";

/** What the session itself is doing; the icon is derived from this plus the user's open debts. */
type Phase = "working" | "background" | "idle" | "closed";

interface IconState {
  phase?: Phase;
  /** Button prompts (permissions, blocking questions) still on screen. */
  prompts: number;
  /** The agent asked something only the user can answer, and the user hasn't written since. */
  asked: boolean;
}

const SWEEP_INTERVAL_MS = 5 * 60_000;
/** Topics from before icons existed that still get one: the most recently active. */
const BACKFILL_LIMIT = 50;
// Telegram throttles edits in a group to roughly 20 a minute.
const BACKFILL_GAP_MS = 3_500;

let api: Api | null = null;
let iconIds: Promise<Map<string, string>> | null = null;
const states = new Map<number, IconState>();
const queues = new Map<number, Promise<void>>();

function state(threadId: number): IconState {
  let s = states.get(threadId);
  if (!s) states.set(threadId, (s = { prompts: 0, asked: false }));
  return s;
}

/** The order is the point: a pending button outranks everything, and two silent days outrank an old question. */
function moodOf(s: IconState): TopicMood | null {
  if (s.prompts > 0) return "waiting";
  if (s.phase === "working") return "working";
  if (s.phase === "closed") return "closed";
  if (s.asked) return "waiting";
  if (s.phase === "background") return "working";
  if (s.phase === "idle") return "done";
  return null;
}

/** The session started, finished, or is still busy with background tasks. */
export function setPhase(threadId: number, phase: Phase): Promise<void> {
  state(threadId).phase = phase;
  return apply(threadId);
}

/** A delivered message the agent marked as needing the user before it can go on. */
export function markAsked(threadId: number): void {
  state(threadId).asked = true;
  apply(threadId);
}

/** The user wrote in the topic, so whatever was asked has been answered. */
export function markHeard(threadId: number): void {
  const s = states.get(threadId);
  if (!s?.asked) return;
  s.asked = false;
  apply(threadId);
}

/** A button prompt the agent is blocked on appeared; pair with `promptClosed`. */
export function promptOpened(threadId: number): void {
  state(threadId).prompts++;
  apply(threadId);
}

export function promptClosed(threadId: number): void {
  const s = state(threadId);
  s.prompts = Math.max(0, s.prompts - 1);
  apply(threadId);
}

const bare = (emoji: string) => emoji.replace(/️/g, "");

/** Telegram lets a bot use only its fixed set of topic icons, each addressed by a custom emoji id. */
function loadIconIds(): Promise<Map<string, string>> {
  iconIds ??= api!.getForumTopicIconStickers().then((stickers) => {
    const ids = new Map<string, string>();
    for (const s of stickers) if (s.emoji && s.custom_emoji_id) ids.set(bare(s.emoji), s.custom_emoji_id);
    for (const [mood, emoji] of Object.entries(cfg.topicIcons ?? {})) {
      if (!ids.has(bare(emoji))) {
        console.warn(`[icon] ${emoji} (${mood}) is not a forum topic icon. Available: ${[...ids.keys()].join(" ")}`);
      }
    }
    return ids;
  }, (err) => {
    iconIds = null;
    throw err;
  });
  return iconIds;
}

/** Edits are serialized per topic so a slow one can't land after its successor. */
function apply(threadId: number): Promise<void> {
  if (!api || !cfg.topicIcons) return Promise.resolve();
  const next = (queues.get(threadId) ?? Promise.resolve()).then(() => sync(threadId));
  queues.set(threadId, next);
  void next.finally(() => {
    if (queues.get(threadId) === next) queues.delete(threadId);
  });
  return next;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms).unref());

async function sync(threadId: number, attempt = 0): Promise<void> {
  const s = states.get(threadId);
  const mood = s && moodOf(s);
  const topic = getTopic(threadId);
  // Every edit counts against the chat's flood limit, so never repeat one.
  if (!mood || !topic || topic.icon === mood || !api || !cfg.topicIcons) return;
  try {
    const id = (await loadIconIds()).get(bare(cfg.topicIcons[mood]));
    if (!id) return;
    await api.editForumTopic(cfg.chatId, threadId, { icon_custom_emoji_id: id });
    setIcon(threadId, mood);
  } catch (err) {
    const d = err instanceof GrammyError ? err.description.toUpperCase() : "";
    // Already showing it, or the topic is gone: either way there's nothing to retry.
    if (d.includes("TOPIC_NOT_MODIFIED") || d.includes("TOPIC_ID_INVALID") || d.includes("TOPIC_DELETED")) {
      setIcon(threadId, mood);
    } else if (err instanceof GrammyError && err.error_code === 429 && attempt < 3) {
      // Flood control: back off a full minute (longer if Telegram asks), then
      // set whatever the topic needs by then.
      await sleep(Math.max(err.parameters.retry_after ?? 0, 60) * 1000);
      await sync(threadId, attempt + 1);
    } else {
      console.warn(`[icon] setting ${mood} on topic ${threadId} failed:`, String(err));
    }
  }
}

/**
 * Mark topics silent for `TOPIC_CLOSED_AFTER_HOURS` as closed. Only the icon
 * changes: closing the topic for real pushes a notification. `busy` says a
 * live session still has work in flight, which no silence overrides.
 */
async function sweepOnce(busy: (threadId: number) => boolean | undefined): Promise<void> {
  const cutoff = Date.now() - cfg.topicClosedAfterMs;
  const topics = listTopics().sort((a, b) => b.last_activity - a.last_activity);
  const recent = new Set(topics.slice(0, BACKFILL_LIMIT).map((t) => t.thread_id));
  for (const t of topics) {
    const live = busy(t.thread_id);
    if (live || states.get(t.thread_id)?.phase === "working") continue;
    const stale = t.last_activity < cutoff;
    if (!t.icon) {
      // From before icons existed: only the most recent few, and paced, since
      // every edit is a service message and a long backlog would flood the chat.
      if (!recent.has(t.thread_id) || states.get(t.thread_id)?.phase) continue;
      await setPhase(t.thread_id, stale ? "closed" : "idle");
      if (getTopic(t.thread_id)?.icon) await sleep(BACKFILL_GAP_MS);
    } else if (stale) {
      if (t.icon !== "closed") await setPhase(t.thread_id, "closed");
    } else if (t.icon === "working" && live === undefined && !states.get(t.thread_id)?.phase) {
      // Left over from before a restart: no session is running it any more.
      await setPhase(t.thread_id, "idle");
    }
  }
}

/**
 * Start keeping topic icons in step with their sessions. `busy` reports a
 * live session's state, or undefined when the topic has none.
 */
export function startTopicIcons(botApi: Api, busy: (threadId: number) => boolean | undefined): void {
  if (!cfg.topicIcons) return;
  api = botApi;
  void loadIconIds().catch((err) => console.warn("[icon] loading topic icons failed:", String(err)));
  let sweeping = false;
  // A paced backfill can outlast the interval; never run two at once.
  const sweep = async () => {
    if (sweeping) return;
    sweeping = true;
    await sweepOnce(busy).catch((err) => console.warn("[icon] sweep failed:", String(err)));
    sweeping = false;
  };
  void sweep();
  setInterval(sweep, SWEEP_INTERVAL_MS).unref();
}
