// Law 13's composition question (prototype): a process-intent question
// that NAMES a publication keeps a guaranteed share of that
// publication's passages — the pool stays full-corpus (the process
// answer must survive), and the stage seats the named document's best
// still-absent matches into the window, appended after ranking (the
// window floor keeps every structurally-guaranteed unit). Never under a
// declared seal, never without a named document, never on a non-process
// question.
import { test } from "node:test";
import assert from "node:assert/strict";
import { namedDocShare } from "../workers/worker_public/src/stages/namedDocShare.ts";
import type { Hit } from "../workers/shared/chunk.ts";

const hit = (id: string, doc_number: string, score: number): Hit =>
  ({ id, score, rerank_score: score, text: `passage ${id}`, metadata: { doc_id: "", docidentifier: "R 60", doctype: "R", doc_number, edition: "2021", language: "en", clause_anchor: "5.1", clause_title: "", tier: "", corpus: "fixture" } } as Hit);

function ctx(over: { u?: any; finalHits?: Hit[]; opts?: any; matches?: any[]; asked?: number }) {
  const state = { asked: 0 };
  const c: any = {
    env: {
      AI: { run: async () => ({ data: [[0.1, 0.2, 0.3]] }) },
      VECTORIZE: {
        query: async () => {
          state.asked += 1;
          return over.matches ?? [];
        },
      },
    },
    u: over.u === undefined ? { process_intent: true, doc_number: "60" } : over.u,
    folded: "which R 60 edition governed a 2019 evaluation",
    finalHits: over.finalHits ?? [hit("b18-x", "18", 0.9), hit("d16-y", "16", 0.8)],
    opts: over.opts ?? {},
  };
  return { c, state };
}

test("the share fires only for a process-intent question that names a publication", () => {
  const when = namedDocShare.when!;
  assert.equal(when(ctx({}).c), true);
  assert.equal(when(ctx({ u: { process_intent: true } }).c), false, "no named document");
  assert.equal(when(ctx({ u: { doc_number: "60" } }).c), false, "not a process question");
  assert.equal(when(ctx({ u: null }).c), false);
  assert.equal(when(ctx({ opts: { sealScope: { doc_number: "60" } } }).c), false, "a declared seal is hard");
});

test("the share seats the named document's best absent matches, up to the cap", async () => {
  const pool = [hit("b18-x", "18", 0.9), hit("d16-y", "16", 0.8), hit("r60-present", "60", 0.7)];
  const matches = [
    { id: "r60-present", score: 0.95, metadata: { doc_number: "60", chunk_text: "already served" } },
    { id: "r60-a", score: 0.9, metadata: { doc_number: "60", chunk_text: "clause A" } },
    { id: "r60-b", score: 0.8, metadata: { doc_number: "60", chunk_text: "clause B" } },
    { id: "r60-c", score: 0.7, metadata: { doc_number: "60", chunk_text: "clause C" } },
  ];
  const { c, state } = ctx({ finalHits: pool, matches });
  await namedDocShare.run(c);
  assert.equal(state.asked, 1);
  const seated = c.finalHits.slice(pool.length);
  // one "60" passage was already in the window → seats minus present = 1
  assert.deepEqual(seated.map((h: Hit) => h.id), ["r60-a"]);
  assert.equal(seated[0].rerank_score, undefined, "appended without a rerank score — the floor keeps it");
  assert.equal(seated[0].text, "clause A", "the passage text rides the seat");
});

test("a window that already holds the share is left untouched — no query runs", async () => {
  const pool = [hit("r60-a", "60", 0.9), hit("r60-b", "60", 0.8)];
  const { c, state } = ctx({ finalHits: pool });
  await namedDocShare.run(c);
  assert.equal(state.asked, 0);
  assert.equal(c.finalHits.length, pool.length);
});

test("every absent match is seated when the window holds none of the document's passages", async () => {
  const matches = [
    { id: "r60-a", score: 0.9, metadata: { doc_number: "60", chunk_text: "clause A" } },
    { id: "r60-b", score: 0.8, metadata: { doc_number: "60", chunk_text: "clause B" } },
  ];
  const { c } = ctx({ matches });
  await namedDocShare.run(c);
  const seated = c.finalHits.filter((h: Hit) => h.metadata.doc_number === "60");
  assert.equal(seated.length, 2);
});
