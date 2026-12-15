// The declared account chip vetoes the conversational lane (engine
// 0.2.209): "Where is my application?" classified conversational in 1
// of 6 live draws (2026-12-15) and the early return shipped the answer
// with context_applied.kind "none" — the sign-in note (and the chip the
// user pointed at) silently dropped. A declared context is a HARD scope
// that outranks the routing opinion — the seal law's sibling.
import { test } from "node:test";
import assert from "node:assert/strict";
import { conversationalLane } from "../workers/worker_public/src/conversationalGate.ts";

test("a declared account chip vetoes the conversational lane whatever the classifier says", () => {
  assert.equal(conversationalLane("conversational", false, "account"), false);
  assert.equal(conversationalLane("conversational", false, "document"), true, "a document chip does not veto — its early return is the same shape as before");
  assert.equal(conversationalLane("conversational", false, undefined), true);
});

test("the veto never routes a real conversational turn anywhere else on its own", () => {
  assert.equal(conversationalLane("knowledge", false, "account"), false);
  assert.equal(conversationalLane("conversational", true, undefined), false, "the platform-question yield still yields");
  assert.equal(conversationalLane(undefined, false, "account"), false);
});
