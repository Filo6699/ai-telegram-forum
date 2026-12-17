import assert from "node:assert/strict";
import test from "node:test";
import { QUOTA_BUSY_MS, QUOTA_CHECK_MS, QUOTA_CONTINUATION, isQuotaFailure } from "../src/sessions/quota-retry.ts";
import { ClaudeAgentSession } from "../src/providers/claude/session.ts";
import { endSession, restoreQuotaWaits, sessionFor, type TopicSession } from "../src/sessions/topic.ts";
import { createTopic, getTopic, quotaWaits, setQuotaWait } from "../src/storage/db.ts";
import type { PlanLimits } from "../src/sessions/limits.ts";
import type { AgentSessionOptions, AgentTurnResult } from "../src/sessions/types.ts";

// The night this file is about: a Claude topic hit its session limit with
// subagents out, a background task reported back under the limit, the CLI
// answered it with a synthetic "No response requested." and called the turn a
// success — and the bot took that for the task resuming, dropped its wait,
// and nothing woke the session at reset.

const failure = "⚠️ Subscription usage limit reached. You've hit your session limit · resets 3am (Asia/Almaty)";
const tick = () => new Promise<void>(setImmediate);
async function until(condition: () => boolean) {
  for (let n = 0; n < 100; n++) { if (condition()) return; await tick(); }
  assert.fail("condition was not reached");
}
const limits = (percent: number, reset = Date.now() + 5 * 60 * 60_000): PlanLimits => ({
  subscription: "test", windows: [{ label: "5h", utilization: percent, resetsAt: new Date(reset).toISOString() }],
});
const turn = (over: Partial<AgentTurnResult> = {}): AgentTurnResult =>
  ({ ok: true, failure: null, stopped: false, sent: 0, usage: { inTokens: 0, outTokens: 0, costUsd: null }, ...over });

const messages: { id: number; thread: number; text: string }[] = [];
const edits: { id: number; text: string }[] = [];
const api = {
  async sendMessage(_chat: number, text: string, options: any) {
    const id = messages.length + 1;
    messages.push({ id, thread: options?.message_thread_id, text });
    return { message_id: id };
  },
  async editMessageText(_chat: number, id: number, text: string) { edits.push({ id, text }); return true; },
  async editMessageReplyMarkup() { return true; },
};
const bot = { api } as any;

let nextTopic = 25000;
function fakeAgent() {
  return {
    controlQuery: null, backgroundTasks: 0, retries: 0, queued: 0, busy: false,
    async send() {}, async btw(): Promise<any> { throw new Error("unused"); },
    async interrupt() { return false; },
    async retryQuota() { this.retries++; return true; },
    queueQuotaContinuation() { this.queued++; return true; },
    async applySettings() {}, async suggestTitle() { return null; }, close() {},
  };
}
function topic(read: () => Promise<PlanLimits | null> = async () => limits(100)) {
  const threadId = nextTopic++;
  createTopic({ threadId, cwd: "/tmp", title: "Quota resume", provider: "claude", sessionId: `s-${threadId}` });
  const session = sessionFor(bot, getTopic(threadId)!);
  const agent = fakeAgent();
  (session as any).agent = agent;
  (session.quota as any).readLimits = read;
  return { threadId, session, agent };
}
const endTurn = (s: TopicSession, r: AgentTurnResult) => (s as any).endTurn(r) as Promise<void>;
const armed = (s: TopicSession) => until(() => (s.quota as any).timer !== null);

test("a Claude session limit is recognised by its own wording", () => {
  assert.equal(isQuotaFailure("You've hit your session limit · resets 3am (Asia/Almaty)"), true);
  assert.match(QUOTA_CONTINUATION, /Background agents/);
});

test("Claude reports whether the model answered, apart from its synthetic notices", async t => {
  const results: AgentTurnResult[] = [];
  const queue: any[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  const startQuery = ({ prompt }: any) => {
    void (async () => { for await (const _ of prompt); })();
    return {
      async *[Symbol.asyncIterator]() {
        while (!ended) {
          if (!queue.length) await new Promise<void>(resolve => { wake = resolve; });
          while (queue.length) yield queue.shift();
        }
      },
      close() { ended = true; wake?.(); },
    };
  };
  const opts: AgentSessionOptions = {
    bot: {} as any, threadId: 1, cwd: "/tmp", provider: "claude", sessionId: "native", model: null, effort: null,
    serviceTier: null, openrouter: null, channel: { sent: 0, resetSent() {} } as any,
    hooks: { async beginTurn() {}, session() {}, text() {}, tool() {}, async endTurn(r) { results.push(r); } },
  };
  const agent = new ClaudeAgentSession(opts, startQuery as any);
  t.after(() => { agent.close(); ended = true; wake?.(); });
  const emit = (msg: any) => { queue.push(msg); wake?.(); wake = null; };
  const done = () => emit({ type: "result", subtype: "success", is_error: false, result: "", session_id: "native", usage: {}, modelUsage: {} });
  await agent.send({ text: "work", images: [] });
  // A background task reports back under the limit.
  emit({ type: "assistant", parent_tool_use_id: null, message: { model: "<synthetic>", content: [{ type: "text", text: "No response requested." }] } });
  done();
  await until(() => results.length === 1);
  assert.equal(results[0]!.ok, true);
  assert.equal(results[0]!.progressed, false);
  emit({ type: "assistant", parent_tool_use_id: null, message: { model: "claude-opus-5-5", content: [{ type: "text", text: "Back on it." }] } });
  done();
  await until(() => results.length === 2);
  assert.equal(results[1]!.progressed, true);
  // A restored or borrowed wait continues the native session.
  assert.equal(agent.queueQuotaContinuation(), true);
  assert.equal(await agent.retryQuota(), true);
});

test("a synthetic success under the limit keeps the wait, and the reset still resumes the task", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const reset = Date.now() + 35 * 60_000;
  let snapshot = limits(100, reset);
  const { threadId, session, agent } = topic(async () => snapshot);
  t.after(() => endSession(threadId));
  await endTurn(session, turn({ ok: false, failure, quotaResetsAt: new Date(reset).toISOString() }));
  assert.equal(session.quota.pending, true);
  assert.equal(quotaWaits().some(w => w.threadId === threadId), true);
  await armed(session);
  await endTurn(session, turn({ progressed: false }));
  assert.equal(session.quota.pending, true, "the synthetic turn must not end the wait");
  assert.equal(edits.some(e => /Task resumed/.test(e.text)), false);
  t.mock.timers.tick(QUOTA_CHECK_MS);
  await until(() => (session.quota as any).timer !== null);
  assert.equal(agent.retries, 0);
  snapshot = limits(0, reset + 5 * 60 * 60_000);
  t.mock.timers.tick(reset - Date.now());
  await until(() => agent.retries === 1);
  // The retried turn came back synthetic too: wait again rather than give up.
  snapshot = limits(100, Date.now() + 10 * 60_000);
  await endTurn(session, turn({ progressed: false }));
  assert.equal(session.quota.pending, true);
  // Each synthetic turn spent the runner's continuation; it's queued again.
  assert.equal(agent.queued, 2);
  await armed(session);
  snapshot = limits(0);
  t.mock.timers.tick(10 * 60_000);
  await until(() => agent.retries === 2);
  await endTurn(session, turn({ progressed: true }));
  assert.equal(session.quota.pending, false);
  assert.equal(quotaWaits().some(w => w.threadId === threadId), false);
});

test("a recovered limit waits for a running turn instead of dropping the retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  let snapshot = limits(100);
  const { threadId, session, agent } = topic(async () => snapshot);
  t.after(() => endSession(threadId));
  await endTurn(session, turn({ ok: false, failure }));
  await armed(session);
  snapshot = limits(0);
  (session as any).turnActive = true;
  t.mock.timers.tick(QUOTA_CHECK_MS);
  await armed(session);
  assert.equal(agent.retries, 0);
  assert.equal(session.quota.pending, true);
  (session as any).turnActive = false;
  t.mock.timers.tick(QUOTA_BUSY_MS);
  await until(() => agent.retries === 1);
});

test("a wait survives a bot restart and reuses its message", async t => {
  const threadId = nextTopic++;
  createTopic({ threadId, cwd: "/tmp", title: "Restarted", provider: "claude", sessionId: "native-restart" });
  setQuotaWait(threadId, { failure, resetsAt: new Date(Date.now() + 60_000).toISOString(), messageId: 4242 });
  const sent = messages.length;
  restoreQuotaWaits(bot);
  const session = sessionFor(bot, getTopic(threadId)!);
  (session.quota as any).readLimits = async () => limits(100);
  t.after(() => endSession(threadId));
  assert.equal(session.quota.pending, true);
  assert.equal(session.quota.owns(4242), true);
  await until(() => edits.some(e => e.id === 4242));
  assert.equal(messages.length, sent);
  // The restored runner continues the native session rather than replaying anything.
  assert.match(((session as any).agent.quotaInput.message.content), /Continue the previous request/);
  // A wait for a topic that is gone is dropped.
  setQuotaWait(threadId + 1000, { failure, resetsAt: null, messageId: null });
  restoreQuotaWaits(bot);
  assert.equal(quotaWaits().some(w => w.threadId === threadId + 1000), false);
});

test("a limit in one topic stops background work in the others until the reset", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const source = topic();
  const worker = topic();
  const idle = topic();
  const otherModel = topic(async () => limits(0));
  t.after(() => [source, worker, idle, otherModel].forEach(x => endSession(x.threadId)));
  worker.agent.backgroundTasks = 3;
  otherModel.agent.backgroundTasks = 1;
  await endTurn(source.session, turn({ ok: false, failure }));
  assert.equal(worker.session.quota.pending, true);
  assert.equal(worker.agent.queued, 1);
  assert.equal(idle.session.quota.pending, false, "nothing was running there");
  await until(() => messages.some(m => m.thread === worker.threadId));
  await until(() => !otherModel.session.quota.pending);
  assert.equal(messages.some(m => m.thread === otherModel.threadId), false, "an unaffected topic hears nothing");
  await armed(worker.session);
  (worker.session.quota as any).readLimits = async () => limits(0);
  t.mock.timers.tick(QUOTA_CHECK_MS);
  await until(() => worker.agent.retries === 1);
});
