// The capacity signals behind the paced generation retry
// (workers/worker_public/src/ai.ts isCapacityError): the platform's
// per-minute inference limit and its capacity error both reset with the
// minute, so the caller pauses before trying again — and nothing else may
// be mistaken for them, or an ordinary failure would stall every ask.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCapacityError, CAPACITY_PAUSE_MS } from "../workers/worker_public/src/ai.ts";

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
