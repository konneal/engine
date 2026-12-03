import { test } from "node:test";
import assert from "node:assert/strict";
import { ftsMatchQuery, rowsToHits } from "../workers/worker_public/src/lexical.ts";

test("drops stopwords, keeps jargon", () => {
  const q = ftsMatchQuery("What is the maximum permissible error for class III?");
  assert.ok(q);
  assert.ok(q!.includes('"maximum"'));
  assert.ok(q!.includes('"permissible"'));
  assert.ok(q!.includes('"error"'));
  assert.ok(!q!.includes('"the"'));
  assert.ok(!q!.includes('"what"'));
});

test("empty after stopwords → null", () => {
  assert.equal(ftsMatchQuery("what is the"), null);
});

test("part numbers and n_LC survive", () => {
  const q = ftsMatchQuery("n_LC limits R 60-1");
  assert.ok(q!.includes('"n_lc"') || q!.includes('"n_LC"') || q!.toLowerCase().includes("n_lc"));
});

test("rowsToHits maps negative SQLite FTS5 bm25() ranks monotonically below dense cosine scores", () => {
  const hits = rowsToHits([
    { id: "best", rank: -29.97, text: "strongest match" },
    { id: "mid", rank: -10.0, text: "medium match" },
    { id: "weak", rank: -1.0, text: "weak match" },
  ]);
  assert.ok(hits[0].score > hits[1].score && hits[1].score > hits[2].score);
  for (const h of hits) assert.ok(h.score > 0 && h.score < 0.5, `expected < 0.5, got ${h.score}`);
});
