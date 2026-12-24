import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { asksProgress, LINE_AFTER_MS, progressLine, readProgress } from "../src/telegram/session-progress.ts";

const words = ["статус", "ау", "status", "чо там"];

test("only a bare request for the status is answered in the agent's place", () => {
  for (const text of ["статус", "Статус?", " СТАТУС!! ", "ау", "status", "чо там?"]) assert.ok(asksProgress(text, words), text);
  for (const text of ["статус и выкати", "статус по кассе", "", "…", "аудит"]) assert.ok(!asksProgress(text, words), text);
  assert.ok(!asksProgress("статус", []), "off without words");
});

test("the program gets the session id and its output is the answer", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "progress-")), "say");
  writeFileSync(file, "#!/bin/sh\n[ \"$1\" = bad ] && exit 3\necho \"$*\"\n");
  chmodSync(file, 0o755);
  const source = { command: [file, "progress", "{session}"], words, line: ["--line"] };
  assert.equal(await readProgress(source, "abc"), "progress abc");
  assert.equal(await readProgress(source, "abc", source.line), "progress abc --line");
  assert.equal(await readProgress({ ...source, command: [file, "bad"] }, "abc"), null);
  assert.equal(await readProgress({ ...source, command: ["/no/such/program"] }, "abc"), null);
});

test("the live line shows progress on long turns only and does not wait for the program", async () => {
  let clock = 0;
  let asked = 0;
  let redraws = 0;
  const line = progressLine({ command: ["x"], words, line: [] }, () => "abc", {
    now: () => clock,
    read: async () => { asked++; return `▰▱ ${asked} of 2\nsecond line`; },
    changed: () => { redraws++; },
  });
  assert.equal(line(), null);
  assert.equal(asked, 0, "a short turn never runs the program");
  clock = LINE_AFTER_MS;
  assert.equal(line(), null, "the redraw does not wait");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(line(), "▰▱ 1 of 2");
  assert.equal(redraws, 1);
  clock += 60_000;
  line();
  assert.equal(asked, 1, "not more often than every ten minutes");
  clock += 10 * 60_000;
  line();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(line(), "▰▱ 2 of 2");
});
