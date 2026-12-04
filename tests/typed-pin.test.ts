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

// ── clause completion + label weighting (the 2026-12-05 gate loss) ──
// R 60-1 §5.1.2's prose ranked with a blank table cross-reference; its
// limits table (u:table-1, in the index) was in no lane's candidates; the
// test-report symbol list — a blank form that mentions every term of the
// question — won the pin on term count. The answer said the number was
// not in the passages while the superseded 2017 table drifted in on luck.
const NLC_Q = "What is the minimum number of verification intervals n_LC for a class B load cell per R 60?";
const NLC_PROSE = unitHit({
  id: "sec-5.1.2",
  score: 0.9,
  text: 'The maximum number of load cell verification intervals, n_("LC"), into which the maximum measuring range can be divided in a measuring system shall be within the limits presented in .',
  metadata: {
    doc_id: "mko:oiml-r-60-1", docidentifier: "OIML R 60-1", doctype: "R", doc_number: "60", edition: "2021", language: "en",
    clause_anchor: "5.1", clause_title: "Maximum number of load cell verification intervals", unit_id: "u:sec-5.1.2", block: "clause",
    corpus: "oiml", tier: "curated", text_ref: "",
  } as any,
});
const NLC_FORM = unitHit({
  id: "form-2.4",
  score: 0.5,
  text: "Metrological regulation for load cells — Test report format Table: ; columns: Symbol, Description, Reference; row: n_LC | maximum number of load cell verification intervals for the accuracy class | 5.1.2 | row: n | number of load cell verification intervals of the measuring system | 5.1.2 | row: v | load cell verification interval | 3.5",
  metadata: {
    doc_id: "mko:oiml-r-60-3", docidentifier: "OIML R 60-3", doctype: "R", doc_number: "60", edition: "2021", language: "en",
    clause_anchor: "2.4", clause_title: "", unit_id: "u:_9d0ff048", block: "table", corpus: "oiml", tier: "curated", text_ref: "",
  } as any,
});
const NLC_LIMITS_ROW = {
  id: "limits-table",
  doc_id: "mko:oiml-r-60-1",
  docidentifier: "OIML R 60-1",
  doctype: "R",
  doc_number: "60",
  edition: "2021",
  language: "en",
  clause_anchor: "5.1.2",
  clause_title: 'Maximum number of load cell verification intervals (n_("LC")) according to accuracy class',
  status: "in-force",
  superseded_by: "",
  corpus: "oiml",
  tier: "curated",
  text: 'Table: Maximum number of load cell verification intervals (n_("LC")) according to accuracy class; columns: , Class A, Class B, Class C, Class D; row: Lower limit | 50000 | 5000 | 500 | 100 | row: Upper limit | Unlimited | 100000 | 10000 | 1000',
  unit_id: "u:table-1",
  block: "table",
};

function nlcCtx(hits: Hit[], finalHits: Hit[], withLimits: boolean) {
  const sqls: string[] = [];
  const db = {
    prepare(sql: string) {
      sqls.push(sql);
      return {
        bind(docId: string, key: string) {
          return {
            async all() {
              if (withLimits && /block IN \('table','figure','formula'\)/.test(sql) && docId === "mko:oiml-r-60-1" && key === "5.1.2") return { results: [NLC_LIMITS_ROW] };
              return { results: [] };
            },
          };
        },
      };
    },
  };
  return { c: ctx(hits, db, finalHits), sqls };
}

test("object-seeking: the ranked clause's limits table comes from D1 and beats the blank report form", async () => {
  const { c } = nlcCtx([NLC_PROSE, NLC_FORM], [NLC_PROSE, NLC_FORM], true);
  await typedPin.run(c);
  const pinned = c.finalHits.find((h) => h.id === "limits-table");
  assert.ok(pinned, "the clause's own table is pinned — it was in no lane's candidates");
  assert.equal(pinned!.metadata.unit_id, "u:table-1");
  assert.ok(pinned!.text.includes("| 5000 |"), "the class-B lower limit rides the table");
  assert.ok(pinned!.score > 0 && pinned!.score < 0.9, "it enters discounted through its ranked clause");
  assert.ok(!c.finalHits.some((h) => h.id === "form-2.4" && h === NLC_FORM) || c.finalHits.length <= 10);
});

test("object-seeking: without the limits table in D1 the retrieved candidates stand (additive lane)", async () => {
  const { c, sqls } = nlcCtx([NLC_PROSE, NLC_FORM], [NLC_PROSE, NLC_FORM], false);
  await typedPin.run(c);
  assert.ok(!c.finalHits.some((h) => h.id === "limits-table"));
  assert.ok(c.finalHits.some((h) => h.id === "form-2.4"), "the retrieved form stays in the window");
  assert.ok(sqls.some((s) => /block IN \('table','figure','formula'\)/.test(s)), "the clause completion was attempted");
});

test("a question that seeks no object keeps the plain overlap pick and asks D1 for nothing extra", async () => {
  const { c, sqls } = nlcCtx([NLC_PROSE, NLC_FORM], [NLC_PROSE], true);
  c.query = "Explain the principle of load cell classification per R 60.";
  await typedPin.run(c);
  assert.ok(
    !sqls.some((s) => /block IN \('table','figure','formula'\)/.test(s)),
    "no clause completion for a non-object question",
  );
});

test("no D1 binding: the pin works on the retrieved pool alone", async () => {
  const c = { ...ctx([NLC_PROSE, NLC_FORM], {}, [NLC_PROSE, NLC_FORM]), env: {} } as unknown as PipelineContext;
  await typedPin.run(c);
  assert.ok(Array.isArray(c.finalHits) && c.finalHits.length >= 2);
});
