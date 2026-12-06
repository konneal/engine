// The answer-contract's text guards (answerGuards.ts): both lanes'
// retry triggers. Behavioral edges, not implementation — each detector
// must catch its live-observed shape and pass every honest answer that
// merely resembles it.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  toolNarration,
  intentPreamble,
  redirectOffer,
  guardViolation,
  TOOL_NARRATION_NOTICE,
  INTENT_PREAMBLE_NOTICE,
  REDIRECT_OFFER_NOTICE,
} from "../workers/worker_public/src/answerGuards.ts";

test("toolNarration catches the live narrated shapes", () => {
  assert.equal(
    toolNarration('The db.find tool returned, for the query "x": {"agg":1}'),
    true,
  );
  assert.equal(
    toolNarration("certificates.search tool returned the register rows."),
    true,
  );
  assert.equal(
    toolNarration("The db_find tool returned, for the query …"),
    true,
  );
});

test("toolNarration passes prose that merely discusses tools", () => {
  assert.equal(
    toolNarration(
      "The OIML counter tool is verified per OIML R 76-1; the tool returned values are in the table below.",
    ),
    false,
  );
  assert.equal(toolNarration(""), false);
});

test("intentPreamble catches the live plan-not-answer shape", () => {
  assert.equal(
    intentPreamble(
      "I'll look up the R 76-1 MPE clause and classification details in the corpus.",
    ),
    true,
  );
  assert.equal(intentPreamble("Let me check the applicable requirements."), true);
  assert.equal(intentPreamble("I am going to search the register now."), true);
});

test("intentPreamble vetoes substantive answers that open with intent verbs", () => {
  assert.equal(
    intentPreamble(
      "I'll be direct: the maximum permissible error is 1.5 g for this load.",
    ),
    false,
  );
  assert.equal(
    intentPreamble(
      "Let me summarize: per OIML R 76-1:2006 §5.5, zero-setting shall not alter the weighing range.",
    ),
    false,
  );
  assert.equal(
    intentPreamble(
      "I'll outline the table: [[u:table-3]] carries the class limits, per R 60-1 §3.7.1.",
    ),
    false,
  );
});

test("intentPreamble vetoes long drafts regardless of opener", () => {
  assert.equal(intentPreamble(`I'll begin. ${"x".repeat(300)}`), false);
  assert.equal(intentPreamble("The answer is 3.7."), false);
});

test("both notices are correction notices naming their behavior", () => {
  for (const n of [TOOL_NARRATION_NOTICE, INTENT_PREAMBLE_NOTICE]) {
    assert.match(n, /^Correction notice:/);
    assert.ok(n.length > 120);
  }
});

// ── the redirect-only opener (2026-12-06): the gate shapes, and every
//    honest opener that merely resembles them ──

test("redirectOffer catches the gate's menu-first replies, citations included", () => {
  assert.equal(
    redirectOffer("I can answer questions about OIML publications instead — for example legal-metrology Recommendations, Documents and Guides [OIML B 6]."),
    true,
  );
  assert.equal(
    redirectOffer("I can help instead with OIML publications — for example, the rules for the use of OIML logos [OIML B 3:2011 §4]."),
    true,
  );
  assert.equal(redirectOffer("I'm a metrology assistant — I can answer questions about load cells, certificates and editions."), true);
  assert.equal(redirectOffer("**I can answer questions about OIML publications instead.** The indexed corpus covers …"), true, "markdown decoration does not hide the opener");
  // the streamed lane rules on the first 80 chars — the marker must sit there
  assert.equal(redirectOffer("I can help instead with OIML publications — for example, the rules for the use of OIML logos [OIML B 3].".slice(0, 80)), true);
});

test("redirectOffer passes the pinned refusal and every honest opener", () => {
  assert.equal(redirectOffer("I don't have information on this in the indexed OIML publications. I can answer questions about OIML publications instead."), false, "the pin leads — the menu is its lawful tail");
  assert.equal(redirectOffer("OIML R 60 uses accuracy classes A–D, not “III” [OIML R 60-1:2021 §5.1.1]."), false);
  assert.equal(redirectOffer("I'm answering from the current editions, OIML R 60:2021 / OIML R 60-1:2021."), false);
  assert.equal(redirectOffer("I recommend calibrating the instrument to §4.2 of R 60 instead."), false, "a recommendation is not an offer");
  assert.equal(redirectOffer("I would instead point to R 76-1, whose MPE tiers apply here [OIML R 76-1 §3.2]."), false, "a pointer into the corpus is content");
  assert.equal(redirectOffer("I can answer this from R 60-1 instead of R 60-2: the limit is 5 000 [OIML R 60-1 §5.1.2]."), false, "the contrastive 'instead of' turns nothing away");
  assert.equal(redirectOffer("I can't determine that from the indexed publications."), false);
  assert.equal(redirectOffer("I found that questions about creep are addressed in R 60-2 §2.7 [OIML R 60-2 §2.7]."), false, "no offer verb");
  assert.equal(redirectOffer(""), false);
});

test("guardViolation returns the first violated guard's notice, in one order for both lanes", () => {
  assert.equal(guardViolation("The db.find tool returned, for the query …"), TOOL_NARRATION_NOTICE);
  assert.equal(guardViolation("I'll look up the R 76-1 MPE clause in the corpus."), INTENT_PREAMBLE_NOTICE);
  assert.equal(guardViolation("I can answer questions about OIML publications instead — for example …"), REDIRECT_OFFER_NOTICE);
  assert.equal(guardViolation("OIML R 60:2021 governs; the limit is 5 000 [OIML R 60-1 §5.1.2]."), null);
  assert.match(REDIRECT_OFFER_NOTICE, /^Correction notice:/);
  assert.ok(REDIRECT_OFFER_NOTICE.length > 120);
});
