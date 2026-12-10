import type { PickGroup, PickValue } from "../telegram/picker.ts";

export type Provider = "claude" | "codex" | "openrouter" | "antigravity";

export const PROVIDERS: Provider[] = ["claude", "codex", "openrouter", "antigravity"];

const isProvider = (value: unknown): value is Provider => PROVIDERS.includes(value as Provider);

export function parseProvider(raw: string): Provider | undefined {
  const value = raw.trim().toLowerCase();
  if (value === "agy" || value === "gemini") return "antigravity";
  return isProvider(value) ? value : undefined;
}

const LABELS: Record<Provider, string> = {
  claude: "Claude",
  codex: "Codex",
  openrouter: "OpenRouter",
  antigravity: "Antigravity",
};

export const providerLabel = (provider: Provider): string => LABELS[provider];

export const asProvider = (value: PickValue, fallback: Provider): Provider =>
  isProvider(value) ? value : fallback;

export function providerGroup(
  initial: Provider,
  fallback: Provider,
  openRouterEnabled = true,
): PickGroup {
  const options = PROVIDERS
    .filter((provider) => provider !== "openrouter" || openRouterEnabled)
    .map((provider) => ({ value: provider, label: LABELS[provider] }));
  return {
    key: "p",
    options,
    perRow: options.length === 3 ? 3 : 2,
    initial,
    fallback,
    summary: (value) => `🧠 agent: ${providerLabel(asProvider(value, fallback))}`,
  };
}
