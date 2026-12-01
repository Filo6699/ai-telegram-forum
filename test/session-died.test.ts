import assert from "node:assert/strict";
import test from "node:test";
import { ClaudeAgentSession } from "../src/providers/claude/session.ts";
import type { AgentSessionOptions } from "../src/sessions/types.ts";

const tick = () => new Promise<void>(setImmediate);
async function until(condition: () => boolean) {
  for (let n = 0; n < 100; n++) { if (condition()) return; await tick(); }
  assert.fail("condition was not reached");
}

test("a message after the session died on our side reaches the new CLI, not the dead one", async t => {
  // One entry per CLI the session started: what it was fed, and whether it was stopped.
  const runs: { inputs: string[]; closed: boolean; fail: () => void }[] = [];
  const startQuery = ({ prompt }: any) => {
    const run = { inputs: [] as string[], closed: false, fail: () => {} };
    runs.push(run);
    void (async () => { for await (const m of prompt) run.inputs.push(String(m.message.content)); })();
    return {
      async *[Symbol.asyncIterator]() {
        // Stands in for a hook that throws while handling the CLI's output.
        await new Promise<void>((_, reject) => (run.fail = () => reject(new Error("database is locked"))));
      },
      close() { run.closed = true; },
    };
  };
  const opts: AgentSessionOptions = {
    bot: {} as any, threadId: 1, cwd: "/tmp", provider: "claude", sessionId: null, model: null, effort: null,
    serviceTier: null, openrouter: null,
    channel: { sent: 0, resetSent() {} } as any,
    hooks: { async beginTurn() {}, session() {}, text() {}, tool() {}, async endTurn() {} },
  };
  const agent = new ClaudeAgentSession(opts, startQuery as any);
  t.after(() => agent.close());
  const error = console.error;
  console.error = () => {};
  t.after(() => { console.error = error; });

  await agent.send({ text: "first", images: [] });
  await until(() => runs[0]?.inputs.length === 1);
  runs[0].fail();
  await until(() => runs[0].closed);

  await agent.send({ text: "continue", images: [] });
  await until(() => runs[1]?.inputs.length === 1);
  assert.deepEqual(runs[0].inputs, ["first"]);
  assert.deepEqual(runs[1].inputs, ["continue"]);
});
