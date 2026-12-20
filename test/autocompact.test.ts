import assert from "node:assert/strict";
import test from "node:test";
import { parseCompactWindow } from "../src/config/compact-window.ts";
import { autoCompactSettings } from "../src/providers/claude/options.ts";
import { createTopic, getAutoCompactWindow, getTopic, setAutoCompactWindow } from "../src/storage/db.ts";

test("/autocompact sizes parse in tokens within the CLI's 100k–1M range", () => {
  assert.equal(parseCompactWindow("800k"), 800_000);
  assert.equal(parseCompactWindow("833000"), 833_000);
  assert.equal(parseCompactWindow("0.8m"), 800_000);
  assert.equal(parseCompactWindow(" 1M "), 1_000_000);
  assert.equal(parseCompactWindow("auto"), null);
  for (const bad of ["50k", "2m", "lots", "", "-800k"]) assert.equal(parseCompactWindow(bad), undefined);
});

test("a topic's window reaches the Claude query as session flag settings, and only that topic's", () => {
  createTopic({ threadId: 9101, cwd: "/tmp", title: "big" });
  createTopic({ threadId: 9102, cwd: "/tmp", title: "plain" });
  assert.deepEqual(autoCompactSettings(9101), {});
  setAutoCompactWindow(9101, 833_000);
  assert.equal(getAutoCompactWindow(9101), 833_000);
  assert.equal(getTopic(9101)?.auto_compact_window, 833_000);
  assert.deepEqual(autoCompactSettings(9101), { settings: { autoCompactWindow: 833_000 } });
  assert.deepEqual(autoCompactSettings(9102), {});
  setAutoCompactWindow(9101, null);
  assert.deepEqual(autoCompactSettings(9101), {});
});
