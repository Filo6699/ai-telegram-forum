import assert from "node:assert/strict";
import { test } from "node:test";
import { mapAntigravityUsage } from "../src/providers/antigravity/limits.ts";
import { __test } from "../src/providers/antigravity/session.ts";
import { parseProvider } from "../src/config/provider.ts";
import { parsePresets } from "../src/config/presets.ts";

test("agy usage buckets become used-percent windows", () => {
  const limits = mapAntigravityUsage({
    command: { data: { groups: [{ name: "Gemini Models", buckets: [
      { window: "weekly", remaining_fraction: 0.9594, reset_time: "2026-12-17T07:32:55Z" },
    ] }] } },
  });
  assert.deepEqual(limits, {
    subscription: null,
    windows: [{ label: "Gemini Models (weekly)", utilization: 4.1, resetsAt: "2026-12-17T07:32:55Z" }],
  });
  assert.equal(mapAntigravityUsage({}), null);
});

test("ACP tool calls map onto the names permissions and the status line know", () => {
  const { describeTool } = __test;
  assert.deepEqual(describeTool({ name: "run_command", kind: "execute", rawInput: { CommandLine: "ls -la" } }),
    { name: "Bash", input: { command: "ls -la" } });
  assert.deepEqual(describeTool({ name: "call_mcp_tool", rawInput: { ServerName: "gh", ToolName: "issues", Arguments: { q: 1 } } }),
    { name: "mcp__gh__issues", input: { q: 1 } });
  assert.equal(describeTool({ name: "replace_file_content", kind: "edit", locations: [{ path: "/a.ts" }], rawInput: {} }).name, "Edit");
});

test("ACP usage counts cached input and thinking tokens, with no price", () => {
  assert.deepEqual(__test.readUsage({ inputTokens: 10, cachedReadTokens: 5, outputTokens: 3, thoughtTokens: 2 }),
    { inTokens: 15, outTokens: 5, costUsd: null });
});

test("antigravity is a provider with its own presets", () => {
  assert.equal(parseProvider("agy"), "antigravity");
  assert.equal(parseProvider("Antigravity"), "antigravity");
  const [preset] = parsePresets({ Gem: { provider: "antigravity", model: "gemini-4-hydrogen", effort: "xhigh" } });
  assert.equal(preset!.settings.effort, "xhigh");
  assert.throws(() => parsePresets({ Gem: { provider: "antigravity", model: "gemini-4-hydrogen", effort: "max" } }));
});
