import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { codexRequest } from "./app-server.ts";
import { backfillCodexTurnTier, codexTurnTiers } from "../../storage/db.ts";
import {
  estimateCodexCredits,
  estimateCodexWeeklyPercent,
  type CodexTokenBreakdown,
} from "./quota.ts";
import type { ServiceTier } from "../../config/service-tier.ts";
import { CodexResponseUsage } from "./token-usage.ts";
import { codexRolloutIndex } from "./rollout-index.ts";

const BASELINE_TOKENS = 12_000;

interface ThreadReadResult {
  thread?: { path?: string | null } | null;
}

const rolloutPaths = new Map<string, string>();
const rolloutReads = new Map<string, Promise<string[]>>();
const rolloutCache = new Map<string, { dev: number; ino: number; offset: number; lines: string[] }>();
const MAX_CACHED_ROLLOUTS = 64;

export function rememberCodexRolloutPath(sessionId: string, path: string | null | undefined): void {
  if (path) rolloutPaths.set(sessionId, path);
}

interface TokenUsage extends CodexTokenBreakdown {
  total_tokens?: number;
}

interface RolloutLine {
  type?: string;
  timestamp?: string;
  payload?: {
    type?: string;
    model?: string | null;
    turn_id?: string;
    service_tier?: string | null;
    item?: {
      type?: string;
      receiver_thread_ids?: unknown;
    };
    info?: {
      total_token_usage?: TokenUsage;
      last_token_usage?: TokenUsage;
      model_context_window?: number | null;
    } | null;
  };
}

export interface ParsedCodexRollout {
  usage: CodexSessionUsage | null;
  childThreadIds: string[];
  childServiceTiers: Map<string, ServiceTier>;
  untrackedTurnIds: string[];
}

export interface CodexSessionUsage {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  contextUsedPercent: number | null;
  estimatedWeeklyPercent: number | null;
}

interface ParseOptions {
  turnTiers?: ReadonlyMap<string, ServiceTier>;
  /** Best effort for turns recorded before this broker tracked their tier. */
  fallbackTier?: ServiceTier;
}

const nativeServiceTier = (value: string | null | undefined): Exclude<ServiceTier, null> | undefined =>
  value === "fast" || value === "priority"
    ? "fast"
    : value === "default" || value === null
      ? "default"
      : undefined;

class SessionUsageParser {
  private model: string | null = null;
  private serviceTier: ServiceTier;
  private tokens = new CodexResponseUsage();
  private estimatedCredits = 0;
  private pricedResponses = 0;
  private contextUsedPercent: number | null = null;
  private responses = 0;
  private children = new Map<string, ServiceTier>();
  private untrackedTurns = new Set<string>();
  private startedAt: string | null = null;

  constructor(private options: ParseOptions = {}) {
    this.serviceTier = options.fallbackTier ?? null;
  }

  line(line: string): void {
    const hasMetadata = line.includes('"session_meta"');
    const hasUsage = line.includes('"token_count"') || line.includes('"turn_context"');
    const hasChildren = line.includes('"CollabAgentToolCall"');
    if (!hasMetadata && !hasUsage && !hasChildren) return;
    let record: RolloutLine;
    try {
      record = JSON.parse(line) as RolloutLine;
    } catch {
      return;
    }
    if (record.type === "session_meta") {
      this.startedAt ??= record.timestamp ?? null;
      return;
    }
    // Forked rollouts can contain copied parent records. Their timestamps
    // precede the fork's own header; they did not consume tokens in this child.
    if (this.startedAt && record.timestamp && record.timestamp < this.startedAt) return;
    if (record.payload?.item?.type === "CollabAgentToolCall") {
      for (const id of Array.isArray(record.payload.item.receiver_thread_ids)
        ? record.payload.item.receiver_thread_ids
        : []) {
        if (typeof id === "string" && id) this.children.set(id, this.serviceTier);
      }
    }
    if (!hasUsage) return;
    if (record.type === "turn_context") {
      this.model = record.payload?.model ?? this.model;
      const turnId = record.payload?.turn_id;
      const recordedTier = turnId ? this.options.turnTiers?.get(turnId) : undefined;
      const rolloutTier = nativeServiceTier(record.payload?.service_tier);
      this.serviceTier =
        rolloutTier ??
        recordedTier ??
        this.options.fallbackTier ??
        null;
      if (turnId && rolloutTier === undefined && recordedTier === undefined) {
        this.untrackedTurns.add(turnId);
      }
      return;
    }
    if (record.type !== "event_msg" || record.payload?.type !== "token_count") return;
    const info = record.payload.info;
    const last = info?.last_token_usage;
    if (!last) return;
    if (!this.tokens.add(last, info?.total_token_usage)) return;
    this.responses++;

    if (this.model) {
      const credits = estimateCodexCredits(last, this.model, this.serviceTier);
      if (credits !== null) {
        this.estimatedCredits += credits;
        this.pricedResponses++;
      }
    }

    const contextTokens = last.total_tokens;
    const contextWindow = info?.model_context_window;
    if (
      Number.isFinite(contextTokens) &&
      Number.isFinite(contextWindow) &&
      contextWindow! > BASELINE_TOKENS
    ) {
      const effective = contextWindow! - BASELINE_TOKENS;
      const used = Math.max(0, contextTokens! - BASELINE_TOKENS);
      this.contextUsedPercent = Math.round(Math.min(100, (used / effective) * 100));
    }
  }

  result(): CodexSessionUsage | null {
    if (!this.responses) return null;
    return {
      totalTokens: this.tokens.totalTokens,
      inputTokens: this.tokens.inputTokens,
      outputTokens: this.tokens.outputTokens,
      contextUsedPercent: this.contextUsedPercent,
      estimatedWeeklyPercent:
        this.pricedResponses === this.responses
          ? estimateCodexWeeklyPercent(this.estimatedCredits)
          : null,
    };
  }

  childThreadIds(): string[] {
    return [...this.children.keys()];
  }

  childServiceTiers(): Map<string, ServiceTier> {
    return this.children;
  }

  untrackedTurnIds(): string[] {
    return [...this.untrackedTurns];
  }
}

const usageMarker = /"(?:session_meta|turn_context|token_count|CollabAgentToolCall)"/;

function couldContainUsage(prefix: string): boolean {
  // Most of a large rollout is tool output and compaction checkpoints. Those
  // may themselves quote token_count JSON, so filter by the record envelope.
  const type = /^\{"timestamp":"[^"]+","type":"([^"]+)"/.exec(prefix)?.[1];
  return !type || type === "event_msg" || type === "turn_context" || type === "session_meta";
}

async function refreshUsageLines(path: string): Promise<string[]> {
  const { dev, ino, size } = await stat(path);
  let cached = rolloutCache.get(path);
  if (!cached || cached.dev !== dev || cached.ino !== ino || cached.offset > size) {
    cached = { dev, ino, offset: 0, lines: [] };
  }
  if (cached.offset < size) {
    const input = createReadStream(path, { start: cached.offset, end: size - 1, highWaterMark: 256 * 1024 });
    const added: string[] = [];
    let parts: Buffer[] | null = [];
    let readOffset = cached.offset;
    let completeOffset = cached.offset;
    for await (const chunk of input) {
      let start = 0;
      while (start < chunk.length) {
        const newline = chunk.indexOf(10, start);
        const end = newline === -1 ? chunk.length : newline;
        if (parts?.length === 0 && !couldContainUsage(chunk.toString("utf8", start, Math.min(start + 128, end)))) {
          parts = null;
        }
        if (parts) parts.push(chunk.subarray(start, end));
        if (newline === -1) break;
        if (parts) {
          const line = Buffer.concat(parts).toString();
          if (usageMarker.test(line)) added.push(line);
        }
        start = newline + 1;
        completeOffset = readOffset + start;
        parts = [];
      }
      readOffset += chunk.length;
    }
    // Only complete records enter the cache. A partial line is read again
    // after Codex finishes appending it.
    cached.lines = cached.lines.concat(added);
    cached.offset = completeOffset;
  }
  rolloutCache.delete(path);
  rolloutCache.set(path, cached);
  if (rolloutCache.size > MAX_CACHED_ROLLOUTS) rolloutCache.delete(rolloutCache.keys().next().value!);
  return cached.lines;
}

/** Parse all native response usage in one append-only rollout. */
export function parseCodexRollout(text: string, options: ParseOptions = {}): ParsedCodexRollout {
  const parser = new SessionUsageParser(options);
  for (const line of text.split("\n")) parser.line(line);
  return {
    usage: parser.result(),
    childThreadIds: parser.childThreadIds(),
    childServiceTiers: parser.childServiceTiers(),
    untrackedTurnIds: parser.untrackedTurnIds(),
  };
}

export function parseCodexSessionUsage(
  text: string,
  options: ParseOptions = {},
): CodexSessionUsage | null {
  return parseCodexRollout(text, options).usage;
}

async function readRolloutUsage(path: string, options: ParseOptions): Promise<ParsedCodexRollout> {
  const earlierRead = rolloutReads.get(path);
  const reading = (async () => {
    await earlierRead?.catch(() => {});
    return refreshUsageLines(path);
  })();
  rolloutReads.set(path, reading);
  const parser = new SessionUsageParser(options);
  try {
    for (const line of await reading) parser.line(line);
  } finally {
    if (rolloutReads.get(path) === reading) rolloutReads.delete(path);
  }
  return {
    usage: parser.result(),
    childThreadIds: parser.childThreadIds(),
    childServiceTiers: parser.childServiceTiers(),
    untrackedTurnIds: parser.untrackedTurnIds(),
  };
}

/** Add native usage from a parent rollout and its child-agent rollouts. */
export function mergeCodexSessionUsage(usages: CodexSessionUsage[]): CodexSessionUsage | null {
  if (!usages.length) return null;
  const first = usages[0]!;
  return {
    totalTokens: usages.reduce((sum, usage) => sum + usage.totalTokens, 0),
    inputTokens: usages.reduce((sum, usage) => sum + usage.inputTokens, 0),
    outputTokens: usages.reduce((sum, usage) => sum + usage.outputTokens, 0),
    // Context occupancy belongs to the parent conversation, whose usage is
    // intentionally first in the list. Child contexts must not be added.
    contextUsedPercent: first.contextUsedPercent,
    estimatedWeeklyPercent: usages.every((usage) => usage.estimatedWeeklyPercent !== null)
      ? usages.reduce((sum, usage) => sum + usage.estimatedWeeklyPercent!, 0)
      : null,
  };
}

async function rolloutPath(sessionId: string): Promise<string | null> {
  const cached = rolloutPaths.get(sessionId);
  if (cached) return cached;
  const result = await codexRequest<ThreadReadResult>("thread/read", {
    threadId: sessionId,
    includeTurns: false,
  }).catch((err) => {
    // Telegram topics can outlive the local Codex rollout. Their SQLite
    // totals are still usable, and no attempt to resume is needed for usage.
    if (err instanceof Error && err.message === `thread not loaded: ${sessionId}`) return null;
    throw err;
  });
  const path = result?.thread?.path ?? null;
  rememberCodexRolloutPath(sessionId, path);
  return path;
}

/** Native cumulative usage and current context occupancy for a Codex thread tree. */
export async function fetchCodexSessionUsage(
  sessionId: string,
  fallbackTier: ServiceTier = null,
  visited = new Set<string>(),
): Promise<CodexSessionUsage | null> {
  if (visited.has(sessionId)) return null;
  const rootPath = await rolloutPath(sessionId);
  if (!rootPath) return null;
  let index: Awaited<ReturnType<typeof codexRolloutIndex>> = null;
  try {
    index = await codexRolloutIndex(rootPath);
    for (const [id, path] of index?.paths ?? []) rolloutPaths.set(id, path);
  } catch (err) {
    console.warn("[usage] indexing Codex child rollouts failed:", String(err));
  }

  const pending = [{ sessionId, path: rootPath, fallbackTier }];
  const usages: CodexSessionUsage[] = [];

  while (pending.length) {
    const current = pending.shift()!;
    if (visited.has(current.sessionId)) continue;

    let parsed: ParsedCodexRollout;
    try {
      parsed = await readRolloutUsage(current.path, {
        turnTiers: codexTurnTiers(current.sessionId),
        fallbackTier: current.fallbackTier,
      });
    } catch (err) {
      console.warn(`[usage] reading Codex rollout ${current.sessionId} failed:`, String(err));
      continue;
    }
    visited.add(current.sessionId);
    // Freeze a best-effort tier for old turns. Otherwise switching presets
    // would reprice the entire prior session on every status refresh.
    for (const turnId of parsed.untrackedTurnIds) {
      backfillCodexTurnTier(current.sessionId, turnId, current.fallbackTier ?? "default");
    }
    if (parsed.usage) usages.push(parsed.usage);

    const children = new Set([...parsed.childThreadIds, ...(index?.children.get(current.sessionId) ?? [])]);
    for (const childId of children) {
      if (visited.has(childId)) continue;
      try {
        const childPath = await rolloutPath(childId);
        if (childPath) {
          pending.push({
            sessionId: childId,
            path: childPath,
            fallbackTier: parsed.childServiceTiers.get(childId) ?? current.fallbackTier,
          });
        }
      } catch (err) {
        // A child can still be starting when the parent status line refreshes.
        // It will be discovered again on the next refresh.
        console.warn(`[usage] reading Codex child ${childId} failed:`, String(err));
      }
    }
  }

  return mergeCodexSessionUsage(usages);
}
