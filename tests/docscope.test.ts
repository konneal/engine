// The seal's grain fix (the 2026-10-09 gate): parts live at family
// grain in the corpus — doc_number "60" — with the part identity only
// in the docidentifier. matchesDocScope admits exactly the declared
// part; the R 60-2 neighbor never passes an R 60-1 chip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesDocScope, bindLexicalLane } from "../workers/worker_public/src/context.ts";

const r60part = { doc_number: "60", docidentifier: "OIML R 60-1:2021", edition: "2021" };
const r60other = { doc_number: "60", docidentifier: "OIML R 60-2:2021", edition: "2021" };
const r60mono = { doc_number: "60", docidentifier: "OIML R 60:2017", edition: "2017" };

test("a part scope admits its own family-grain chunks by identifier stem", () => {
  assert.equal(matchesDocScope(r60part, "60-1"), true);
  assert.equal(matchesDocScope(r60part, "60-1"), true); // stable
});

test("a part scope excludes the sibling part at the same family grain", () => {
  assert.equal(matchesDocScope(r60other, "60-1"), false);
});

test("a part scope excludes the monolith at the same family grain", () => {
  assert.equal(matchesDocScope(r60mono, "60-1"), false);
});

test("exact grain agreement matches without the identifier", () => {
  assert.equal(matchesDocScope({ doc_number: "60-1" }, "60-1"), true);
  assert.equal(matchesDocScope({ doc_number: "60" }, "60"), true);
});

test("a family-numbered scope admits every part at that grain", () => {
  // the understanding's doc_number is often the bare family number —
  // it must keep admitting the parts (the dense filter's semantics)
  assert.equal(matchesDocScope(r60part, "60"), true);
  assert.equal(matchesDocScope(r60other, "60"), true);
  assert.equal(matchesDocScope(r60mono, "60"), true);
});

test("edition and language markers do not break the stem", () => {
  assert.equal(matchesDocScope({ doc_number: "76", docidentifier: "OIML R 76-1:2006 (E)" }, "76-1"), true);
  assert.equal(matchesDocScope({ doc_number: "76", docidentifier: "OIML R 76-2:2007 (F)" }, "76-1"), false);
});

// ── the lexical lane's source binding ────────────────────────────────────

const chunk = (id: string, meta: Record<string, string>) => ({ id, score: 0.5, text: `text of ${id}`, metadata: meta });
const LEXICAL = [
  chunk("r60-2-fig", r60other),
  chunk("r60-1-tbl", r60part),
  chunk("r60-fam", r60mono),
  chunk("d25-ov", { doc_number: "25", docidentifier: "OIML D 25:2010", edition: "2010", clause_anchor: "overview" }),
  chunk("d26-ov", { doc_number: "26", docidentifier: "OIML D 26:2010", edition: "2010", clause_anchor: "overview" }),
];

const ids = (hits: { id: string }[]) => hits.map((h) => h.id);

test("an unscoped request leaves the whole-corpus ranking untouched", () => {
  assert.equal(bindLexicalLane(LEXICAL, {}), LEXICAL, "the same list, not a copy");
  assert.equal(bindLexicalLane(LEXICAL, { doc: null, seal: null, standardKeys: null }), LEXICAL);
});

test("a part scope keeps the part's own hits only — the sibling part's figure never enters", () => {
  assert.deepEqual(ids(bindLexicalLane(LEXICAL, { doc: "60-2" })), ["r60-2-fig"]);
});

test("a family scope keeps every part and drops other publications", () => {
  assert.deepEqual(ids(bindLexicalLane(LEXICAL, { doc: "60" })), ["r60-2-fig", "r60-1-tbl", "r60-fam"]);
});

test("the order of the surviving hits is the lane's own ranking", () => {
  assert.deepEqual(ids(bindLexicalLane([...LEXICAL].reverse(), { doc: "60" })), ["r60-fam", "r60-1-tbl", "r60-2-fig"]);
});

test("a seal binds the family and the edition together", () => {
  assert.deepEqual(ids(bindLexicalLane(LEXICAL, { seal: { doc_number: "60", edition: "2021" } })), ["r60-2-fig", "r60-1-tbl"]);
  assert.deepEqual(ids(bindLexicalLane(LEXICAL, { seal: { doc_number: "60", edition: "2017" } })), ["r60-fam"]);
  assert.deepEqual(ids(bindLexicalLane(LEXICAL, { seal: { doc_number: "60-1", edition: "2021" } })), ["r60-1-tbl"]);
});

test("the license entitlement set and the document scope compose", () => {
  const licensed = [
    ...LEXICAL,
    chunk("iec-stand", { doc_number: "17000", docidentifier: "ISO/IEC 17000:2020", edition: "2020", standard_key: "std:casco" }),
  ];
  assert.deepEqual(ids(bindLexicalLane(licensed, { standardKeys: new Set<string>() })), ids(LEXICAL), "an empty set hides every keyed chunk");
  assert.deepEqual(
    ids(bindLexicalLane(licensed, { doc: "17000", standardKeys: new Set(["std:casco"]) })),
    ["iec-stand"],
  );
  assert.deepEqual(bindLexicalLane(licensed, { doc: "17000", standardKeys: new Set<string>() }), [], "both scopes apply at once");
});
