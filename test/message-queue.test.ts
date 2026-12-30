import assert from "node:assert/strict";
import test from "node:test";
import { parseMessageRequest } from "../src/sessions/message-request.ts";

test("a queued message names its topic and carries trimmed text", () => {
  assert.deepEqual(parseMessageRequest({ thread_id: 42, text: "  да, делай  ", from: "Оракул" }),
    { thread_id: 42, text: "да, делай", from: "Оракул" });
  assert.deepEqual(parseMessageRequest({ thread_id: 7, text: "ok" }), { thread_id: 7, text: "ok" });
});

test("a queued message without a topic, text or with unknown fields is rejected", () => {
  assert.throws(() => parseMessageRequest({ text: "hi" }), /thread_id/);
  assert.throws(() => parseMessageRequest({ thread_id: 3, text: "   " }), /text/);
  assert.throws(() => parseMessageRequest({ thread_id: -1, text: "hi" }), /thread_id/);
  assert.throws(() => parseMessageRequest({ thread_id: 3, text: "hi", images: [] }));
});

test("a close or stop request names its topic and nothing to say", () => {
  assert.deepEqual(parseMessageRequest({ thread_id: 42, action: "close", from: "Оракул" }),
    { thread_id: 42, action: "close", from: "Оракул" });
  assert.deepEqual(parseMessageRequest({ thread_id: 42, action: "stop" }), { thread_id: 42, action: "stop" });
  assert.throws(() => parseMessageRequest({ thread_id: 42, action: "delete" }));
  assert.throws(() => parseMessageRequest({ thread_id: 42, action: "close", text: "hi" }));
});
