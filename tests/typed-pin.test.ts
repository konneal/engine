// The typed-chunk pin's small-to-big parent fetch (answer contract v2):
// the pin guarantees the answering typed unit a slot; the parent clause's
// prose is fetched from D1 — Vectorize rejects $and arrays (40026) and
// does not index doc_id / clause_anchor, so the old filtered query never
// returned a parent in production.
import { test } from "node:test";
import assert from "node:assert/strict";
import { typedPin } from "../workers/worker_public/src/stages/typedPin.ts";
import type { PipelineContext } from "../workers/worker_public/src/stages/types.ts";
import type { Hit } from "../workers/worker_public/shared/chunk.ts";

const TABLE_UNIT = "u:table-3";

function unitHit(over: Partial<Hit> = {}): Hit {
  return {
    id: "unit-1",
    score: 0.5,
    text: "class | n_LC\nB | 5000",
    metadata: {
      doc_id: "d-r60",
      docidentifier: "OIML R 60-1",
      doctype: "R",
      doc_number: "60",
      edition: "2021",
      language: "en",
      clause_anchor: "5.2",
      clause_title: "Maximum number of verification intervals",
      unit_id: TABLE_UNIT,
      block: "table",
      corpus: "mkl",
      tier: "curated",
      text_ref: "",
    },
    ...over,
  } as unknown as Hit;
}

function ctx(hits: Hit[], db: unknown, finalHits: Hit[] = [...hits]): PipelineContext {
  return {
    query: "What is the minimum number of verification intervals n_LC for a class B load cell per R 60?",
    filters: { doc_number: "60" },
    u: null,
    glossary: [],
    hits,
    finalHits,
    env: { DB: db },
    vector: [0.1],
  } as unknown as PipelineContext;
}

function d1With(rows: unknown[]) {
  return {
    prepare(_sql: string) {
      return {
        bind(_docId: string, _anchor: string) {
          return { async all() { return { results: rows }; } };
        },
      };
    },
  };
}

test("the parent prose clause is fetched from D1 and discounted into the window", async () => {
  const unit = unitHit();
  const parentRow = {
    id: "clause-1",
    doc_id: "d-r60",
    docidentifier: "OIML R 60-1",
    doctype: "R",
    doc_number: "60",
    edition: "2021",
    language: "en",
    clause_anchor: "5.2",
    clause_title: "Maximum number of verification intervals",
    status: "in-force",
    superseded_by: "",
    corpus: "mkl",
    tier: "curated",
    text: "The minimum number of verification intervals n_LC for class B is 5000.",
    unit_id: "",
    block: "",
  };
  // the typed unit was retrieved (it is among the candidates) but lost the
  // ranked window — the pin restores it, and its clause grounds it
  const c = ctx([unit], d1With([parentRow]), []);
  await typedPin.run(c);
  const parent = c.finalHits.find((h) => h.id === "clause-1");
  assert.ok(parent, "the parent clause joined the window");
  assert.equal(parent!.metadata.unit_id, undefined, "the parent is prose, not a typed unit");
  assert.ok(parent!.text.includes("5000"));
  assert.ok(c.finalHits.some((h) => h.metadata.unit_id === TABLE_UNIT), "the typed unit keeps its pin slot");
});

test("no D1 parent row → the pin stands alone (additive lane)", async () => {
  const c = ctx([unitHit()], d1With([]), []);
  await typedPin.run(c);
  assert.ok(c.finalHits.every((h) => h.id !== "clause-1"));
  assert.ok(c.finalHits.some((h) => h.metadata.unit_id === TABLE_UNIT));
});
