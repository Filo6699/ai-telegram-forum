/** Claude Code accepts an auto-compact window from 100k to 1M tokens. */
export const MIN_COMPACT_WINDOW = 100_000;
export const MAX_COMPACT_WINDOW = 1_000_000;

/**
 * Parse `/autocompact` input: "auto" (or "off"/"default") hands the window back
 * to the CLI and gives null; "800k", "0.8m" or "800000" give tokens. Anything
 * else, or a size outside the CLI's range, gives undefined.
 */
export function parseCompactWindow(raw: string): number | null | undefined {
  const s = raw.trim().toLowerCase().replace(/[\s_,]/g, "");
  if (s === "auto" || s === "default" || s === "off") return null;
  const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(s);
  if (!m) return undefined;
  const tokens = Math.round(Number(m[1]) * (m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1));
  return tokens >= MIN_COMPACT_WINDOW && tokens <= MAX_COMPACT_WINDOW ? tokens : undefined;
}
