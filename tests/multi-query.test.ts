// Primary-weighted multi-query fusion (the standing-variance fix): the
// RAG-fusion RRF used to count the USER'S ranking and a model-generated
// variant's alike, so variant drift — the measured pool-churn class —
// could outvote the primary's own top. The primary now carries
// THRESHOLDS.multiQueryPrimaryWeight: one variant's rank-1 can no longer
// beat even the primary's rank-4, two variants' agreement ties the
// primary's own top (stable order keeps the primary first), and a full
// variant consensus still outranks it — the recall keeps, the drift damps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { multiQuery } from "../workers/worker_public/src/stages/multiQuery.ts";
import { THRESHOLDS } from "../workers/worker_public/src/config.ts";

const hit = (id: string, score: number) => ({ id, score, metadata: { doc_id: "d", docidentifier: "R 60", doctype: "R", doc_number: "60", edition: "2021", language: "en", clause_anchor: "1", clause_title: "", tier: "", corpus: "fixture" }, text: `text ${id}` });
const match = (id: string, score: number) => ({ id, score, metadata: (hit(id, score).metadata) });

function ctx(matches: any[], variantRankings: string[][]) {
  return {
    matches,
    lane: { "multi-query": Promise.resolve(variantRankings.map((ids) => ids.map((id, i) => hit(id, 1 - i * 0.01)))) },
    u: { query_variants: ["v1", "v2", "v3"] },
  } as any;
}

const fusedIds = async (c: any) => (await multiQuery.run!(c), c.matches.map((m: any) => m.id));

test("one variant's top can no longer outvote the primary's own ranking", async () => {
  // the old scheme flipped here: the variant's rank-1 (1/61) beat the
  // primary's rank-2 (1/62); weighted, the primary's rank-2 (2/62) wins
  const c = ctx([match("a", 0.9), match("b", 0.8)], [["c", "x"], ["d", "y"], ["e", "z"]]);
  const ids = await fusedIds(c);
  assert.ok(ids.indexOf("b") < ids.indexOf("c"), `primary rank-2 must beat a single variant rank-1: ${ids}`);
});

test("two variants' agreement ties the primary's top, and the primary keeps its seat", async () => {
  const c = ctx([match("a", 0.9), match("b", 0.8)], [["c"], ["c"], ["x"]]);
  const ids = await fusedIds(c);
  assert.equal(ids.indexOf("a"), 0, `primary rank-1 stays first on the 2/61 tie: ${ids}`);
  assert.ok(ids.indexOf("c") < ids.indexOf("b"), "the two-variant agreement still outranks the primary's rank-2");
});

test("a full variant consensus still outranks the primary's own top — recall keeps", async () => {
  const c = ctx([match("a", 0.9)], [["c"], ["c"], ["c"]]);
  const ids = await fusedIds(c);
  assert.equal(ids.indexOf("c"), 0, `three variants agreeing outrank the primary top: ${ids}`);
  assert.ok(ids.indexOf("a") < ids.indexOf("x") || ids.indexOf("x") < 0);
});

test("variant retrieval failure leaves the primary ranking standing", async () => {
  const c: any = {
    matches: [match("a", 0.9), match("b", 0.8)],
    lane: { "multi-query": Promise.resolve([[], [], []]) },
    u: { query_variants: ["v1", "v2", "v3"] },
  };
  await multiQuery.run!(c);
  assert.deepEqual(c.matches.map((m: any) => m.id), ["a", "b"]);
});

test("the weight is a conscious threshold", () => {
  assert.equal(THRESHOLDS.multiQueryPrimaryWeight, 2);
});
