import type { Query } from "@anthropic-ai/claude-agent-sdk";
import type { Bot } from "grammy";
import type { Effort } from "../config/effort.ts";
import type { Model } from "../config/model.ts";
import type { ServiceTier } from "../config/service-tier.ts";
import type { Provider } from "../config/provider.ts";
import type { OpenRouterSettings } from "../config/openrouter-settings.ts";
import type { ImagePart } from "../telegram/media.ts";
import type { TgChannel } from "../telegram/tg-tools.ts";
import type { Usage } from "./usage.ts";

export interface AgentInput {
  text: string;
  images: ImagePart[];
  replyTo?: { messageId: number; text: string };
}

export interface AgentSettings {
  sessionId: string | null;
  effort: Effort;
  model: Model;
  serviceTier: ServiceTier;
  openrouter: OpenRouterSettings | null;
}

export interface AgentTurnResult {
  /** The dedicated capacity recovery hook will deliver this failure. */
  recoveringCapacity?: boolean;
  /** Provider reset hint when account usage reads are temporarily unavailable. */
  quotaResetsAt?: string | null;
  ok: boolean;
  usage: Usage;
  failure: string | null;
  stopped: boolean;
  sent: number;
  resolvedModel?: string | null;
  /**
   * The provider started this turn by itself and still has background tasks
   * that will start another. Its closing text is a status line, not an answer.
   */
  awaitingTasks?: boolean;
  /**
   * False when the model never answered in this turn — the CLI ran it on its
   * own, with only synthetic replies, as it does under a usage limit. Absent
   * when the provider can't tell.
   */
  progressed?: boolean;
}

export interface AgentSideResult extends AgentTurnResult {
  answer: string;
}

/** One context compaction, manual or automatic. Token counts are context size, when known. */
export interface CompactionResult {
  ok: boolean;
  preTokens: number | null;
  postTokens: number | null;
}

export interface AgentSessionHooks {
  /** `selfStarted`: the provider opened this turn on its own, with nobody in the topic asking. */
  beginTurn(selfStarted?: boolean): Promise<void>;
  session(id: string): void;
  model?(id: string): void;
  text(value: string): void;
  tool(name: string, input?: unknown): void | Promise<void>;
  endTurn(result: AgentTurnResult): Promise<void>;
  /** The provider started compacting the context, by request or on its own. */
  compacting?(): void;
  compacted?(result: CompactionResult): void;
  /** The number of live background tasks changed, in or between turns. */
  backgroundTasks?(count: number): void;
  /** Wait for a capacity retry decision after a failed main turn. */
  recoverCapacity?(failure: string, retries: number, canRetry: boolean): Promise<boolean>;
}

/**
 * Provider-neutral control surface for a native agent session.
 *
 * Provider transcripts are append-only: this layer may append turns and resume
 * sessions, but it never deletes or replaces provider data. `close()` only
 * stops the live runner, and `interrupt()` preserves input queued for later.
 */
export interface AgentSession {
  readonly controlQuery: Query | null;
  /** Background tasks (shells, monitors, agents) the live runner still has
   * going. Each can start a turn of its own when it reports back. */
  readonly backgroundTasks?: number;
  send(input: AgentInput): Promise<void>;
  /** Consume a reply to a native question before adding ordinary prompt instructions. */
  answerQuestion?(messageId: number, input: AgentInput): Promise<boolean>;
  btw(input: AgentInput, onTool: (name: string) => void): Promise<AgentSideResult>;
  interrupt(): Promise<boolean>;
  /**
   * Run a compaction turn through the usual turn hooks. False when a turn is
   * already running. `instructions` steer the summary where the provider allows.
   */
  compact?(instructions: string): Promise<boolean>;
  /** Retry the last capacity failure if no newer user input has superseded it. */
  retryCapacity?(): Promise<boolean>;
  /** Continue a subscription-limited task if no newer input has superseded it. */
  retryQuota?(): Promise<boolean>;
  /**
   * Arm `retryQuota` with a plain continuation of the native session, for a
   * limit this runner didn't see fail itself: a bot restart, or a limit hit by
   * another topic while this one had background work. False without a session.
   */
  queueQuotaContinuation?(): boolean;
  applySettings(settings: AgentSettings): Promise<void>;
  suggestTitle(current: string): Promise<string | null>;
  close(): void;
}

export interface AgentSessionOptions extends AgentSettings {
  bot: Bot;
  threadId: number;
  cwd: string;
  provider: Provider;
  channel: TgChannel;
  hooks: AgentSessionHooks;
}
