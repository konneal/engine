// The capacity signals behind the paced generation retry
// (workers/worker_public/src/ai.ts isCapacityError): the platform's
// per-minute inference limit and its capacity error both reset with the
// minute, so the caller pauses before trying again — and nothing else may
// be mistaken for them, or an ordinary failure would stall every ask.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCapacityError, CAPACITY_PAUSE_MS, rerank } from "../workers/worker_public/src/ai.ts";

test("the platform's rate-limit and capacity messages are recognized verbatim", () => {
  // as the binding threw them in the 2026-12-03 gate (wrangler tail)
  assert.equal(isCapacityError(new Error("3021: rate limiting: inference request per min rate reached")), true);
  assert.equal(isCapacityError(new Error("3040: Capacity temporarily exceeded, please try again.")), true);
  // as the REST adapter wraps them
  assert.equal(isCapacityError(new Error('AiError: AiError: rate limiting: inference request per min rate reached')), true);
  assert.equal(isCapacityError("3021"), true);
});

test("ordinary failures are not capacity signals — they must never stall the ask", () => {
  for (const e of [
    new Error("8005: internal error"),
    new Error("generate returned empty"),
    new Error("Uncaught TypeError: fetch failed"),
    new Error("KV PUT failed: 429 Too Many Requests"),
    new Error("boom"),
    "",
    null,
    undefined,
    0,
  ]) {
    assert.equal(isCapacityError(e), false, String(e));
  }
});

test("the pause is a real wait inside one generation's stall budget", () => {
  assert.ok(Number.isFinite(CAPACITY_PAUSE_MS) && CAPACITY_PAUSE_MS >= 5_000, "too short to outlast the minute window");
  assert.ok(CAPACITY_PAUSE_MS < 120_000, "must stay inside generateOnce's 120 s per-call race");
});

test("rerank skips empty and whitespace-only texts so one empty vector cannot poison the batch", async () => {
  const seen: string[][] = [];
  const fakeAi: any = {
    async rerank(_m: string, _q: string, texts: string[]) {
      if (texts.some((t) => !t.trim())) throw new Error("code 5006: text length must be >= 1");
      seen.push(texts);
      return texts.map((_, i) => 0.9 - i * 0.2);
    },
  };
  const out = await rerank(fakeAi, "bge", "q", ["first", "", "   ", "second"]);
  assert.deepEqual(seen, [["first", "second"]]);
  assert.equal(out?.length, 4);
  assert.equal(out?.[0], 0.9);
  assert.ok(Number.isNaN(out?.[1]));
  assert.ok(Number.isNaN(out?.[2]));
  assert.equal(out?.[3], 0.7);

  let called = false;
  const allEmpty = await rerank({ rerank: async () => { called = true; return []; } } as any, "bge", "q", ["", "  "]);
  assert.equal(allEmpty, null);
  assert.equal(called, false);
});

test("genUsageLine reads the binding's token accounting and stays silent without it", async () => {
  const { genUsageLine } = await import("../workers/worker_public/src/ai.ts");
  // the shape Workers AI returns for chat models (non-stream)
  assert.equal(
    genUsageLine("m", { response: "x", usage: { prompt_tokens: 12345, completion_tokens: 678 } }),
    "gen usage: m in=12345 out=678",
  );
  // deepseek's cached-prompt and reasoning fields, when the platform carries them
  assert.equal(
    genUsageLine("m", { usage: { prompt_tokens: 100, completion_tokens: 50, prompt_cache_hit_tokens: 80, completion_tokens_details: { reasoning_tokens: 30 } } }),
    "gen usage: m in=100 out=50 cached=80 reasoning=30",
  );
  // no usage object / empty object / junk — null, never a thrown error
  assert.equal(genUsageLine("m", { response: "x" }), null);
  assert.equal(genUsageLine("m", { usage: {} }), null);
  assert.equal(genUsageLine("m", { usage: { prompt_tokens: "many" } }), null);
  assert.equal(genUsageLine("m", null), null);
  assert.equal(genUsageLine("m", undefined), null);
});
