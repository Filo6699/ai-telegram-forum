import { execFile } from "node:child_process";

/**
 * An outside program that knows where a session stands. It reads the
 * transcript, so the agent keeps working: asking the agent itself costs a turn
 * over its whole context and waits for the step it is on.
 */
export interface ProgressCommand {
  command: string[];
  words: string[];
  line: string[];
}

/** How long a turn runs before its live line starts to show the progress. */
export const LINE_AFTER_MS = 5 * 60_000;
/** The stages of a long turn do not change faster than this. */
const LINE_EVERY_MS = 10 * 60_000;
const TIMEOUT_MS = 100_000;
/** Telegram's message cap, less room for the note under the text. */
const MAX_TEXT = 3_900;

const bare = (text: string): string =>
  text.toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Whether the whole message is a request for the status, not one with a task in it. */
export function asksProgress(text: string, words: string[]): boolean {
  const said = bare(text);
  return said !== "" && words.some((word) => bare(word) === said);
}

/** What the program printed, or null when it failed or had nothing to say. */
export function readProgress(source: ProgressCommand, sessionId: string, extra: string[] = []): Promise<string | null> {
  const [file, ...args] = [...source.command, ...extra].map((part) => part.replaceAll("{session}", sessionId));
  return new Promise((resolve) => {
    execFile(file!, args, { timeout: TIMEOUT_MS, maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err) console.warn("[progress] the command failed:", String(err).slice(0, 300));
      const text = err ? "" : stdout.trim();
      resolve(text ? (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text) : null);
    });
  });
}

/**
 * The progress for the live line of one turn. The line is redrawn on tool
 * calls; the program runs in the background, so a redraw never waits for it.
 */
export function progressLine(
  source: ProgressCommand,
  sessionId: () => string | null | undefined,
  { now = Date.now, read = readProgress, changed = () => {} }: { now?: () => number; read?: typeof readProgress; changed?: () => void } = {},
): () => string | null {
  const started = now();
  let shown: string | null = null;
  let askedAt = -Infinity;
  return () => {
    const id = sessionId();
    if (id && now() - started >= LINE_AFTER_MS && now() - askedAt >= LINE_EVERY_MS) {
      askedAt = now();
      void read(source, id, source.line).then((text) => {
        const line = text?.split("\n")[0] ?? null;
        if (line && line !== shown) { shown = line; changed(); }
      });
    }
    return shown;
  };
}
