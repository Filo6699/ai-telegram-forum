import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TopicRenderer } from "../src/telegram/render.ts";
import { runTgSend, tgSendDelivered, tgSystemPrompt, TG_SYSTEM_PROMPT } from "../src/telegram/tg-tools.ts";

const CHART = 'Week:\n\n```chart\n{"type":"bars"}\n```\n\nThat is all.';

/** A stand-in for the drawing program: `body` decides what it prints; every start is counted. */
function fixture(t: { after(fn: () => void): void }, body: string) {
  const cwd = mkdtempSync(join(tmpdir(), "tg-figures-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = join(cwd, "draw.mjs");
  writeFileSync(script, `import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
const dir = process.argv[2], md = readFileSync(0, "utf8"); appendFileSync(${JSON.stringify(join(cwd, "starts"))}, dir + "\\n");
${body}`);
  const sent: { photo: string[]; caption: string[]; messages: string[] } = { photo: [], caption: [], messages: [] };
  const api = {
    async sendMessage(_chat: number, text: string) { sent.messages.push(text); return { message_id: 10 }; },
    async sendPhoto(_chat: number, file: any, opts: any) {
      sent.photo.push(existsSync(file.fileData) ? "on disk" : "gone"); sent.caption.push(opts?.caption ?? ""); return { message_id: 11 };
    },
  };
  return { cwd, sent, out: new TopicRenderer(api as any, -100, 1), figures: { command: [process.execPath, script, "{dir}"], prompt: "- Draw it." }, starts: join(cwd, "starts") };
}
const DRAWS = `writeFileSync(dir + "/a.png", "png"); console.log(JSON.stringify({ rest: "Week:\\n\\nThat is all.", files: [dir + "/a.png"], errors: [] }));`;

test("a chart block arrives as a picture with the rest of the text under it, and leaves nothing on disk", async (t) => {
  const h = fixture(t, DRAWS);
  const result = await runTgSend(h.out, h.cwd, { text: CHART }, h.figures);
  assert.equal(tgSendDelivered(result), true);
  assert.deepEqual(h.sent.photo, ["on disk"]);
  assert.match(h.sent.caption[0]!, /Week:[\s\S]*That is all/);
  assert.doesNotMatch(h.sent.caption[0]!, /bars/);
  const left = readdirSync(tmpdir()).filter((name) => /^tg-figures-(?!test)/.test(name));
  const { readFileSync } = await import("node:fs");
  assert.ok(!left.some((name) => readFileSync(h.starts, "utf8").includes(name)), "the folder with pictures is gone");
});

test("an ordinary message starts no program; a wide table does", async (t) => {
  const h = fixture(t, DRAWS);
  await runTgSend(h.out, h.cwd, { text: "Plain | text, `code`\n```sh\nls\n```\n| a | b |\n|---|---|\n| 1 | 2 |" }, h.figures);
  assert.equal(existsSync(h.starts), false);
  assert.equal(h.sent.messages.length, 1);
  await runTgSend(h.out, h.cwd, { text: "| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |" }, h.figures);
  assert.equal(existsSync(h.starts), true);
});

test("a broken block goes back to the agent, not to the user", async (t) => {
  const h = fixture(t, `console.log(JSON.stringify({ rest: "Week", files: [], errors: ["no data"] }));`);
  const result = await runTgSend(h.out, h.cwd, { text: CHART }, h.figures);
  assert.equal("isError" in result && result.isError, true);
  assert.equal(tgSendDelivered(result), false);
  assert.match(result.content[0]!.text, /nothing was sent[\s\S]*no data[\s\S]*send the message again/);
  assert.deepEqual([h.sent.photo, h.sent.messages], [[], []]);
});

test("when the program fails the message still goes out", async (t) => {
  const h = fixture(t, `process.exit(3);`);
  const result = await runTgSend(h.out, h.cwd, { text: CHART }, h.figures);
  assert.equal(tgSendDelivered(result), true);
  assert.equal(h.sent.messages.length, 1);
});

test("the agent learns to draw only where the bot can", () => {
  assert.match(TG_SYSTEM_PROMPT, /Telegram has NO tables/);
  assert.equal(tgSystemPrompt(), TG_SYSTEM_PROMPT);
  const own = tgSystemPrompt({ command: ["x"], prompt: "- Draw it. $& stays.\n" });
  assert.doesNotMatch(own, /NO tables/);
  assert.match(own, /- Draw it\. \$& stays\.\n- Every message is silent/);
});
