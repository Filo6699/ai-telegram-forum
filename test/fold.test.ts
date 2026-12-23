import { test } from "node:test";
import assert from "node:assert/strict";
import { foldedHtml, foldParts } from "../src/telegram/fold.js";

const para = (n: number, word = "слово") => Array.from({ length: n }, () => word).join(" ");
const seen = (md: string, opts = {}) => foldParts(md, opts).filter((p) => !p.folded).map((p) => p.md).join("\n\n");
const hidden = (md: string, opts = {}) => foldParts(md, opts).filter((p) => p.folded).map((p) => p.md).join("\n\n");

test("a short message is left alone", () => {
  assert.equal(foldedHtml(`Готово.\n\n${para(40)}`), null);
});

test("the point and the question stay, the middle is folded", () => {
  const md = `**Готово**, выкатил.\n\n${para(60, "деталь")}\n\n${para(60, "проверка")}\n\nКлиенту отписать?`;
  assert.match(seen(md), /Готово[\s\S]*Клиенту отписать\?/);
  assert.match(hidden(md), /деталь[\s\S]*проверка/);
  const html = foldedHtml(md)!;
  assert.match(html, /^<b>Готово<\/b>, выкатил\.\n<blockquote expandable>/);
  assert.match(html, /<\/blockquote>\nКлиенту отписать\?$/);
});

test("nothing is lost and nothing changes places", () => {
  const md = `Суть.\n\n${para(80, "альфа")}\n\n\`\`\`\nтекст клиенту\n\`\`\`\n\n${para(90, "бета")}\n\nРешайте.`;
  assert.equal(foldParts(md, { asks: true }).map((p) => p.md).join("\n\n"), md);
  assert.deepEqual(foldParts(md, { asks: true }).map((p) => p.folded), [false, true, false, true, false]);
});

test("code is never hidden: it is there to be copied", () => {
  const md = `Суть.\n\n${para(80, "альфа")}\n\n\`\`\`\nтекст клиенту\n\`\`\`\n\n${para(90, "бета")}`;
  assert.match(seen(md), /текст клиенту/);
  assert.doesNotMatch(foldedHtml(md)!, /<blockquote expandable>(?:(?!<\/blockquote>)[^])*<pre>/);
});

test("a waiting agent's last paragraph stays even without a question mark", () => {
  const md = `Суть.\n\n${para(150)}\n\nСкажите «да», и я выкачу.`;
  assert.match(seen(md, { asks: true }), /Скажите «да»/);
  assert.doesNotMatch(seen(md), /Скажите «да»/);
});

test("one long paragraph gives up its tail at a sentence end", () => {
  const md = Array.from({ length: 30 }, (_, i) => `Это предложение номер ${i}.`).join(" ");
  assert.match(seen(md), /\.$/);
  assert.ok(seen(md).length <= 380 && hidden(md).length > 260);
});

test("a heading is not left hanging above the fold", () => {
  const md = `Суть в одной строке.\n\n**Почему так:**\n\n${para(150)}`;
  assert.doesNotMatch(seen(md), /Почему так/);
});

test("tags stay balanced", () => {
  const html = foldedHtml(`**а** _б_ <script>\n\n${para(60)} **жирное**\n- пункт & co\n\n${para(60)}\n\nЧто делаем?`)!;
  assert.equal((html.match(/<blockquote/g) ?? []).length, (html.match(/<\/blockquote>/g) ?? []).length);
  assert.equal((html.match(/<b>/g) ?? []).length, (html.match(/<\/b>/g) ?? []).length);
  assert.doesNotMatch(html, /<script>/);
});
