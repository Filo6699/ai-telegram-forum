import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assertTestDatabase, isTestProcess } from "../src/storage/test-guard.ts";

test("test processes are recognised however they were started", () => {
  assert.equal(isTestProcess({ NODE_TEST_CONTEXT: "child-v8" }, ["node"], []), true);
  assert.equal(isTestProcess({}, ["node", "/repo/test/topic-status.test.ts"], []), true);
  assert.equal(isTestProcess({}, ["node"], ["--test"]), true);
  assert.equal(isTestProcess({}, ["node", "/repo/src/index.ts"], ["--import", "tsx"]), false);
});

test("tests get an in-memory or temporary database only; the bot is not restricted", () => {
  assertTestDatabase(":memory:", true);
  assertTestDatabase(join(tmpdir(), "tg-x", "state.db"), true);
  assertTestDatabase("./data/state.db", false);
  for (const path of ["./data/state.db", "/srv/bot/state.db", join(tmpdir(), "..", "state.db")]) {
    assert.throws(() => assertTestDatabase(path, true), /Refusing to open/);
  }
});

test("a test file run without setup-env fails before creating the default database", () => {
  const cwd = mkdtempSync(join(tmpdir(), "tg-guard-"));
  const file = join(cwd, "direct.test.ts");
  const dbUrl = new URL("../src/storage/db.ts", import.meta.url).href;
  try {
    writeFileSync(join(cwd, "config.json"), "{}");
    writeFileSync(file, `import ${JSON.stringify(dbUrl)};\n`);
    const result = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), file], {
      cwd, encoding: "utf8", timeout: 30_000,
      // An absolute path outside the temp directory that could never be created.
      env: { BOT_TOKEN: "test-token", FORUM_CHAT_ID: "-100123", ALLOWED_USER_ID: "1", DB_PATH: "/dev/null/data/state.db" },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Refusing to open \/dev\/null\/data\/state\.db from a test/);
    assert.equal(existsSync(join(cwd, "data")), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
