// Pipeline integration test (TODO.impl/06): exercises the stage registry
// composition and each stage's invariant with an in-memory fixture
// environment — no network, no Workers runtime. The embedding fake is a
// term-presence vector over a fixed vocabulary (what embeddings
// approximate), so dense scores, rerank scores and glossary cosines are
// all deterministic functions of the fixture text.
//
// NOTE: pipeline.ts itself imports .md prompt files (Node cannot load
// them), so the composition under test is the registry — runStages over
// STAGES — which is exactly what retrieve() composes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { STAGES } from "../workers/worker_public/src/stages/index.ts";
import { runStages, type PipelineContext } from "../workers/worker_public/src/stages/types.ts";
import { dense } from "../workers/worker_public/src/stages/dense.ts";
import { hyde } from "../workers/worker_public/src/stages/hyde.ts";
import { poolOpen } from "../workers/worker_public/src/stages/poolOpen.ts";
import { lexicalUnion } from "../workers/worker_public/src/stages/lexicalUnion.ts";
import { federate } from "../workers/worker_public/src/stages/federate.ts";
import { seal } from "../workers/worker_public/src/stages/seal.ts";
import { overviewDemote } from "../workers/worker_public/src/stages/overviewDemote.ts";
import { familyBoost } from "../workers/worker_public/src/stages/familyBoost.ts";
import { termNudge } from "../workers/worker_public/src/stages/termNudge.ts";
import { editionSteer } from "../workers/worker_public/src/stages/editionSteer.ts";
import { diversity } from "../workers/worker_public/src/stages/diversity.ts";
import { windowFloor } from "../workers/worker_public/src/stages/windowFloor.ts";
import { dedup } from "../workers/worker_public/src/stages/dedup.ts";
import type { ChunkMeta, Hit } from "../workers/shared/chunk.ts";

// ── the fixture environment ─────────────────────────────────────────────

const VOCAB = [
  "load", "cell", "creep", "maximum", "permissible", "error", "accuracy",
  "class", "prepackage", "actual", "quantity", "overview", "family",
  "parts", "annex", "humidity", "testing",
];

function vec(text: string): number[] {
  const t = text.toLowerCase();
  return VOCAB.map((w) => (t.includes(w) ? 1 : 0));
}

interface Fixture {
  id: string;
  meta: ChunkMeta;
  text: string;
}

function fx(id: string, meta: Partial<ChunkMeta>, text: string): Fixture {
  return { id, meta: { doc_id: "", docidentifier: "", doctype: "R", doc_number: "", edition: "", language: "en", clause_anchor: "", clause_title: "", tier: "", corpus: "oiml", text_ref: "", ...meta } as ChunkMeta, text };
}

const CORPUS: Fixture[] = [
  fx("r60-ov", { doc_id: "d-r60", docidentifier: "ACME R 60-1", doc_number: "60", edition: "2006", clause_anchor: "overview", clause_title: "Overview" }, "overview of the recommendation parts and annex structure"),
  fx("r60-fam", { doc_id: "d-r60", docidentifier: "ACME R 60", doc_number: "60", edition: "2006", clause_anchor: "family", clause_title: "Family" }, "family of parts"),
  fx("r60-52", { doc_id: "d-r60", docidentifier: "ACME R 60-1", doc_number: "60", edition: "2006", clause_anchor: "5.2", clause_title: "Load cell terminology" }, "a load cell converts a force into a measurable signal; creep is the change under constant load"),
  fx("r60-tbl", { doc_id: "d-r60", docidentifier: "ACME R 60-1", doc_number: "60", edition: "2006", clause_anchor: "5.4", clause_title: "Maximum permissible errors", unit_id: "u:r60-tbl", block: "table" }, "class | maximum | permissible | error\nA | 0.5 | v | e\nB | 1.0 | v | e"),
  fx("r76-tbl", { doc_id: "d-r76", docidentifier: "ACME R 76-2", doc_number: "76", edition: "2006", clause_anchor: "3.2", clause_title: "Accuracy classes", unit_id: "u:r76-tbl", block: "table" }, "class | accuracy | error\nIII | 1.5 | v | e"),
  fx("r87-04", { doc_id: "d-r87", docidentifier: "ACME R 87", doc_number: "87", edition: "2004", clause_anchor: "3.1", clause_title: "Actual quantity" }, "the actual quantity of prepackage contents; quantity rules for prepackage labeling"),
  fx("r87-95", { doc_id: "d-r87b", docidentifier: "ACME R 87", doc_number: "87", edition: "1995", clause_anchor: "3.1", clause_title: "Actual quantity" }, "the actual quantity of prepackage contents in the 1995 edition"),
  fx("d117", { doc_id: "d-117", docidentifier: "ACME D 117", doc_number: "117", edition: "2003", clause_anchor: "6", clause_title: "Humidity testing" }, "humidity testing conditions for chambers"),
];

const GLOSSARY_FIXTURE = [
  { term: "actual quantity", text: "actual quantity — the net quantity of product in a prepackage", docidentifier: "ACME R 87", doc_number: "87" },
  { term: "load cell", text: "load cell — force to signal converter", docidentifier: "ACME R 60-1", doc_number: "60" },
];

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function matchesFilter(meta: ChunkMeta, filter: any): boolean {
  if (!filter) return true;
  if (filter.$and) return filter.$and.every((f: any) => matchesFilter(meta, f));
  for (const [key, cond] of Object.entries(filter)) {
    const v = (meta as any)[key];
    if (cond && typeof cond === "object") {
      if (cond.$eq !== undefined && v !== cond.$eq) return false;
      if (cond.$in !== undefined && !cond.$in.includes(v)) return false;
    } else if (v !== cond) return false;
  }
  return true;
}

function makeEnv(opts: { graphDocs?: string[]; lexicalIds?: string[] } = {}) {
  const AI = {
    run: async (model: string, body: any) => {
      if (body?.text?.[0] !== undefined) return { data: [vec(body.text[0])] }; // embed
      if (body?.contexts) {
        // rerank: overlap of the query's terms with each context text
        const qv = vec(body.query);
        return { data: body.contexts.map((c: any) => {
          const cv = vec(c.text ?? c);
          const dot = qv.reduce((s: number, x: number, i: number) => s + x * cv[i], 0);
          return dot > 0 ? dot : 0.01;
        }) };
      }
      return {};
    },
  };
  const VECTORIZE = {
    query: async (v: number[], q: any) => {
      let pool = CORPUS.filter((f) => matchesFilter(f.meta, q.filter));
      pool = pool
        .map((f) => ({ id: f.id, score: cosine(v, vec(`${f.meta.clause_title} ${f.text}`)), metadata: { ...f.meta, chunk_text: f.text } }))
        .sort((a, b) => b.score - a.score);
      return { matches: pool.slice(0, q.topK ?? 10) };
    },
  };
  const GLOSSARY = {
    query: async (v: number[], q: any) => ({
      matches: GLOSSARY_FIXTURE
        .map((g) => ({ id: `gl-${g.term.replace(/\s+/g, "-")}`, score: cosine(v, vec(g.text)), metadata: { ...g, clause_title: g.term, chunk_text: g.text } }))
        .filter((m) => m.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, q.topK ?? 5),
    }),
  };
  const DB = {
    prepare(sql: string) {
      return {
        bind: (..._args: unknown[]) => ({
          all: async () => {
            if (sql.includes("graph_edges")) {
              return { results: (opts.graphDocs ?? []).map((d) => ({ doc: d })) };
            }
            if (sql.includes("chunks_fts")) {
              const rows = (opts.lexicalIds ?? []).map((id) => CORPUS.find((f) => f.id === id)).filter(Boolean)
                .map((f, i) => ({ ...f.meta, text: f.text, rank: -(i + 1) }));
              return { results: rows as any };
            }
            return { results: [] };
          },
        }),
      };
    },
  };
  return { AI, VECTORIZE, GLOSSARY, DB };
}

function ctx(env: any, over: Partial<PipelineContext> = {}): PipelineContext {
  return {
    env, query: "load cell creep", rq: "load cell creep", folded: "load cell creep",
    u: null, filters: null, filter: null, vector: vec("load cell creep"),
    lexicalHits: [], matches: [], hits: [], finalHits: [], glossary: [], notes: [],
    opts: {}, lane: {}, ...over,
  } as PipelineContext;
}

// ── composition: the full registry over the fixture ────────────────────

test("full registry: doc-scoped query filters, pins the typed table, respects the floor", async () => {
  const env = makeEnv();
  const c = ctx(env, {
    query: "maximum permissible error table",
    rq: "maximum permissible error table",
    folded: "maximum permissible error table",
    vector: vec("maximum permissible error table"),
    u: { doc_number: "60" } as any,
    filters: { doc_number: "60" },
    filter: { doc_number: "60" },
  });
  await runStages(STAGES, c);
  assert.ok(c.finalHits.length >= 2, `window too small: ${c.finalHits.length}`);
  assert.equal(c.finalHits[0].metadata.doc_number, "60", "leading hit left the doc-scoped family");
  const ids = c.finalHits.map((h) => h.id);
  assert.ok(new Set(ids).size === ids.length, "duplicate ids in window");
  // the typed pin guarantees the R 60 table a slot despite prose competition
  assert.ok(c.finalHits.some((h) => h.id === "r60-tbl"), "typed table not pinned");
  // window floor: ranked hits are within the floor fraction of the top, or exempt
  const top = Math.max(...c.finalHits.map((h) => h.rerank_score ?? h.score));
  for (const h of c.finalHits) {
    const exempt = h.rerank_score === undefined || !!h.metadata.unit_id || h.metadata.clause_anchor === "family";
    assert.ok(exempt || (h.rerank_score ?? h.score) >= 0.25 * top, `hit ${h.id} below floor`);
  }
});

test("full registry: seal cuts every lane to the declared family", async () => {
  const env = makeEnv({ lexicalIds: ["d117", "r87-04"], graphDocs: ["doc:ACME-R-87-2004"] });
  const c = ctx(env, {
    opts: { sealScope: { doc_number: "60" } },
    lexicalHits: [], // seal filters lexicalHits in the prelude; emulate empty
  });
  c.lexicalHits = [];
  await runStages(STAGES, c);
  assert.ok(c.finalHits.every((h) => h.metadata.doc_number === "60"), "seal leaked foreign docs");
});

test("full registry: glossary link rides the result and routes the concept graph", async () => {
  const env = makeEnv({ graphDocs: ["doc:ACME-R-87-2004"] });
  const c = ctx(env, {
    query: "rules for the actual quantity in a prepackage",
    rq: "rules for the actual quantity in a prepackage",
    folded: "rules for the actual quantity in a prepackage",
    vector: vec("rules for the actual quantity in a prepackage"),
  });
  await runStages(STAGES, c);
  assert.ok(c.glossary.some((g) => g.term === "actual quantity"), "glossary link missing");
  // the concept-graph lane merged R 87 candidates into the pool
  assert.ok(c.hits.some((h) => h.metadata.doc_number === "87"), "concept-graph candidates not merged");
});

// ── stage invariants ────────────────────────────────────────────────────

test("dense: populates the pool and applies the doc filter", async () => {
  const c = ctx(makeEnv(), { filters: { doc_number: "87" }, filter: { doc_number: "87" } });
  await dense.run(c);
  assert.ok(c.matches.length > 0);
  // the sparse-filter widen appends unfiltered hits BEHIND the filtered set
  assert.equal(c.matches[0].metadata.doc_number, "87");
  const filteredRun = c.matches.takeWhile ? c.matches : c.matches;
  const firstForeign = c.matches.findIndex((m: any) => m.metadata.doc_number !== "87");
  const lastInFamily = c.matches.map((m: any) => m.metadata.doc_number === "87").lastIndexOf(true);
  assert.ok(firstForeign === -1 || firstForeign > lastInFamily, "widen must not interleave");
});

test("hyde: merges discounted candidates only when unfiltered", async () => {
  const c = ctx(makeEnv(), { u: { hypothetical_answer: "creep is the drift under constant load" } as any });
  hyde.prefetch!(c);
  await hyde.run(c);
  assert.ok(c.matches.some((m: any) => m.score <= 0.7), "hyde discount not applied");
  const filtered = ctx(makeEnv(), { u: { hypothetical_answer: "creep" } as any, filter: { doc_number: "60" } });
  assert.equal(hyde.when?.(filtered), false, "filtered queries must skip HyDE");
});

test("poolOpen: converts matches to Hits with chunk_text", async () => {
  const c = ctx(makeEnv());
  await dense.run(c);
  poolOpen.run(c);
  assert.ok(c.hits.length === c.matches.length);
  assert.ok(c.hits.every((h) => typeof h.text === "string"));
});

test("lexicalUnion: appends only unseen ids", () => {
  const c = ctx(makeEnv());
  c.hits = [CORPUS[0], CORPUS[2]].map((f) => ({ id: f.id, score: 1, metadata: f.meta, text: f.text }));
  c.lexicalHits = [...c.hits, { id: "d117", score: 0.5, metadata: CORPUS[7].meta, text: CORPUS[7].text }];
  lexicalUnion.run(c);
  assert.equal(c.hits.length, 3);
  assert.ok(c.hits.some((h) => h.id === "d117"));
});

test("federate: merges internal passages at the discount", async () => {
  const c = ctx(makeEnv(), { opts: { federate: async () => [{ id: "iso-1", score: 1, metadata: {} as ChunkMeta, text: "ISO passage" }] } });
  c.hits = [{ id: "r60-52", score: 1, metadata: CORPUS[2].meta, text: CORPUS[2].text }];
  await federate.run(c);
  const fed = c.hits.find((h) => h.id === "iso-1");
  assert.ok(fed && Math.abs(fed.score - 0.95) < 1e-9, "federate discount wrong");
});

test("seal: cuts the pool to the declared family", () => {
  const c = ctx(makeEnv(), { opts: { sealScope: { doc_number: "60", edition: "2006" } } });
  c.hits = CORPUS.slice(0, 6).map((f) => ({ id: f.id, score: 1, metadata: f.meta, text: f.text }));
  seal.run(c);
  assert.ok(c.hits.every((h) => h.metadata.doc_number === "60" && h.metadata.edition === "2006"));
});

test("overviewDemote: multiplies overview scores by the threshold", () => {
  const c = ctx(makeEnv());
  c.hits = CORPUS.map((f) => ({ id: f.id, score: 1, metadata: f.meta, text: f.text }));
  overviewDemote.run(c);
  const ov = c.hits.find((h) => h.id === "r60-ov")!;
  const clause = c.hits.find((h) => h.id === "r60-52")!;
  assert.ok(Math.abs(ov.score - 0.85) < 1e-9);
  assert.equal(clause.score, 1);
});

test("familyBoost: family chunk tops doc-scoped pools; sort is applied", () => {
  const c = ctx(makeEnv(), { filter: { doc_number: "60" } });
  c.hits = CORPUS.slice(0, 4).map((f) => ({ id: f.id, score: 0.5, metadata: f.meta, text: f.text }));
  familyBoost.run(c);
  assert.equal(c.hits[0].id, "r60-fam");
  assert.ok(c.hits[0].score > 1);
});

test("termNudge: the clause whose head is the term rises", () => {
  const c = ctx(makeEnv(), { u: { term: "load cell" } as any });
  c.hits = CORPUS.slice(0, 8).map((f) => ({ id: f.id, score: f.id === "r60-ov" ? 0.9 : 0.5, metadata: f.meta, text: f.text }));
  termNudge.run(c);
  assert.equal(c.hits[0].id, "r60-52");
});

test("editionSteer: same-publication older edition demoted below newer", () => {
  const c = ctx(makeEnv());
  c.hits = [
    { id: "r87-95", score: 0.82, metadata: CORPUS[6].meta, text: CORPUS[6].text },
    { id: "r87-04", score: 0.8, metadata: CORPUS[5].meta, text: CORPUS[5].text },
    { id: "d117", score: 0.7, metadata: CORPUS[7].meta, text: CORPUS[7].text },
  ];
  editionSteer.run(c);
  const i04 = c.hits.findIndex((h) => h.id === "r87-04");
  const i95 = c.hits.findIndex((h) => h.id === "r87-95");
  assert.ok(i04 < i95, "current edition did not outrank the superseded one");
});

test("diversity: caps per publication and overviews globally", () => {
  const c = ctx(makeEnv());
  // three overviews of the same publication + three clauses of another
  c.hits = [
    { id: "a", score: 1, metadata: { ...CORPUS[0].meta, docidentifier: "X" }, text: "" },
    { id: "b", score: 1, metadata: { ...CORPUS[0].meta, docidentifier: "X" }, text: "" },
    { id: "d", score: 1, metadata: { ...CORPUS[2].meta, docidentifier: "Y" }, text: "" },
    { id: "e", score: 1, metadata: { ...CORPUS[2].meta, docidentifier: "Y" }, text: "" },
    { id: "f", score: 1, metadata: { ...CORPUS[2].meta, docidentifier: "Y" }, text: "" },
    { id: "g", score: 1, metadata: { ...CORPUS[2].meta, docidentifier: "Y" }, text: "" },
  ];
  diversity.run(c);
  const nX = c.finalHits.filter((h) => h.metadata.docidentifier === "X").length;
  const nY = c.finalHits.filter((h) => h.metadata.docidentifier === "Y").length;
  assert.equal(nX, 1, "overview cap per doc is 1");
  assert.equal(nY, 2, "clause cap per doc is 2");
});

test("windowFloor: near-miss passages drop, typed units stay, never below two", () => {
  const c = ctx(makeEnv());
  c.finalHits = [
    { id: "top", score: 0, rerank_score: 1, metadata: CORPUS[2].meta, text: "" },
    { id: "typed", score: 0, rerank_score: 0.01, metadata: CORPUS[3].meta, text: "" }, // exempt (unit_id)
    { id: "near", score: 0, rerank_score: 0.5, metadata: CORPUS[5].meta, text: "" },
    { id: "miss", score: 0, rerank_score: 0.05, metadata: CORPUS[7].meta, text: "" },
  ];
  windowFloor.run(c);
  const ids = c.finalHits.map((h) => h.id);
  assert.ok(!ids.includes("miss"), "near-miss not floored");
  assert.ok(ids.includes("typed"), "typed unit dropped despite exemption");
  assert.ok(ids.includes("near"));
});

test("dedup: ancestor-descendant same-chain collapse passthrough", () => {
  const c = ctx(makeEnv());
  c.finalHits = [
    { id: "p", score: 1, metadata: { ...CORPUS[2].meta, clause_anchor: "5" }, text: "a load cell converts force" },
    { id: "ch", score: 0.9, metadata: { ...CORPUS[2].meta, clause_anchor: "5.2" }, text: "a load cell converts force into a signal" },
    { id: "other", score: 0.8, metadata: CORPUS[7].meta, text: "humidity chamber" },
  ];
  dedup.run(c);
  const ids = c.finalHits.map((h) => h.id);
  assert.ok(!ids.includes("ch") || !ids.includes("p"), "same-chain pair not collapsed");
  assert.ok(ids.includes("other"));
});

test("additive failure: a throwing additive stage leaves the context intact", async () => {
  const boom = { name: "boom", failure: "additive" as const, run: () => { throw new Error("lane down"); } };
  const c = ctx(makeEnv());
  let ranAfter = false;
  const after = { name: "after", run: () => { ranAfter = true; } };
  await runStages([boom, after], c);
  assert.ok(ranAfter, "the runner stopped after an additive failure");
});

test("dense: the in-code scope starvation falls back to the platform's doc filter (the R 134-2 figure question)", async () => {
  // the vector-level top-K held ZERO members of the asked document. The
  // document's own nearest chunks come from Vectorize's metadata filter on
  // doc_number — the one shape this index answers. The fake enforces the
  // platform's rules as measured 2026-12-03, so the shape this fallback
  // shipped with until then — top K 100 with full metadata — fails here
  // exactly as it failed in production every time it fired (40025).
  const { dense } = await import("../workers/worker_public/src/stages/dense.ts");
  const others = Array.from({ length: 50 }, (_, i) => ({ id: `other-${i}`, score: 0.9 - i / 100, metadata: { doc_number: "76" } }));
  const docMembers = [
    { id: "fig-1", score: 0.55, metadata: { doc_number: "134", docidentifier: "OIML R 134-2", block: "figure", unit_id: "u:fig" } },
    { id: "clause-1", score: 0.52, metadata: { doc_number: "134", docidentifier: "OIML R 134-2" } },
  ];
  const queries: any[] = [];
  const platform = { query: async (vector: number[], q: any) => {
    queries.push(q);
    if (q.returnMetadata === "all" && q.topK > 50) throw new Error("VECTOR_QUERY_ERROR (code = 40025): with returnValues=true or returnMetadata=all, max top K is 50");
    const wanted = q.filter?.doc_number?.$in ?? (q.filter?.doc_number?.$eq ? [q.filter.doc_number.$eq] : null);
    if (q.filter && !wanted) return { matches: [] }; // filters answer on doc_number only
    const pool = wanted ? docMembers.filter((d) => wanted.includes(d.metadata.doc_number)) : others;
    return { matches: pool.slice(0, q.topK) };
  } };
  const c: any = { env: { VECTORIZE: platform }, query: "figure eccentricity test", rq: "eccentricity test", folded: "eccentricity test", vector: [0.1], u: null, filters: { doc_number: "134" }, matches: [], hits: [], finalHits: [], opts: {}, lane: {} };
  await dense.run(c);
  const widened = queries.find((q) => q.filter);
  assert.ok(widened, "the starvation re-query fired");
  assert.deepEqual(widened.filter, { doc_number: { $in: ["134"] } });
  assert.ok(widened.topK <= 50, "inside the platform's cap for a metadata-bearing query");
  assert.ok(!queries.some((q) => q.returnMetadata === "all" && q.topK > 50), "no request over the cap");
  const inDoc = c.matches.filter((m: any) => m.metadata?.doc_number === "134");
  assert.ok(inDoc.length >= 2);
});

test("dense: a starving scope whose document yields nothing still widens with the unfiltered ranking", async () => {
  const { dense } = await import("../workers/worker_public/src/stages/dense.ts");
  const others = Array.from({ length: 12 }, (_, i) => ({ id: `other-${i}`, score: 0.9 - i / 100, metadata: { doc_number: "76" } }));
  const env = { VECTORIZE: { query: async (vector: number[], q: any) => ({ matches: q.filter ? [] : others }) } };
  const c: any = { env, query: "q", rq: "q", folded: "q", vector: [0.1], u: null, filters: { doc_number: "134" }, matches: [], hits: [], finalHits: [], opts: {}, lane: {} };
  await dense.run(c);
  assert.equal(c.matches.length, others.length, "the ask is answered from the unfiltered ranking rather than nothing");
});

test("dense: a rejected doc-filter re-query never breaks the ask", async () => {
  const { dense } = await import("../workers/worker_public/src/stages/dense.ts");
  const others = Array.from({ length: 12 }, (_, i) => ({ id: `other-${i}`, score: 0.9 - i / 100, metadata: { doc_number: "76" } }));
  const env = { VECTORIZE: { query: async (vector: number[], q: any) => { if (q.filter) throw new Error("VECTORIZE transient"); return { matches: others }; } } };
  const c: any = { env, query: "q", rq: "q", folded: "q", vector: [0.1], u: null, filters: { doc_number: "134" }, matches: [], hits: [], finalHits: [], opts: {}, lane: {} };
  await dense.run(c);
  assert.equal(c.matches.length, others.length);
});

test("dense: a scope that matches never asks for the document filter", async () => {
  const { dense } = await import("../workers/worker_public/src/stages/dense.ts");
  const own = Array.from({ length: 12 }, (_, i) => ({ id: `own-${i}`, score: 0.9 - i / 100, metadata: { doc_number: "134" } }));
  const queries: any[] = [];
  const env = { VECTORIZE: { query: async (vector: number[], q: any) => { queries.push(q); return { matches: own }; } } };
  const c: any = { env, query: "q", rq: "q", folded: "q", vector: [0.1], u: null, filters: { doc_number: "134" }, matches: [], hits: [], finalHits: [], opts: {}, lane: {} };
  await dense.run(c);
  assert.equal(queries.length, 1, "zero behavior when the scope matches");
  assert.equal(queries[0].filter, undefined);
  assert.deepEqual(c.matches.map((m: any) => m.id), own.map((m) => m.id));
});

test("rerank + editionSteer: an empty-text cert vector does not poison bge-reranker-base or edition spread", async () => {
  const { rerankStage } = await import("../workers/worker_public/src/stages/rerank.ts");
  const strictAi = {
    run: async (_m: string, body: any) => {
      for (let i = 0; i < (body?.contexts?.length ?? 0); i++) {
        const t = typeof body.contexts[i] === "string" ? body.contexts[i] : body.contexts[i]?.text;
        if (!t || !t.trim()) throw new Error(`AiError: Bad input: Length of '/contexts/${i}/text' must be >= 1 not met (code 5006)`);
      }
      return { data: body.contexts.map((c: any) => (String(c.text).includes("E2") ? 0.95 : 0.2)) };
    },
  };
  const c: any = {
    env: { AI: strictAi },
    query: "MPE for E2 weights in R 111",
    rq: "MPE for E2 weights in R 111",
    folded: "MPE for E2 weights in R 111",
    vector: [0.1],
    u: null,
    filters: { doc_number: "111" },
    filter: { doc_number: "111" },
    matches: [],
    hits: [
      { id: "cert:R111/2004", score: 0.72, metadata: { doc_number: "111", docidentifier: "R111/2004", doctype: "certificate", edition: "2025", language: "en", clause_anchor: "" }, text: "" },
      { id: "r148-lex", score: 0.48, metadata: { doc_number: "148", docidentifier: "OIML R 148", doctype: "R", edition: "2020", language: "en", clause_anchor: "5" }, text: "other instrument errors" },
      { id: "r111-e2", score: 0.65, metadata: { doc_number: "111", docidentifier: "OIML R 111-1", doctype: "R", edition: "2004", language: "en", clause_anchor: "5.3" }, text: "Table 1 MPE for class E2 weights" },
    ],
    finalHits: [],
    lexicalHits: [],
    opts: {},
    lane: {},
  };
  await runStages([rerankStage, editionSteer], c);
  assert.equal(c.hits[0].id, "r111-e2");
  assert.equal(c.hits[c.hits.length - 1].id, "cert:R111/2004");
  for (const h of c.hits) assert.ok(Number.isFinite(h.rerank_score), `non-finite rerank_score on ${h.id}: ${h.rerank_score}`);
});

test("dense: a sparse scope (e.g. 1 stray R 29 hit when asking about D 29) still pulls the document's own members via native filter", async () => {
  const { dense } = await import("../workers/worker_public/src/stages/dense.ts");
  const top50 = [
    { id: "r29-1", score: 0.72, metadata: { doc_number: "29", docidentifier: "OIML R 29" } },
    ...Array.from({ length: 49 }, (_, i) => ({ id: `other-${i}`, score: 0.7 - i / 200, metadata: { doc_number: "18" } })),
  ];
  const doc29 = [
    { id: "r29-1", score: 0.72, metadata: { doc_number: "29", docidentifier: "OIML R 29" } },
    { id: "d29-ov", score: 0.58, metadata: { doc_number: "29", docidentifier: "OIML D 29", clause_anchor: "overview" } },
    { id: "d29-1", score: 0.55, metadata: { doc_number: "29", docidentifier: "OIML D 29", clause_anchor: "1" } },
  ];
  const env = { VECTORIZE: { query: async (_v: number[], q: any) => ({ matches: q.filter ? doc29 : top50 }) } };
  const c: any = { env, query: "What is OIML D 29?", rq: "What is OIML D 29?", folded: "What is OIML D 29?", vector: [0.1], u: null, filters: { doc_number: "29" }, matches: [], hits: [], finalHits: [], opts: {}, lane: {} };
  await dense.run(c);
  const ids = c.matches.map((m: any) => m.id);
  assert.ok(ids.includes("d29-ov") && ids.includes("d29-1"), "D 29 chunks must be fetched even when 1 stray R 29 hit matched");
});
