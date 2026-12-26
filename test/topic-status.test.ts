import assert from "node:assert/strict";
import test from "node:test";
import { createTopic, getTopic, setMood } from "../src/storage/db.ts";
import {
  markAsked, markHeard, promptClosed, promptOpened, retitle, setPhase, startTopicStatus,
} from "../src/telegram/topic-status.ts";

test.before(() => {
  // The bot normally keeps the event loop alive while its unref'ed topic
  // timers settle. This test process has no Telegram polling loop.
  const keepAlive = setInterval(() => {}, 10_000);
  test.after(() => clearInterval(keepAlive));
});

const names: string[] = [];
const api = {
  async editForumTopic(_chat: number, _thread: number, other: { name: string }) {
    names.push(other.name);
    return true;
  },
};

test("a topic's mark follows its session and the user's open debts", async () => {
  createTopic({ threadId: 7, cwd: process.cwd(), title: "marks" });
  startTopicStatus(api as any, () => undefined, { settleMs: 0 });

  await setPhase(7, "working");
  markAsked(7);
  await setPhase(7, "idle");
  assert.deepEqual(names, ["🧠 marks", "❗️ marks"], "an open question outlasts the turn");

  markHeard(7);
  await setPhase(7, "working");
  promptOpened(7);
  await setPhase(7, "working");
  promptClosed(7);
  await setPhase(7, "idle");
  // Changes made before the name follows coalesce into one rename.
  assert.deepEqual(names.slice(2), ["🧠 marks", "❗️ marks", "marks"], "done is the bare title");

  await setPhase(7, "idle");
  assert.equal(names.length, 5, "an unchanged mark is never set twice");
  assert.equal(getTopic(7)?.mood, "done");
  assert.equal(getTopic(7)?.title, "marks", "the stored title stays bare");
});

test("an unanswered question outranks the agent working on meanwhile", async () => {
  names.length = 0;
  markAsked(7);
  await setPhase(7, "working");
  await setPhase(7, "idle");
  assert.deepEqual(names, ["❗️ marks"]);
  markHeard(7);
  await setPhase(7, "working");
  assert.deepEqual(names, ["❗️ marks", "🧠 marks"]);
});

test("a new title keeps the topic's mark", async () => {
  names.length = 0;
  await retitle(api as any, 7, "renamed");
  assert.deepEqual(names, ["🧠 renamed"]);
  assert.equal(getTopic(7)?.title, "renamed");
});

test("a background task keeps the working mark until it winds down", async () => {
  createTopic({ threadId: 8, cwd: process.cwd(), title: "background" });
  setMood(8, "working");
  names.length = 0;
  await setPhase(8, "background");
  await setPhase(8, "idle");
  assert.deepEqual(names, ["background"]);
});

test("silence leaves marks alone, and only the most recent unmarked topics get a first mark", async () => {
  const now = Date.now();
  Date.now = () => now - 3 * 24 * 3600_000;
  createTopic({ threadId: 9, cwd: process.cwd(), title: "old, never marked" });
  createTopic({ threadId: 10, cwd: process.cwd(), title: "old, closed" });
  Date.now = () => now - 30 * 24 * 3600_000;
  for (let id = 100; id < 160; id++) createTopic({ threadId: id, cwd: process.cwd(), title: "ancient" });
  Date.now = () => now;
  setMood(10, "closed");
  names.length = 0;
  startTopicStatus(api as any, () => undefined, { settleMs: 0 });
  for (let i = 0; i < 100 && getTopic(9)?.mood !== "done"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(getTopic(9)?.mood, "done");
  assert.equal(getTopic(10)?.mood, "closed", "a mark already there stays");
  assert.ok(!names.some((n) => n.includes("old, closed")));
  assert.equal(getTopic(159)?.mood, null, "past the 50 most recent, a backlog is left alone");
});
