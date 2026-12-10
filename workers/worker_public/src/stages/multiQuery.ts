// Multi-Query RAG-Fusion: generate 2-3 alternative phrasings, retrieve
// for each, fuse via RRF. Different phrasings surface documents the
// original query misses.
// Ref: RAG-Fusion paper (Semantic Scholar b4d1da74); dev.to 2026 blueprint
//
// PRIMARY-WEIGHTED (engine 0.2.206): the fusion used to count the
// primary ranking and a variant ranking alike — 1/(K+rank) each — so two
// variants agreeing on a document could outscore the primary's own top,
// and the variants are MODEL-GENERATED: their wording drifts draw to
// draw, which is the measured pool-churn class (2026-12-07 standing
// variance: identical questions drew different windows because the
// variant sets shifted; the good windows came from the lanes that don't
// drift). The primary's contribution now carries
// THRESHOLDS.multiQueryPrimaryWeight (2.0): a variant-only document
// needs roughly TWO variants' agreement to outrank a primary-top
// passage — the recall benefit keeps, the drift damps.
import { embed } from "../ai.ts";
import { LIMITS, MODELS, THRESHOLDS } from "../config.ts";
import { toHits, type Stage } from "./types.ts";
import type { Hit } from "../../../shared/chunk.ts";

const RRF_K = 60;

export const multiQuery: Stage = {
  name: "multi-query",
  when: (c) => !!c.u?.query_variants?.length,
  prefetch: (c) => {
    const { env, filter, u } = c;
    // the variants are independent queries — embed + search them in
    // PARALLEL (and ahead of the dense lane, via prefetch); a serial
    // loop paid 2 x (embed + query) round trips on the hot path for
    // zero quality difference (same candidate set)
    c.lane["multi-query"] = Promise.all(
      u!.query_variants!.slice(0, 3).map(async (variant) => {
        try {
          const vv = await embed(env.AI, MODELS.embed, variant);
          const vres = await env.VECTORIZE.query(vv, { topK: 20, returnMetadata: "all", ...(filter ? { filter } : {}) });
          return toHits(vres.matches ?? []);
        } catch {
          return [] as never[]; // variant retrieval failure — primary results stand
        }
      }),
    );
  },
  run: async (c) => {
    const variantResults = ((await c.lane["multi-query"]!) as Hit[][]).filter((r) => r.length > 0);
    // RRF fuse: the primary ranking (weighted) + each variant ranking
    if (variantResults.length > 0) {
      const allRankings: Array<{ hits: Hit[]; weight: number }> = [
        { hits: toHits(c.matches), weight: THRESHOLDS.multiQueryPrimaryWeight },
        ...variantResults.map((hits) => ({ hits, weight: 1 })),
      ];
      const scores = new Map<string, number>();
      const byId = new Map<string, Hit>();
      allRankings.forEach(({ hits, weight }) => {
        hits.forEach((h, i) => {
          scores.set(h.id, (scores.get(h.id) ?? 0) + weight / (RRF_K + i + 1));
          byId.set(h.id, h);
        });
      });
      const fused = [...scores.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, LIMITS.retrieveK)
        .map(([id]) => byId.get(id)!)
        .filter(Boolean);
      if (fused.length > 0) {
        c.matches = fused.map((h) => ({ id: h.id, score: h.score, metadata: h.metadata }));
      }
    }
  },
};
