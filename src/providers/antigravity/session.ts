import type { Query } from "@anthropic-ai/claude-agent-sdk";
import { fileURLToPath } from "node:url";
import { cfg } from "../../config/env.ts";
import { PENDING_TITLE_MARK } from "../../sessions/cwd.ts";
import type {
  AgentInput,
  AgentSession,
  AgentSessionOptions,
  AgentSettings,
  AgentSideResult,
  AgentTurnResult,
} from "../../sessions/types.ts";
import { zeroUsage, type Usage } from "../../sessions/usage.ts";
import { authorizeTool, clearPermissions, denyPending } from "../../telegram/permission.ts";
import {
  TG_ATTACHMENT_FAILURE_GUIDANCE,
  tgSystemPrompt,
  tgSendDelivered,
  type TgSendArgs,
} from "../../telegram/tg-tools.ts";
import { AcpClient, type AcpNotification, type AcpRequest } from "./acp-client.ts";

// ACP starts MCP servers in the session's cwd, so tsx is passed by location.
const tsxLoader = import.meta.resolve("tsx");
// Same side-effect-free server Codex uses: it acknowledges the call, and the
// broker delivers it from the event stream of the session it owns.
const tgServer = fileURLToPath(new URL("../../codex-tg-server.ts", import.meta.url));

const SIDE_PROMPT = `[Side question. Answer it directly and briefly from what you already know about this session. Don't modify files or run anything with side effects. Your reply is collected automatically: do not call mcp__tg__send.]\n\n`;

/** ACP `session/new` / `session/resume` parameters shared by every session of a topic. */
function sessionParams(threadId: number, cwd: string) {
  return {
    cwd,
    mcpServers: [{
      name: "tg",
      command: process.execPath,
      args: ["--import", tsxLoader, tgServer, "--thread", String(threadId), "--cwd", cwd],
      env: [],
    }],
  };
}

const prompt = (input: AgentInput, prefix = ""): unknown[] => [
  {
    type: "text",
    text: prefix + (input.text.trim() || (input.images.length ? "Examine the attached image." : "")),
  },
  ...input.images.map((image) => ({ type: "image", mimeType: image.mediaType, data: image.data })),
];

/** A tool call as the live status line and permission prompts name it. */
function describeTool(call: any): { name: string; input: Record<string, unknown> } {
  const raw = (call?.rawInput ?? call?.args ?? {}) as Record<string, unknown>;
  const path = call?.locations?.[0]?.path as string | undefined;
  if (typeof raw.ServerName === "string" && typeof raw.ToolName === "string") {
    return {
      name: `mcp__${raw.ServerName}__${raw.ToolName}`,
      input: (raw.Arguments ?? {}) as Record<string, unknown>,
    };
  }
  if (typeof raw.CommandLine === "string") return { name: "Bash", input: { command: raw.CommandLine } };
  if (call?.kind === "edit" || call?.kind === "delete" || call?.kind === "move") {
    return { name: call.kind === "edit" ? "Edit" : String(call.name ?? call.kind), input: { file_path: path, ...raw } };
  }
  return { name: String(call?.name ?? call?.title ?? "tool"), input: path ? { path, ...raw } : raw };
}

const isTgSend = (call: any): boolean =>
  call?.rawInput?.ServerName === "tg" && call?.rawInput?.ToolName === "send";

/**
 * A topic's Antigravity session, driven through `agy acp`.
 *
 * ACP has no steering: a message that arrives mid-turn becomes the next turn,
 * like Codex. One ACP server per topic keeps sessions from sharing a process
 * that one topic's idle timeout would kill.
 */
export class AntigravityAgentSession implements AgentSession {
  private client = new AcpClient();
  private pending: AgentInput[] = [];
  private sessionId: string | null;
  private opening: Promise<string> | null = null;
  private applied: { model: string | null; effort: string | null } = { model: null, effort: null };
  private settings: AgentSettings;
  private running = false;
  private turnActive = false;
  private closed = false;
  private stopped = false;
  private title: string | null = null;
  /** Whether the live ACP process has this topic's session loaded. */
  private opened = false;

  constructor(private opts: AgentSessionOptions) {
    this.sessionId = opts.sessionId;
    this.settings = {
      sessionId: opts.sessionId,
      effort: opts.effort,
      model: opts.model,
      serviceTier: null,
      openrouter: null,
    };
    this.client.onRequest((request) => this.onRequest(request));
    this.client.onNotification((event) => {
      // A dead process takes its loaded session and applied config with it.
      if (event.method === "client/closed") this.opened = false;
      const update = event.params?.update;
      if (event.method === "session/update" && update?.sessionUpdate === "session_info_update" && update.title) {
        this.title = String(update.title);
      }
    });
  }

  get controlQuery(): Query | null {
    return null;
  }

  async send(input: AgentInput): Promise<void> {
    this.pending.push(input);
    if (!this.running) void this.run();
  }

  async interrupt(): Promise<boolean> {
    if (!this.turnActive || !this.sessionId) return false;
    this.stopped = true;
    // A permission prompt parked on a button would otherwise hold the turn.
    denyPending(this.opts.threadId, "turn stopped");
    this.client.notify("session/cancel", { sessionId: this.sessionId });
    return true;
  }

  async applySettings(settings: AgentSettings): Promise<void> {
    this.settings = { ...settings, sessionId: this.sessionId };
  }

  async suggestTitle(current: string): Promise<string | null> {
    return this.title ?? current.slice(PENDING_TITLE_MARK.length);
  }

  /** A side question on a fork of the session, so the main history stays as it was. */
  async btw(input: AgentInput, onTool: (name: string) => void): Promise<AgentSideResult> {
    const parent = await this.ensureSession();
    const fork = await this.client.request<{ sessionId: string }>("session/fork", {
      sessionId: parent,
      ...sessionParams(this.opts.threadId, this.opts.cwd),
    });
    try {
      return await this.runPrompt(fork.sessionId, prompt(input, SIDE_PROMPT), {
        onTool: (name) => onTool(name),
        deliverTelegram: false,
      });
    } finally {
      await this.client.request("session/close", { sessionId: fork.sessionId }).catch((err) => {
        console.warn(`[btw:${this.opts.threadId}] closing side session failed:`, String(err));
      });
    }
  }

  close(): void {
    this.closed = true;
    this.pending = [];
    clearPermissions(this.opts.threadId);
    this.client.close();
  }

  private async ensureSession(): Promise<string> {
    let id = this.opened ? this.sessionId : null;
    if (!id) {
      this.opening ??= this.open().finally(() => { this.opening = null; });
      id = await this.opening;
    }
    await this.applyConfig(id);
    return id;
  }

  private async open(): Promise<string> {
    this.opened = false;
    const params = sessionParams(this.opts.threadId, this.opts.cwd);
    let id: string;
    if (this.sessionId) {
      // `resume` reattaches without replaying history as updates.
      await this.client.request("session/resume", { sessionId: this.sessionId, ...params });
      id = this.sessionId;
    } else {
      const created = await this.client.request<{ sessionId: string }>("session/new", {
        ...params,
        // The Telegram contract rides on Antigravity's documented system
        // prompt extension, and is stored with the session for later resumes.
        _meta: { antigravity: { systemPrompt: { append: tgSystemPrompt(cfg.figures) } } },
      });
      id = created.sessionId;
      this.sessionId = id;
      this.settings.sessionId = id;
      this.opts.hooks.session(id);
    }
    this.opened = true;
    this.applied = { model: null, effort: null };
    return id;
  }

  /** Model and thinking level are ACP config options, set before the turn that uses them. */
  private async applyConfig(sessionId: string): Promise<void> {
    const model = this.settings.model ?? cfg.antigravityModel;
    const effort = this.settings.effort;
    if (model && model !== this.applied.model) {
      try {
        await this.client.request("session/set_config_option", { sessionId, configId: "model", value: model });
      } catch (err) {
        console.warn(`[agy:${this.opts.threadId}] model ${model} not accepted:`, String(err));
      }
      this.applied.model = model;
    }
    if (effort && effort !== this.applied.effort) {
      try {
        await this.client.request("session/set_config_option", { sessionId, configId: "thought_level", value: effort });
      } catch (err) {
        console.warn(`[agy:${this.opts.threadId}] thinking level ${effort} not accepted:`, String(err));
      }
      this.applied.effort = effort;
    }
  }

  private async run(): Promise<void> {
    this.running = true;
    try {
      while (!this.closed && this.pending.length) {
        const batch = this.pending.splice(0);
        const input: AgentInput = {
          text: batch.map((message) => message.text).filter(Boolean).join("\n\n"),
          images: batch.flatMap((message) => message.images),
        };
        this.turnActive = true;
        this.stopped = false;
        await this.opts.hooks.beginTurn();
        let result: AgentTurnResult;
        try {
          const sessionId = await this.ensureSession();
          const side = await this.runPrompt(sessionId, prompt(input), {
            onTool: (name, toolInput) => this.opts.hooks.tool(name, toolInput),
            deliverTelegram: true,
          });
          if (side.answer.trim()) this.opts.hooks.text(side.answer);
          result = side;
        } catch (err) {
          if (!this.stopped) console.error(`[agy:${this.opts.threadId}] turn failed:`, err);
          result = {
            ok: false,
            usage: zeroUsage(),
            failure: this.stopped ? null : `❌ ${String(err instanceof Error ? err.message : err)}`,
            stopped: this.stopped,
            sent: 0,
          };
        }
        this.turnActive = false;
        this.stopped = false;
        await this.opts.hooks.endTurn(result);
      }
    } finally {
      this.running = false;
      this.turnActive = false;
      if (!this.closed && this.pending.length) void this.run();
    }
  }

  private async runPrompt(
    sessionId: string,
    content: unknown[],
    options: { onTool(name: string, input?: unknown): void | Promise<void>; deliverTelegram: boolean },
  ): Promise<AgentSideResult> {
    // Only text after the last tool call counts as an answer: the fallback
    // must never post between-tools commentary.
    let answer = "";
    let sent = 0;
    let failure: string | null = null;
    const seen = new Set<string>();
    const delivered = new Set<string>();
    const deliveries: Promise<void>[] = [];

    const onEvent = (event: AcpNotification) => {
      if (event.method !== "session/update" || event.params?.sessionId !== sessionId) return;
      const update = event.params.update;
      switch (update?.sessionUpdate) {
        case "agent_message_chunk":
          if (update.content?.type === "text") answer += update.content.text;
          break;
        case "tool_call":
        case "tool_call_update": {
          const id = String(update.toolCallId);
          if (!seen.has(id)) {
            seen.add(id);
            answer = "";
            if (!isTgSend(update)) {
              const { name, input } = describeTool(update);
              deliveries.push(Promise.resolve(options.onTool(name, input)).catch((err) => {
                console.warn("[toolcalls] delivery failed:", String(err));
              }));
            }
          }
          if (options.deliverTelegram && isTgSend(update) && update.status === "completed" && !delivered.has(id)) {
            delivered.add(id);
            deliveries.push(this.deliver(update.rawInput.Arguments as TgSendArgs).then((outcome) => {
              if (outcome.ok) sent++;
              if (outcome.failure) failure ??= outcome.failure;
            }));
          }
          break;
        }
      }
    };
    const off = this.client.onNotification(onEvent);
    try {
      const result = await this.client.request<{ stopReason?: string; usage?: any }>("session/prompt", {
        sessionId,
        prompt: content,
      });
      await Promise.all(deliveries);
      const stopped = result.stopReason === "cancelled" || this.stopped;
      const refused = result.stopReason === "refusal";
      return {
        ok: !stopped && !refused,
        stopped,
        failure: failure ?? (refused ? "⚠️ The model refused to continue." : null),
        usage: readUsage(result.usage),
        sent,
        answer,
      };
    } finally {
      off();
    }
  }

  private async deliver(args: TgSendArgs): Promise<{ ok: boolean; failure: string | null }> {
    try {
      const result = await this.opts.channel.send(args);
      const ok = tgSendDelivered(result);
      const error = "isError" in result ? result.content[0]?.text ?? "Telegram delivery failed" : null;
      // The MCP server only acknowledged the call. Tell the agent its files
      // didn't arrive, as a follow-up message it reads on its next turn.
      if (error && args.files?.length && !this.closed) {
        void this.send({ text: `[Telegram attachment delivery feedback]\n${error}\n${TG_ATTACHMENT_FAILURE_GUIDANCE}`, images: [] });
      }
      return { ok, failure: ok ? null : `⚠️ Telegram delivery failed: ${error ?? "unknown error"}` };
    } catch (err) {
      return { ok: false, failure: `⚠️ Telegram delivery failed: ${String(err)}` };
    }
  }

  private onRequest(request: AcpRequest): boolean {
    if (request.method !== "session/request_permission") return false;
    const call = request.params?.toolCall;
    const options = (request.params?.options ?? []) as { optionId: string; kind: string }[];
    const pick = (kind: "allow" | "reject") =>
      options.find((option) => option.kind === `${kind}_once`)?.optionId
      ?? options.find((option) => option.kind.startsWith(kind))?.optionId;
    const answer = (allowed: boolean) => {
      const optionId = pick(allowed ? "allow" : "reject");
      request.respond(optionId
        ? { outcome: { outcome: "selected", optionId } }
        : { outcome: { outcome: "cancelled" } });
    };
    if (isTgSend(call)) {
      answer(true);
      return true;
    }
    const { name, input } = describeTool(call);
    // The prompt runs detached: a request handler must never wait on a button.
    void authorizeTool(this.opts.bot, this.opts.threadId, name, input).then(
      (allowed) => answer(allowed && !this.stopped),
      (err) => {
        console.warn(`[agy:${this.opts.threadId}] permission for ${name} failed:`, String(err));
        answer(false);
      },
    );
    return true;
  }
}

function readUsage(raw: any): Usage {
  if (!raw) return { inTokens: 0, outTokens: 0, costUsd: null };
  return {
    inTokens: (raw.inputTokens ?? 0) + (raw.cachedReadTokens ?? 0) + (raw.cachedWriteTokens ?? 0),
    outTokens: (raw.outputTokens ?? 0) + (raw.thoughtTokens ?? 0),
    costUsd: null,
  };
}

export const __test = { describeTool, readUsage };
