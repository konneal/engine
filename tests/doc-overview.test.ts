// The document lane's blind-answer guard (workers/worker_public/src/
// docOverview.ts): a refusal is regenerated once ONLY when the question
// asks what the named document is and that document's own passages were
// in the prompt. These pin the trigger's conditions — each one alone
// must stay silent, because each is what keeps an honest refusal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { docOverviewRefusal, docOverviewInstruction, identKey, inScopePassages, isNamedDocumentPassage } from "../workers/worker_public/src/docOverview.ts";

const REFUSAL = "I don't have information on this in the indexed OIML publications.";
// the index keys the number inconsistently: family grain carries the base,
// some planes key a part as "60-1" with the part repeated in the identifier
const r60part1 = { metadata: { doc_number: "60-1", docidentifier: "OIML R 60-1" } };
const r60part2 = { metadata: { doc_number: "60", docidentifier: "OIML R 60-2:2021" } };
const r60annexes = { metadata: { doc_number: "60", docidentifier: "OIML R 60-A" } };
const r60family = { metadata: { doc_number: "60" } };
const bulletin = { metadata: { doc_number: "18", docidentifier: "OIML B 18" } };
const certificates = { metadata: { doc_number: "100-1", docidentifier: "OIML R 100-1" } };

const understanding = (over = true, docNumber: string | null = "60", docidentifier: string | null = "OIML R 60") => ({
  intent: "knowledge" as const, docidentifier, doc_number: docNumber, edition: null, language: null,
  process_intent: false, doc_overview: over, term: null, defined_terms: [], standalone_query: "What is R 60?",
  complexity: "simple" as const, query_variants: [], sub_queries: [], hypothetical_answer: "", follow_ups: [],
});

test("the measured shape fires: an overview refusal with the named publication's passages in the prompt", () => {
  // the 2026-12-03 production probe — a bulletin outranked R 60, the answer refused
  const used = [bulletin, certificates, r60part1, r60part2, r60annexes];
  assert.equal(docOverviewRefusal({ answer: `${REFUSAL} I can answer questions about the OIML Certification System.`, refusal: REFUSAL, understanding: understanding(), used }), true);
});

test("a refusal is not rescued when the question asks for something inside the publication", () => {
  assert.equal(docOverviewRefusal({ answer: REFUSAL, refusal: REFUSAL, understanding: understanding(false), used: [r60part1] }), false);
});

test("a refusal is not rescued when no publication is named", () => {
  assert.equal(docOverviewRefusal({ answer: REFUSAL, refusal: REFUSAL, understanding: understanding(true, null, null), used: [r60part1] }), false);
});

test("a refusal is not rescued when the named publication's own passages are absent", () => {
  // other publications mentioning it are not its text
  assert.equal(docOverviewRefusal({ answer: REFUSAL, refusal: REFUSAL, understanding: understanding(), used: [bulletin, certificates] }), false);
});

test("an answered turn never fires", () => {
  assert.equal(docOverviewRefusal({ answer: "OIML R 60 is the metrological regulation for load cells [1].", refusal: REFUSAL, understanding: understanding(), used: [r60part1] }), false);
});

test("no understanding at all (the regex fallback) never fires", () => {
  assert.equal(docOverviewRefusal({ answer: REFUSAL, refusal: REFUSAL, understanding: null, used: [r60part1] }), false);
  assert.equal(docOverviewRefusal({ answer: REFUSAL, refusal: REFUSAL, understanding: undefined, used: [r60part1] }), false);
});

test("identKey keeps the series and the number, drops the publisher and the edition", () => {
  assert.equal(identKey("OIML R 60-1:2021"), "r 60-1");
  assert.equal(identKey("OIML R 60-A"), "r 60-a");
  assert.equal(identKey("OIML R 60 (E)"), "r 60");
  assert.equal(identKey("ACME D 11"), "d 11");
  assert.equal(identKey("ISO/IEC 17025"), "c 17025", "the series letter is whichever one precedes the number");
  assert.equal(identKey("load cell"), null, "no series letter before a number");
  assert.equal(identKey(""), null);
  assert.equal(identKey(undefined), null);
});

test("a base-named publication owns every part, however the index keyed the number", () => {
  for (const p of [r60part1, r60part2, r60annexes, r60family]) {
    assert.equal(isNamedDocumentPassage(p.metadata, "60", "OIML R 60"), true, JSON.stringify(p.metadata));
  }
  assert.equal(inScopePassages([bulletin, r60part1, certificates, r60part2], "60", "OIML R 60"), 2);
});

test("a part-named publication owns only that part", () => {
  assert.equal(isNamedDocumentPassage(r60part1.metadata, "60", "OIML R 60-1"), true);
  assert.equal(isNamedDocumentPassage(r60part2.metadata, "60", "OIML R 60-1"), false);
  assert.equal(isNamedDocumentPassage(r60annexes.metadata, "60", "OIML R 60-1"), false);
});

test("another series or another number never counts, however close it looks", () => {
  assert.equal(isNamedDocumentPassage(bulletin.metadata, "60", "OIML R 60"), false);
  assert.equal(isNamedDocumentPassage(certificates.metadata, "60", "OIML R 60"), false, "R 100-1 mentions R 60 but is not R 60");
  assert.equal(isNamedDocumentPassage({ doc_number: "600-1", docidentifier: "OIML R 600-1" }, "60", "OIML R 60"), false);
  assert.equal(isNamedDocumentPassage({ doc_number: "60", docidentifier: "OIML B 60" }, "60", "OIML R 60"), false, "same number, different series");
});

test("a passage without metadata is never in scope", () => {
  assert.equal(inScopePassages([{ metadata: undefined } as any, {} as any], "60", "OIML R 60"), 0);
});

test("the instruction names the publication, demands citations, and keeps the way out", () => {
  const said = docOverviewInstruction(" OIML R 60 ");
  assert.match(said, /The passages above include OIML R 60's own text/);
  assert.match(said, /citing a passage for each claim/);
  assert.match(said, /Only say the information is missing if none of the OIML R 60 passages describes the publication/);
  assert.doesNotMatch(said, /Do not claim|must not say|never say/i, "no pressure that would unseat an honest absence");
});
