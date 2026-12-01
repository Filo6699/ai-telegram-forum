import { GrammyError, HttpError, type Api } from "grammy";
import { cfg } from "../config/env.ts";
import { getTopic, listTopics, setMood, setTitle } from "../storage/db.ts";

/**
 * What a topic's name says at a glance in the topic list: the agent is
 * working, it needs the user, it's done for now, or nothing has happened for
 * `TOPIC_CLOSED_AFTER_HOURS`. It shows as a mark in front of the title.
 */
export type TopicMood = "working" | "waiting" | "done" | "closed";

/** What the session itself is doing; the mood is derived from this plus the user's open debts. */
type Phase = "working" | "background" | "idle" | "closed";

interface MoodState {
  phase?: Phase;
  /** Button prompts (permissions, blocking questions) still on screen. */
  prompts: number;
  /** The agent asked something only the user can answer, and the user hasn't written since. */
  asked: boolean;
}

const SWEEP_INTERVAL_MS = 5 * 60_000;
/** Topics from before marks existed that still get one: the most recently active. */
const BACKFILL_LIMIT = 50;
// Telegram throttles edits in a group to roughly 20 a minute.
const BACKFILL_GAP_MS = 3_500;
/** Telegram's limit on a topic name. */
const MAX_NAME = 128;

let api: Api | null = null;
/**
 * How long a mood must hold before the name follows. A background task that
 * reports back opens and closes a turn within seconds; without the wait every
 * report would be two renames, each a line in the topic.
 */
let settleMs = 10_000;
const settling = new Map<number, { timer: ReturnType<typeof setTimeout>; done: Promise<void>; resolve: () => void }>();
const states = new Map<number, MoodState>();
const queues = new Map<number, Promise<void>>();

function state(threadId: number): MoodState {
  let s = states.get(threadId);
  if (!s) states.set(threadId, (s = { prompts: 0, asked: false }));
  return s;
}

/**
 * The order is the point: a pending button outranks everything, and an
 * unanswered question outranks whatever the agent gets on with meanwhile —
 * the topic is waiting on the user until they write.
 */
function moodOf(s: MoodState): TopicMood | null {
  if (s.prompts > 0) return "waiting";
  if (s.phase === "closed") return "closed";
  if (s.asked) return "waiting";
  if (s.phase === "working") return "working";
  if (s.phase === "background") return "working";
  if (s.phase === "idle") return "done";
  return null;
}

/** The session started, finished, or is still busy with background tasks. */
export function setPhase(threadId: number, phase: Phase, delay = settleMs): Promise<void> {
  state(threadId).phase = phase;
  return settle(threadId, delay);
}

/** A delivered message the agent marked as needing the user before it can go on. */
export function markAsked(threadId: number): void {
  state(threadId).asked = true;
  void settle(threadId);
}

/** The user wrote in the topic, so whatever was asked has been answered. */
export function markHeard(threadId: number): void {
  const s = states.get(threadId);
  if (!s?.asked) return;
  s.asked = false;
  void settle(threadId);
}

/** A button prompt the agent is blocked on appeared; pair with `promptClosed`. */
export function promptOpened(threadId: number): void {
  state(threadId).prompts++;
  void settle(threadId);
}

export function promptClosed(threadId: number): void {
  const s = state(threadId);
  s.prompts = Math.max(0, s.prompts - 1);
  void settle(threadId);
}

/**
 * Give the topic a new title, keeping its mark. Goes through the same queue
 * as mood changes so neither can overwrite the other with a stale name.
 */
export function retitle(botApi: Api, threadId: number, title: string): Promise<void> {
  return enqueue(threadId, async () => {
    const mood = getTopic(threadId)?.mood ?? null;
    try {
      await rename(botApi, threadId, name(title, mood));
      setTitle(threadId, title);
    } catch (err) {
      console.warn(`[topic] retitling topic ${threadId} failed:`, String(err));
    }
  });
}

/** The stored title stays bare; only Telegram sees the mark. */
function name(title: string, mood: TopicMood | null): string {
  const mark = mood && cfg.topicMarks?.[mood] ? `${cfg.topicMarks[mood]} ` : "";
  const room = MAX_NAME - [...mark].length;
  const chars = [...title];
  return mark + (chars.length > room ? chars.slice(0, room - 1).join("") + "…" : title);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms).unref());

/** Rename, treating an unchanged name as done and waiting out flood control and network blips. */
async function rename(botApi: Api, threadId: number, value: string, attempt = 0): Promise<void> {
  try {
    await botApi.editForumTopic(cfg.chatId, threadId, { name: value });
  } catch (err) {
    if (err instanceof HttpError && attempt < 3) {
      // The network blinked; a missed rename would leave the mark stale until the next change.
      await sleep(5_000);
      return rename(botApi, threadId, value, attempt + 1);
    }
    if (!(err instanceof GrammyError)) throw err;
    if (err.description.toUpperCase().includes("TOPIC_NOT_MODIFIED")) return;
    if (err.error_code !== 429 || attempt >= 3) throw err;
    // Back off a full minute (longer if Telegram asks), then try again.
    const wait = Math.max(err.parameters.retry_after ?? 0, 60);
    console.warn(`[topic] renaming topic ${threadId} hit flood control, retrying in ${wait}s`);
    await sleep(wait * 1000);
    await rename(botApi, threadId, value, attempt + 1);
  }
}

/** Sync once the topic's mood has held for `delay`; resolves when that sync is done. */
function settle(threadId: number, delay = settleMs): Promise<void> {
  const prev = settling.get(threadId);
  if (prev) clearTimeout(prev.timer);
  let resolve = prev?.resolve;
  const done = prev?.done ?? new Promise<void>((r) => (resolve = r));
  const timer = setTimeout(() => {
    settling.delete(threadId);
    void enqueue(threadId, () => sync(threadId)).then(resolve);
  }, delay);
  timer.unref();
  settling.set(threadId, { timer, done, resolve: resolve! });
  return done;
}

/** Edits are serialized per topic so a slow one can't land after its successor. */
function enqueue(threadId: number, task: () => Promise<void>): Promise<void> {
  const next = (queues.get(threadId) ?? Promise.resolve()).then(task);
  queues.set(threadId, next);
  void next.finally(() => {
    if (queues.get(threadId) === next) queues.delete(threadId);
  });
  return next;
}

async function sync(threadId: number): Promise<void> {
  const s = states.get(threadId);
  const mood = s && moodOf(s);
  const topic = getTopic(threadId);
  // Every rename is a service line in the topic, so never repeat one.
  if (!api || !cfg.topicMarks || !mood || !topic || topic.mood === mood) return;
  try {
    await rename(api, threadId, name(topic.title, mood));
    setMood(threadId, mood);
  } catch (err) {
    const d = err instanceof GrammyError ? err.description.toUpperCase() : "";
    // The topic is gone: there's nothing to retry.
    if (d.includes("TOPIC_ID_INVALID") || d.includes("TOPIC_DELETED")) setMood(threadId, mood);
    else console.warn(`[topic] marking topic ${threadId} ${mood} failed:`, String(err));
  }
}

/**
 * Mark topics silent for `TOPIC_CLOSED_AFTER_HOURS` as closed. Only the name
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
    if (!t.mood) {
      // From before marks existed: only the most recent few, and paced, since
      // every rename is a service message and a long backlog would flood the chat.
      if (!recent.has(t.thread_id) || states.get(t.thread_id)?.phase) continue;
      await setPhase(t.thread_id, stale ? "closed" : "idle", 0);
      if (getTopic(t.thread_id)?.mood) await sleep(BACKFILL_GAP_MS);
    } else if (stale) {
      if (t.mood !== "closed") await setPhase(t.thread_id, "closed", 0);
    } else if (t.mood === "working" && live === undefined && !states.get(t.thread_id)?.phase) {
      // Left over from before a restart: no session is running it any more.
      await setPhase(t.thread_id, "idle", 0);
    }
  }
}

/**
 * Start keeping topic names in step with their sessions. `busy` reports a
 * live session's state, or undefined when the topic has none.
 */
export function startTopicStatus(
  botApi: Api,
  busy: (threadId: number) => boolean | undefined,
  opts: { settleMs?: number } = {},
): void {
  if (!cfg.topicMarks) return;
  api = botApi;
  settleMs = opts.settleMs ?? settleMs;
  let sweeping = false;
  // A paced backfill can outlast the interval; never run two at once.
  const sweep = async () => {
    if (sweeping) return;
    sweeping = true;
    await sweepOnce(busy).catch((err) => console.warn("[topic] status sweep failed:", String(err)));
    sweeping = false;
  };
  void sweep();
  setInterval(sweep, SWEEP_INTERVAL_MS).unref();
}
