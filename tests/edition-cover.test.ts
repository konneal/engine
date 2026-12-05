// Edition cover under a document scope (the 2026-12-05 figure window):
// the cover reads the active edition's first chunks for every document
// the pool holds, at one score just under the top passage. A pool can
// still hold an off-document passage a cross-document lane merged —
// under a scope the cover must seat the scoped document's edition only,
// at the scope's grain (a part scope never covers the sibling part).
import { test } from "node:test";
import assert from "node:assert/strict";
import { editionCover } from "../workers/worker_public/src/stages/editionCover.ts";
import { setProfile } from "../workers/worker_public/src/profile.ts";
import { PROFILE } from "../workers/worker_public/src/profile.gen.ts";
import type { Hit } from "../workers/shared/chunk.ts";

// the cover resolves families through the profile's codec (codecs.ts);
// the profile under test declares the type-letter grammar
setProfile({ ...PROFILE, publisher: { ...PROFILE.publisher, codec: "oiml-pubid" } });

const hit = (id: string, docidentifier: string, doc_number: string, edition: string, score: number): Hit =>
  ({ id, score, rerank_score: score, text: `passage ${id}`, metadata: { doc_id: "", docidentifier, doctype: "R", doc_number, edition, language: "en", clause_anchor: "5.1", clause_title: "", tier: "", corpus: "fixture" } } as Hit);

const POOL = [
  hit("r60-2-clause", "R 60-2", "60", "2006", 0.9),
  hit("r60-1-clause", "R 60-1", "60", "2006", 0.8),
  hit("d25-overview", "D 25", "25", "2004", 0.7),
];

function env() {
  const asked: string[] = [];
  return {
    asked,
    DB: {
      prepare(sql: string) {
        return {
          bind(...args: string[]) {
            return {
              async all() {
                if (/FROM documents/i.test(sql)) {
                  return {
                    results: [
                      { docidentifier: "R 60-2", edition: "2021" },
                      { docidentifier: "D 25", edition: "2010" },
                      { docidentifier: "R 60-1", edition: "2021" },
                    ],
                  };
                }
                asked.push(`${args[0]}@${args[1]}`);
                return {
                  results: [{
                    id: `cover:${args[0]}`, rank: -2, text: `cover of ${args[0]}`, docidentifier: args[0], doc_number: "", doctype: "R",
                    edition: args[1], language: "en", clause_anchor: "overview", clause_title: "", status: "", superseded_by: "", corpus: "fixture", tier: "",
                  }],
                };
              },
            };
          },
        };
      },
    },
  };
}

function ctx(doc_number?: string) {
  const e = env();
  return { env: e, asked: e.asked, filters: doc_number ? { doc_number } : null, hits: POOL.map((h) => ({ ...h })) } as any;
}

test("unscoped: the pooled documents' active editions are covered (two at most), just under the top passage", async () => {
  const c = ctx();
  await editionCover.run(c);
  assert.deepEqual(c.asked.sort(), ["D 25@2010", "R 60-2@2021"], "the registry's order decides which two — another publication's cover is legit here");
  const cover = c.hits.find((h) => h.id === "cover:R 60-2")!;
  assert.ok(Math.abs(cover.score - 0.9 * 0.9) < 1e-9, "top score × the cover discount");
  assert.equal(cover.metadata.clause_anchor, "overview");
});

test("a part scope covers the scoped part only — the sibling and the off-document publication are never asked for", async () => {
  const c = ctx("60-2");
  await editionCover.run(c);
  assert.deepEqual(c.asked, ["R 60-2@2021"]);
  assert.ok(!c.hits.some((h) => h.id === "cover:D 25"), "the other publication's overview never enters the window");
});

test("a family scope covers the family's parts — the other publication's cover seat goes to the second part", async () => {
  const c = ctx("60");
  await editionCover.run(c);
  assert.deepEqual(c.asked.sort(), ["R 60-1@2021", "R 60-2@2021"]);
});

test("the guard: an edition pin skips the cover", () => {
  assert.equal(editionCover.when?.(ctx("60")), true);
  const pinned = ctx("60");
  pinned.filters = { doc_number: "60", edition: "2006" };
  assert.equal(editionCover.when?.(pinned), false);
});
