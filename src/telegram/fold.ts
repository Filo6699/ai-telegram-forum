/**
 * Long agent messages, folded.
 *
 * Agents write reports: the point first, a question last, and between them the
 * details a reader needs once in a while. Telegram can hide text behind "Show
 * more" (an expandable quote), so the middle goes there and the message stays
 * complete. Code stays in sight: it is usually something to copy, and Telegram
 * doesn't allow it inside a quote.
 */

import { toTelegramHtml } from "./html.js";

export interface Part {
  md: string;
  folded: boolean;
}

export interface FoldOptions {
  /** Shorter messages are left alone. */
  min?: number;
  /** How much of the beginning stays in sight. */
  head?: number;
  /** The agent waits for an answer: its last paragraph is the question. */
  asks?: boolean;
}

export const FOLD_MIN = 700;
const HEAD = 380;
const TAIL = 420;
/** Hiding less than this costs a tap and saves nothing. */
const WORTH = 260;

interface Block {
  md: string;
  code: boolean;
}

/** Paragraphs, code blocks as one piece each. */
function blocks(md: string): Block[] {
  const out: Block[] = [];
  let cur: string[] = [];
  const flush = (code = false) => {
    if (cur.some((l) => l.trim())) out.push({ md: cur.join("\n"), code });
    cur = [];
  };
  let code = false;
  for (const line of md.split("\n")) {
    if (/^\s*```/.test(line)) {
      if (!code) flush();
      cur.push(line);
      if (code) flush(true);
      code = !code;
    } else if (!code && !line.trim()) flush();
    else cur.push(line);
  }
  flush(code);
  return out;
}

/** A first paragraph that is itself long gives up its tail at a line or sentence end. */
function cutHead(block: Block, limit: number): Block[] {
  if (block.code || block.md.length <= limit * 1.6) return [block];
  const slice = block.md.slice(0, limit);
  const at = Math.max(slice.lastIndexOf("\n"), ...[". ", "! ", "? "].map((s) => slice.lastIndexOf(s) + 1));
  if (at < limit / 3) return [block];
  return [
    { md: block.md.slice(0, at).trimEnd(), code: false },
    { md: block.md.slice(at).trim(), code: false },
  ];
}

const size = (list: Block[]): number => list.reduce((n, b) => n + b.md.length, 0);

/** What stays in sight and what waits behind "Show more", in reading order. */
export function foldParts(md: string, opts: FoldOptions = {}): Part[] {
  const whole = [{ md, folded: false }];
  if (md.length < (opts.min ?? FOLD_MIN)) return whole;
  const limit = opts.head ?? HEAD;
  const all = blocks(md);
  if (!all.length) return whole;
  all.splice(0, 1, ...cutHead(all[0]!, limit));

  let from = 1;
  while (from < all.length && !all[from]!.code && size(all.slice(0, from + 1)) <= limit) from++;
  // A heading or "here is the answer:" must not be left hanging above the fold.
  if (from > 1 && from < all.length && (/^\s*#{1,6}\s/.test(all[from - 1]!.md) || /:\**\s*$/.test(all[from - 1]!.md))) from--;

  let to = all.length;
  while (to > from && size(all.slice(to - 1)) <= TAIL) {
    const last = all[to - 1]!;
    const isAsk = !last.code && (/\?[\s*_)»"]*$/m.test(last.md) || (opts.asks === true && to === all.length));
    if (!isAsk) break;
    to--;
  }

  const parts: Part[] = [];
  const push = (b: Block, folded: boolean) => {
    const prev = parts.at(-1);
    if (prev && prev.folded === folded) prev.md += `\n\n${b.md}`;
    else parts.push({ md: b.md, folded });
  };
  all.forEach((b, i) => push(b, i >= from && i < to && !b.code));
  // Short leftovers between code blocks stay in sight.
  const kept = parts.map((p) => (p.folded && p.md.length < WORTH ? { ...p, folded: false } : p));
  if (!kept.some((p) => p.folded)) return whole;
  return kept.reduce<Part[]>((out, p) => {
    const prev = out.at(-1);
    if (prev && prev.folded === p.folded) prev.md += `\n\n${p.md}`;
    else out.push({ ...p });
    return out;
  }, []);
}

/** The folded message as Telegram HTML, or null when there is nothing worth folding. */
export function foldedHtml(md: string, opts: FoldOptions = {}): string | null {
  const parts = foldParts(md, opts);
  if (!parts.some((p) => p.folded)) return null;
  return parts
    .map((p) => (p.folded ? `<blockquote expandable>${toTelegramHtml(p.md)}</blockquote>` : toTelegramHtml(p.md)))
    .join("\n");
}
