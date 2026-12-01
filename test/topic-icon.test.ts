import assert from "node:assert/strict";
import test from "node:test";
import { createTopic, getTopic, setIcon } from "../src/storage/db.ts";
import {
  markAsked, markHeard, promptClosed, promptOpened, setPhase, startTopicIcons,
} from "../src/telegram/topic-icon.ts";

const icons = ["⚡️", "❗️", "✅", "📁"];
const edits: string[] = [];
const api = {
  async getForumTopicIconStickers() {
    return icons.map((emoji) => ({ emoji, custom_emoji_id: `id:${emoji.replace(/️/g, "")}` }));
  },
  async editForumTopic(_chat: number, _thread: number, other: { icon_custom_emoji_id: string }) {
    edits.push(other.icon_custom_emoji_id.slice(3));
    return true;
  },
};

test("a topic's icon follows its session and the user's open debts", async () => {
  createTopic({ threadId: 7, cwd: process.cwd(), title: "icons" });
  startTopicIcons(api as any, () => undefined);

  await setPhase(7, "working");
  markAsked(7);
  await setPhase(7, "idle");
  assert.deepEqual(edits, ["⚡", "❗"], "an open question outlasts the turn");

  markHeard(7);
  await setPhase(7, "working");
  promptOpened(7);
  await setPhase(7, "working");
  promptClosed(7);
  await setPhase(7, "idle");
  // Edits read the state when they run, so a change superseded meanwhile is skipped.
  assert.deepEqual(edits.slice(2), ["⚡", "❗", "✅"]);

  await setPhase(7, "idle");
  assert.equal(edits.length, 5, "an unchanged icon is never set twice");
  assert.equal(getTopic(7)?.icon, "done");
});

test("a background task keeps the working icon until it winds down", async () => {
  createTopic({ threadId: 8, cwd: process.cwd(), title: "background" });
  setIcon(8, "working");
  edits.length = 0;
  await setPhase(8, "background");
  await setPhase(8, "idle");
  assert.deepEqual(edits, ["✅"]);
});

test("silence closes iconed topics, and only the most recent untouched ones get a first icon", async () => {
  const now = Date.now();
  Date.now = () => now - 3 * 24 * 3600_000;
  createTopic({ threadId: 9, cwd: process.cwd(), title: "old, never iconed" });
  createTopic({ threadId: 10, cwd: process.cwd(), title: "old, done" });
  Date.now = () => now - 30 * 24 * 3600_000;
  for (let id = 100; id < 160; id++) createTopic({ threadId: id, cwd: process.cwd(), title: "ancient" });
  Date.now = () => now;
  setIcon(10, "done");
  edits.length = 0;
  startTopicIcons(api as any, () => undefined);
  for (let i = 0; i < 100 && getTopic(10)?.icon !== "closed"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(getTopic(9)?.icon, "closed");
  assert.equal(getTopic(10)?.icon, "closed");
  assert.equal(getTopic(159)?.icon, null, "past the 50 most recent, a backlog is left alone");
});
