import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { EffortLevel as ClaudeEffortLevel } from "@anthropic-ai/claude-agent-sdk";
import type { Bot } from "grammy";
import { cfg } from "../../config/env.ts";
import type { Effort } from "../../config/effort.ts";
import type { Model } from "../../config/model.ts";
import { authorizeTool } from "../../telegram/permission.ts";
import { TG_SEND_TOOL, tgSystemPrompt, type TgChannel } from "../../telegram/tg-tools.ts";
import type { Usage } from "../../sessions/usage.ts";
import { getAutoCompactWindow } from "../../storage/db.ts";

/** Tools the agent may use without asking. Talking to the user is never gated. */
export const autoAllowed = [...cfg.allowedTools, TG_SEND_TOOL];

function permissionOptions(bot: Bot, threadId: number) {
  if (cfg.permission === "bypass") {
    return {
      permissionMode: "bypassPermissions" as const,
      allowDangerouslySkipPermissions: true,
    };
  }
  // "auto": ALLOWED_TOOLS run unattended; anything else asks in the topic and
  // waits for a button. A command flagged as destructive always asks, even if
  // its tool is allowlisted or was granted a blanket approval.
  return {
    permissionMode: "default" as const,
    allowedTools: autoAllowed,
    canUseTool: async (name: string, input: Record<string, unknown>) => {
      const allowed = await authorizeTool(bot, threadId, name, input);
      return allowed
        ? { behavior: "allow" as const, updatedInput: input }
        : { behavior: "deny" as const, message: `Denied by the user over Telegram` };
    },
  };
}

/** Everything the SDK needs to run one topic's session. */
export function queryOptions(opts: {
  bot: Bot;
  threadId: number;
  cwd: string;
  resume: string | null;
  effort: Effort;
  model: Model;
  channel: TgChannel;
  onStderr: (data: string) => void;
}): Options {
  return {
    cwd: opts.cwd,
    // Nothing picked for this topic — the configured MODEL is the default.
    model: opts.model ?? cfg.claudeModel,
    // Unset means unset: with no `effort` the CLI resolves its own default from
    // settings and the model, which is the default we advertise.
    ...(opts.effort ? { effort: opts.effort as ClaudeEffortLevel } : {}),
    mcpServers: { tg: opts.channel.server },
    systemPrompt: { type: "preset", preset: "claude_code", append: tgSystemPrompt(cfg.figures) },
    stderr: opts.onStderr,
    // The SDK would stamp every record with `entrypoint: "sdk-ts"`, and the CLI's
    // /resume picker hides those — a topic's session would be invisible in the
    // terminal it runs in. Claim "cli" so the picker lists it like any other.
    // The CLI nudges a model that hasn't written turn text in a while to say what
    // it's doing. Here every reply goes through mcp__tg__send, so the model always
    // looks silent and the nudge turns into progress posts the user didn't ask for.
    env: {
      ...process.env,
      CLAUDE_CODE_ENTRYPOINT: "cli",
      CLAUDE_CODE_SILENT_TURN_REMINDER: "0",
    } as Record<string, string>,
    ...(opts.resume ? { resume: opts.resume } : {}),
    // A per-topic window (/autocompact) rides in the session-scoped flag layer.
    ...autoCompactSettings(opts.threadId),
    ...permissionOptions(opts.bot, opts.threadId),
  };
}

/** Sum per-model usage; `modelUsage` is the session's running total across every model call. */
function usageFromModels(modelUsage: Record<string, any> | undefined) {
  const acc = { inTokens: 0, outTokens: 0 };
  for (const u of Object.values(modelUsage ?? {})) {
    acc.inTokens +=
      (u?.inputTokens ?? 0) +
      (u?.cacheReadInputTokens ?? 0) +
      (u?.cacheCreationInputTokens ?? 0);
    acc.outTokens += u?.outputTokens ?? 0;
  }
  return acc;
}

/** Pull the session's running totals out of a `result` message; the caller turns them into a per-turn delta. */
export function readUsage(msg: any): Usage {
  const m = usageFromModels(msg.modelUsage);
  return {
    inTokens: m.inTokens,
    outTokens: m.outTokens,
    costUsd: typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : null,
    cumulative: true,
  };
}

/** Flag settings for a topic's own auto-compact window; empty when it has none. */
export function autoCompactSettings(threadId: number): Pick<Options, "settings"> {
  const tokens = getAutoCompactWindow(threadId);
  return tokens ? { settings: { autoCompactWindow: tokens } } : {};
}
