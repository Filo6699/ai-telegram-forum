import { cfg } from "./env.ts";
import type { PickGroup, PickValue } from "../telegram/picker.ts";
import type { Provider } from "./provider.ts";
import { normalizeOpenRouterModel } from "./openrouter-model.ts";

/**
 * `null` means "no choice of ours" — the session runs on its provider's model
 * from the env, like an unset effort uses that provider's own resolution.
 */
export type Model = string | null;

interface Known {
  id: string;
  label: string;
  /** What `/model <alias>` accepts on top of the full id. */
  alias: string;
}

/**
 * The models offered as buttons. Ids, not aliases: the tick has to land on the
 * row that matches the configured default. Full ids remain reachable even when
 * they are not in these compact lists.
 */
const CLAUDE_MODELS: Known[] = [
  { id: "claude-opus-5-6", label: "Opus 5.6", alias: "opus" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6", alias: "sonnet" },
  { id: "claude-opus-5-5", label: "Opus 5.5", alias: "opus-5.5" },
  { id: "claude-fable-5-1", label: "Fable 5.1", alias: "fable" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", alias: "sonnet-5.5" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", alias: "haiku" },
];

const CODEX_MODELS: Known[] = [
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", alias: "sol" },
  { id: "gpt-6-sol", label: "GPT-6 Sol", alias: "gpt-6-sol" },
  { id: "gpt-5.6-sol", label: "GPT-5.6 Sol", alias: "gpt-5.6-sol" },
  { id: "gpt-5.6-terra", label: "GPT-5.6 Terra", alias: "terra" },
  { id: "gpt-6-luna", label: "GPT-6 Luna", alias: "luna" },
  { id: "gpt-5.5", label: "GPT-5.5", alias: "gpt-5.5" },
];

const modelsFor = (provider: Provider): Known[] =>
  provider === "codex" ? CODEX_MODELS : provider === "claude" ? CLAUDE_MODELS : [];

/** The model a topic runs on when it has picked none. */
export const defaultModel = (provider: Provider = cfg.provider): string =>
  provider === "antigravity"
    ? cfg.antigravityModel
    : provider === "codex"
    ? cfg.codexModel
    : provider === "openrouter"
      ? cfg.openrouterModel
      : cfg.claudeModel;

/** A model id as a human reads it — its display name, or the id itself. */
const displayName = (id: string, provider?: Provider): string =>
  (provider ? modelsFor(provider) : [...CLAUDE_MODELS, ...CODEX_MODELS]).find((m) => m.id === id)
    ?.label ?? id;

/** `fallback` names the model an unset choice resolves to, when we know it. */
export const modelLabel = (m: Model, fallback?: string, provider?: Provider): string =>
  m
    ? displayName(m, provider)
    : fallback
      ? `${displayName(fallback, provider)} (default)`
      : "default";

/** Parse a `/model <name>` argument. `undefined` = not a model we can use. */
export function parseModel(raw: string, provider: Provider = cfg.provider): Model | undefined {
  const v = raw.trim();
  const lower = v.toLowerCase();
  if (lower === "default" || lower === "reset" || lower === "-") return null;
  if (provider === "openrouter") return normalizeOpenRouterModel(v) ?? undefined;
  const known = modelsFor(provider).find(
    (m) => m.alias === lower || m.id.toLowerCase() === lower,
  );
  if (known) return known.id;
  // An id we don't list is still a model the CLI may well accept — pass it on
  // rather than making the button list the limit of what can be run.
  const valid = provider === "claude" ? /^claude-[a-z0-9.[\]_-]+$/i : /^[a-z0-9][a-z0-9.[\]_-]+$/i;
  return valid.test(v) ? v : undefined;
}

/** A picked button back into a model — the keyboard only carries real ids. */
export const asModel = (v: PickValue): Model => v ?? null;

export const modelUsage = (provider: Provider): string =>
  provider === "openrouter"
    ? "⚠️ unknown OpenRouter model. Use an id such as `openrouter/free` or a link from openrouter.ai."
    : `⚠️ unknown model. Use one of: ${modelsFor(provider)
        .map((m) => m.alias)
        .join(", ")}, default — or a full model id.`;

/**
 * The known models, tick on the one in force. The provider model from env is the
 * default and gets its own button when it isn't one of the listed ids, so the
 * tick always has somewhere to sit.
 */
export function modelGroup(initial: Model, provider: Provider = cfg.provider): PickGroup {
  const fallback = defaultModel(provider);
  if (provider === "openrouter") {
    return {
      key: "m",
      options: [
        { value: fallback, label: fallback },
        ...(initial && initial !== fallback ? [{ value: initial, label: initial }] : []),
      ],
      perRow: 1,
      initial,
      fallback,
      summary: (v) => `🤖 model: ${modelLabel(asModel(v), fallback, provider)}`,
    };
  }
  const known = modelsFor(provider).map((m) => ({ value: m.id, label: m.label }));
  const options = known.some((o) => o.value === fallback)
    ? known
    : [{ value: fallback, label: displayName(fallback, provider) }, ...known];
  return {
    key: "m",
    options,
    perRow: 2,
    initial,
    fallback,
    summary: (v) => `🤖 model: ${modelLabel(asModel(v), fallback, provider)}`,
  };
}
