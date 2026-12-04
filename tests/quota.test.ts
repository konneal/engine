import test from "node:test";
import assert from "node:assert/strict";
import { estimateTokens, kvIncr, tokenLimit, usageTotal } from "../workers/worker_public/src/quota.ts";

test("the estimator is a deterministic chars-over-4 ceiling", () => {
  assert.equal(estimateTokens(0), 0);
  assert.equal(estimateTokens(1), 1);
  assert.equal(estimateTokens(8), 2);
  assert.equal(estimateTokens(9), 3);
});

test("usage totals read the model's own counts, null when absent or empty", () => {
  assert.equal(usageTotal({ prompt_tokens: 1200, completion_tokens: 340 }), 1540);
  assert.equal(usageTotal({ prompt_tokens: 1200 }), 1200);
  assert.equal(usageTotal({}), null);
  assert.equal(usageTotal(null), null);
  assert.equal(usageTotal("x"), null);
});

test("the token limit follows the bucket's tier", () => {
  const env = { ANON_DAY_TOKENS: "300000", MEMBER_DAY_TOKENS: "1500000", KEY_DAY_TOKENS: "4000000" };
  assert.equal(tokenLimit(env as any, "1.2.3.4"), 300000);
  assert.equal(tokenLimit(env as any, "sub:auth|alice"), 1500000);
  assert.equal(tokenLimit(env as any, "key:k_123"), 4000000);
});

test("the token limit falls back to code defaults when the vars are absent", () => {
  assert.equal(tokenLimit({} as any, "1.2.3.4"), 300000);
  assert.equal(tokenLimit({} as any, "sub:auth|alice"), 1500000);
  assert.equal(tokenLimit({} as any, "key:k_123"), 4000000);
});

test("kvIncr fails open on a rejected counter write (the KV 1/s per-key limit)", async () => {
  // the 2026-12-03 /mcp incident: two writes to one key within a second →
  // 429 from KV → the request 500'd. The counter may undercount one step;
  // the request must not fail.
  let writes = 0;
  const flaky = { get: async () => "4", put: async () => { writes++; throw new Error("KV PUT failed: 429 Too Many Requests"); } } as any;
  assert.equal(await kvIncr(flaky, "k:1", 2), 6);
  assert.equal(writes, 1);
  const ok = { get: async () => "4", put: async () => { writes++; } } as any;
  assert.equal(await kvIncr(ok, "k:1", 1), 5);
  assert.equal(writes, 2);
});
