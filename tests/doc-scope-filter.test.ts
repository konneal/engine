// The platform-side form of a doc scope (workers/worker_public/src/
// context.ts docScopeFilter). Vectorize answers a filter only on the
// fields the index has indexed for it — doc_number is one of the four on
// this index — and rejects `$and` / `$or` arrays, so a scope must be ONE
// field with `$in`. Pinned against the platform's measured behaviour
// (2026-12-03, production index).
import { test } from "node:test";
import assert from "node:assert/strict";
import { docScopeFilter } from "../workers/worker_public/src/context.ts";

test("a base scope asks for its own number", () => {
  assert.deepEqual(docScopeFilter("60"), { doc_number: { $in: ["60"] } });
  assert.deepEqual(docScopeFilter("111"), { doc_number: { $in: ["111"] } });
});

test("a part scope also asks for the family's base — the index keys parts both ways", () => {
  assert.deepEqual(docScopeFilter("60-1"), { doc_number: { $in: ["60-1", "60"] } });
  assert.deepEqual(docScopeFilter("100-1"), { doc_number: { $in: ["100-1", "100"] } });
});

test("the shape is one filterable field — never an $and / $or array, which the platform rejects", () => {
  for (const scope of ["60", "60-1", "111"]) {
    const f = docScopeFilter(scope) as any;
    assert.deepEqual(Object.keys(f), ["doc_number"]);
    assert.deepEqual(Object.keys(f.doc_number), ["$in"]);
    assert.ok(f.doc_number.$in.every((x: unknown) => typeof x === "string"));
    assert.equal(JSON.stringify(f).includes("$and"), false);
  }
});
