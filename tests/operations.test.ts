import test from "node:test";
import assert from "node:assert/strict";
import { isOperationIntent, catalogNote, matchOperations, anchorWords, platformKnowledgeQuestion, platformCorporaOf } from "../workers/worker_public/src/operations.ts";

test("operation intent: the noun triggers, ordinary questions do not", () => {
  assert.equal(isOperationIntent("Which platform operation updates an entity record?"), true);
  assert.equal(isOperationIntent("What endpoints expose the register?"), true);
  assert.equal(isOperationIntent("What is the MPE for a load cell?"), false);
  assert.equal(isOperationIntent("Is ASCELL SENSOR certified?"), false);
});

test("the catalog note is a complete, attributed name index", () => {
  const note = catalogNote(["putEntityRecord", "getEntityRecord", "deleteBlob"]);
  assert.match(note, /COMPLETE name index/);
  assert.match(note, /- putEntityRecord/);
  assert.match(note, /- getEntityRecord/);
  assert.equal(catalogNote([]), "");
});

test("the question's object words reach the operation through its NAME, not its description wording", () => {
  const rows = [
    { anchor: "putEntityRecord", text: "Replaces the stored value for one entity, checked against the store's schema." },
    { anchor: "uploadBlob", text: "Uploads a binary object and updates the owner's blob index." },
    { anchor: "getEntityRecord", text: "Reads the stored value for one entity." },
    { anchor: "updateStore", text: "Updates a store's metadata." },
  ];
  const matched = matchOperations("Which platform operation updates an entity record?", rows);
  assert.equal(matched[0].anchor, "putEntityRecord");
  assert.ok(matched.length >= 2, `siblings should follow: ${matched.map((m) => m.anchor).join(", ")}`);
  assert.ok(matched.every((m) => m.anchor !== "uploadBlob"), "a verb-only mention must not displace the object match");
});

test("anchorWords splits camelCase and snake anchors", () => {
  assert.deepEqual(anchorWords("putEntityRecord"), ["put", "entity", "record"]);
  assert.deepEqual(anchorWords("get_entity_record"), ["get", "entity", "record"]);
});

test("a question with no object overlap still matches on the verb stem", () => {
  const rows = [
    { anchor: "deleteBlob", text: "Deletes one uploaded blob." },
    { anchor: "getEntityRecord", text: "Reads the stored value for one entity." },
  ];
  const matched = matchOperations("Which operation deletes a file?", rows);
  assert.equal(matched[0].anchor, "deleteBlob");
});

// ── the conversational misroute (measured live 2026-12-04) ──────────────
// The operations profile's assistant identity is "you answer questions
// about the platform's API operations", so the understanding step filed
// the deploy smoke's operation question as intent=conversational in 5 of
// 12 draws — and the no-retrieval identity route answered 1/6.

const OPS_DATASETS = [
  { id: "smart-model" },
  { id: "smart-ops", corpora: ["smart-ops"] },
  { id: "smart-guides", corpora: ["smart-guides"] },
];
const PUBLIC_DATASETS = [{ id: "oiml-public", corpora: ["clean", "dirty", "mko"] }];
const CATALOG = [
  { anchor: "putEntityRecord", text: "Replaces the stored value for one entity, checked against the store's schema." },
  { anchor: "getEntityRecord", text: "Reads the stored value for one entity." },
  { anchor: "uploadBlob", text: "Uploads a binary object and updates the owner's blob index." },
];

test("the measured failure: an operation question filed conversational is a platform-knowledge question", () => {
  const q = "Which platform operation updates an entity record?";
  // the lane's own matching, as operationsLane runs it
  const ops = { matched: matchOperations(q, CATALOG) };
  assert.equal(ops.matched[0].anchor, "putEntityRecord");
  assert.deepEqual(platformKnowledgeQuestion(q, ops, [], OPS_DATASETS), { knowledge: true, corpora: ["smart-ops", "smart-guides"] });
});

test("pure service questions stay conversational — nothing names an operation", () => {
  for (const q of ["who are you?", "what can you do?", "How do I make lasagna?", "What is R 60?", "hi!"]) {
    const ops = { matched: matchOperations(q, CATALOG) };
    assert.equal(platformKnowledgeQuestion(q, ops, [], OPS_DATASETS).knowledge, false, q);
  }
});

test("a verb-only lane match (the lane's noise) does not re-route on its own", () => {
  // "updates" matches uploadBlob's description stem, but the question names no operation object
  const q = "What can you do when something updates?";
  const ops = { matched: matchOperations(q, CATALOG) };
  assert.ok(ops.matched.length > 0, "the fixture must produce a verb-only match");
  assert.equal(isOperationIntent(q), false, "no operation noun in the question");
  assert.equal(platformKnowledgeQuestion(q, ops, [], OPS_DATASETS).knowledge, false);
  // with the operation noun but no object overlap, still no name match
  const q2 = "Which operation is best?";
  const ops2 = { matched: matchOperations(q2, CATALOG) };
  assert.equal(platformKnowledgeQuestion(q2, ops2, [], OPS_DATASETS).knowledge, false);
});

test("a platform passage already in the pool marks the turn as knowledge", () => {
  const q = "how do I submit an application in the platform?";
  const pool = [{ metadata: { corpus: "smart-guides" } }, { metadata: { corpus: "dirty" } }];
  assert.equal(platformKnowledgeQuestion(q, { matched: [] }, pool, OPS_DATASETS).knowledge, true);
  assert.equal(platformKnowledgeQuestion(q, { matched: [] }, [{ metadata: { corpus: "dirty" } }], OPS_DATASETS).knowledge, false);
});

test("a service that indexes no platform source never re-routes", () => {
  const q = "Which platform operation updates an entity record?";
  const ops = { matched: matchOperations(q, CATALOG) };
  assert.deepEqual(platformKnowledgeQuestion(q, ops, [{ metadata: { corpus: "smart-ops" } }], PUBLIC_DATASETS), { knowledge: false, corpora: [] });
  // no datasets argument at all
  assert.equal(platformKnowledgeQuestion(q, ops).knowledge, false);
});

test("the operations lane's corpora are the deployment's to declare — the public origin declares none", () => {
  // the gate the ask path keys on: the lane runs only where this is non-empty
  assert.deepEqual(platformCorporaOf(OPS_DATASETS), ["smart-ops", "smart-guides"]);
  assert.deepEqual(platformCorporaOf(PUBLIC_DATASETS), []);
  assert.deepEqual(platformCorporaOf([]), []);
  // a dataset whose corpora carry no platform source contributes nothing
  assert.deepEqual(platformCorporaOf([{ id: "smart-model" }, { id: "oiml", corpora: ["oiml", "dirty"] }]), []);
});
