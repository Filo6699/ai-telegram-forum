import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A program that turns what Telegram can't show into pictures: charts,
 * diagrams, wide tables. It reads the message on stdin and prints JSON: `rest`
 * is the text without the blocks it drew, `files` the pictures in order,
 * `errors` what is wrong with a block. {dir} in the command is a folder for the
 * pictures, gone once the message is out.
 */
export interface FigureCommand {
  command: string[];
  /** Tells the agent which blocks are drawn and how to write them. */
  prompt: string;
}

export interface Drawn {
  rest: string;
  files: string[];
  errors: string[];
  /** Drop the pictures from disk. */
  done(): void;
}

const TIMEOUT_MS = 60_000;
/** Cheap test for something to draw, so an ordinary message starts no program. */
const MAYBE = /^\s*(?:`{3,}|~{3,})\s*(?:chart|mermaid)\b|^\s*\|[^|\n]+\|[^|\n]+\|.*\|\s*$/im;

/** Null when there is nothing to draw or the program failed: the message then goes out as it is. */
export function drawFigures(source: FigureCommand, text: string): Promise<Drawn | null> {
  if (!MAYBE.test(text)) return Promise.resolve(null);
  const dir = mkdtempSync(join(tmpdir(), "tg-figures-"));
  const done = () => rmSync(dir, { recursive: true, force: true });
  const [file, ...args] = source.command.map((part) => part.replaceAll("{dir}", dir));
  return new Promise((resolve) => {
    const child = execFile(file!, args, { timeout: TIMEOUT_MS, maxBuffer: 1 << 22 }, (err, stdout) => {
      try {
        if (err) throw err;
        const got = JSON.parse(stdout) as Partial<Drawn>;
        const files = got.files ?? [];
        const errors = got.errors ?? [];
        if (!files.length && !errors.length) { done(); resolve(null); return; }
        resolve({ rest: got.rest ?? "", files, errors, done });
      } catch (e) {
        console.warn("[figures] the command failed:", String(e).slice(0, 300));
        done();
        resolve(null);
      }
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(text);
  });
}
