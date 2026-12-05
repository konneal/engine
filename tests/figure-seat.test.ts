// The figure seat is part-precise (engine 0.2.196). Every part of a family
// carries the family's doc_number — R 60-1, R 60-2 and R 60-A all say "60"
// — so a seat by number returned three of the family's eight figures
// regardless of the part the question named: "What does Figure 2 in OIML
// R 60-2 show?" seated R 60-1's figures (measured 2026-12-05).
import { test } from "node:test";
import assert from "node:assert/strict";
import { figureSeat } from "../workers/worker_public/src/stages/figureSeat.ts";
import type { PipelineContext } from "../workers/worker_public/src/stages/types.ts";
import type { Hit } from "../workers/worker_public/shared/chunk.ts";

const Q = "What does Figure 2 in OIML R 60-2 show?";

function figureRow(unit: string, docId: string, dn: string, anchor: string) {
  return {
    id: `c-${unit}`,
    doc_id: docId,
    docidentifier: dn,
    clause_anchor: anchor,
    clause_title: `figure ${anchor}`,
    doc_number: "60",
    edition: "2021",
    language: "en",
    status: "in-force",
    corpus: "oiml",
    tier: "curated",
    text: `${dn} figure ${anchor}`,
    unit_id: unit,
  };
}

function ctx(u: Record<string, unknown>, rowsBy: { like?: unknown[]; number?: unknown[] }, finals: Hit[] = []) {
  const calls: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          calls.push({ sql, binds: values });
          return {
            async all() {
              if (sql.includes("docidentifier LIKE")) return { results: rowsBy.like ?? [] };
              return { results: rowsBy.number ?? [] };
            },
            async first() {
              return (await this.all()).results[0] ?? null;
            },
            async run() {
              return {};
            },
          };
        },
        async all() {
          return this.bind().all();
        },
        async first() {
          return this.bind().first();
        },
        async run() {
          return {};
        },
      };
    },
    async batch() {
      return [];
    },
  };
  const c = {
    query: Q,
    filters: { doc_number: "60" },
    u,
    glossary: [],
    hits: [],
    finalHits: finals,
    env: { DB: db },
    vector: [0.1],
  } as unknown as PipelineContext;
  return { c, calls };
}

test("a part reference seats that part's own figures, by identifier", async () => {
  const rows = [figureRow("u:fig-1", "mko:oiml-r-60-2", "OIML R 60-2", "2.4"), figureRow("u:fig-2", "mko:oiml-r-60-2", "OIML R 60-2", "2.11.2")];
  const { c, calls } = ctx({ docidentifier: "OIML R 60-2", doc_number: "60" }, { like: rows });
  await figureSeat.run(c);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /docidentifier LIKE \?1/);
  assert.deepEqual(calls[0].binds, ["%OIML R 60-2"]);
  assert.deepEqual(c.finalHits.map((h) => h.metadata.unit_id), ["u:fig-1", "u:fig-2"]);
  assert.ok(c.finalHits.every((h) => h.metadata.docidentifier === "OIML R 60-2" && h.metadata.block === "figure"));
});

test("a family reference keeps the seat by number", async () => {
  const { c, calls } = ctx({ docidentifier: "OIML R 60", doc_number: "60" }, { number: [figureRow("u:fig-1", "mko:oiml-r-60-1", "OIML R 60-1", "2.3")] });
  await figureSeat.run(c);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /doc_number = \?1/);
  assert.deepEqual(calls[0].binds, ["60"]);
  assert.equal(c.finalHits.length, 1);
});

test("an identifier the chunks do not carry falls back to the family's figures", async () => {
  const { c, calls } = ctx({ docidentifier: "OIML R 60-2", doc_number: "60" }, { like: [], number: [figureRow("u:fig-1", "mko:oiml-r-60-1", "OIML R 60-1", "2.3")] });
  await figureSeat.run(c);
  assert.equal(calls.length, 2);
  assert.match(calls[1].sql, /doc_number = \?1/);
  assert.equal(c.finalHits.length, 1);
});

test("figures already in the window are not seated twice", async () => {
  const present = { id: "x", score: 0.4, text: "figure", metadata: { block: "figure", unit_id: "u:fig-1", doc_number: "60", docidentifier: "OIML R 60-2" } } as unknown as Hit;
  const { c } = ctx({ docidentifier: "OIML R 60-2", doc_number: "60" }, { like: [figureRow("u:fig-1", "mko:oiml-r-60-2", "OIML R 60-2", "2.4"), figureRow("u:fig-2", "mko:oiml-r-60-2", "OIML R 60-2", "2.11.2")] }, [present]);
  await figureSeat.run(c);
  assert.deepEqual(c.finalHits.map((h) => h.metadata.unit_id), ["u:fig-2", "u:fig-1"]);
});

test("only a figure-seeking question seats, and a question naming nothing uses the window", async () => {
  const { c } = ctx({ docidentifier: null, doc_number: null }, { number: [figureRow("u:fig-1", "mko:oiml-r-60-1", "OIML R 60-1", "2.3")] }, [
    { id: "p", score: 0.5, text: "prose", metadata: { doc_number: "76", docidentifier: "OIML R 76-1" } } as unknown as Hit,
  ]);
  assert.equal(figureSeat.when!(c), true);
  await figureSeat.run(c);
  assert.equal(c.finalHits.length, 2, "the window's most frequent doc_number scoped the seat");
  const plain = { ...c, query: "What is the minimum verification interval?" } as PipelineContext;
  assert.equal(figureSeat.when!(plain), false);
});
