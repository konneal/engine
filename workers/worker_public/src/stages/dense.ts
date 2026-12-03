// Dense lane (blocking): the primary Vectorize query over the folded
// retrieval query. Three shapes: Option C optimistic reuse (identical
// query, no filter — bit-for-bit same candidates, one serial round-trip
// saved), the doc/edition-filtered query with its guessed-pin drop and
// sparse-filter widen, and the plain unfiltered query.
import { LIMITS } from "../config.ts";
import { docScopeFilter, matchesDocScope } from "../context.ts";
import type { Stage } from "./types.ts";

export const dense: Stage = {
  name: "dense",
  run: async (c) => {
    const { env, filters, vector, opts, rq, folded } = c;
    // The scope does not ride the first query: the platform's metadata
    // filter answers only on the fields the index has indexed for it, so
    // the unfiltered top-K is scoped in code, and the document's own
    // nearest chunks come from the native filter only when that scope
    // starves (below).
    const q: any = { topK: LIMITS.retrieveK, returnMetadata: "all" };
    const optimistic = opts.optimisticHits ?? [];
    const sameLane = rq === folded; // optimistic vector === this lane's vector
    if (!filters?.doc_number && sameLane && optimistic.length) {
      // Option C fast path: the unfiltered dense query already ran
      // concurrently with understanding — same vector, same topK, no
      // filter. Reusing it skips one serial Vectorize round-trip with a
      // bit-for-bit identical candidate set.
      c.matches = optimistic.map((h) => ({ id: h.id, score: h.score, metadata: h.metadata }));
      console.log("optimistic lane: reused", c.matches.length, "dense hits (no re-query)");
      // NOTE: when rq diverged (standalone_query / override) the
      // optimistic hits are deliberately NOT unioned. Measured
      // 2026-08-30: injecting the raw question's top-50 into a
      // rewritten query's pool let topically close but wrong documents
      // outscore the correct ones under the cross-encoder — recall@5
      // fell 94.3% → 89.7% (golden ×3). The optimistic lane may only
      // REPLACE an identical query, never dilute a better one.
      return;
    }
    if (filters?.doc_number) {
      const allMatches: any[] = (await env.VECTORIZE.query(vector, q)).matches ?? [];
      const before = allMatches.length;
      let docMatches = allMatches.filter((m) => matchesDocScope(m.metadata ?? {}, filters.doc_number!));
      // When the global top-K holds fewer than rerankKeep hits for the named
      // doc_number (e.g. 0 hits, or 1 stray R 29 hit when asking about D 29),
      // query Vectorize's native doc_number filter before widening to unrelated
      // documents.
      if (docMatches.length < LIMITS.rerankKeep) {
        try {
          const own: any = await env.VECTORIZE.query(vector, { ...q, filter: docScopeFilter(filters.doc_number) });
          const ownMatches = (own.matches ?? []).filter((m: any) => matchesDocScope(m.metadata ?? {}, filters.doc_number!));
          const seen = new Set(docMatches.map((m: any) => m.id));
          const added = ownMatches.filter((m: any) => !seen.has(m.id));
          if (added.length) {
            docMatches = [...docMatches, ...added];
            console.log("dense scope sparse → native doc filter:", docMatches.length, "doc members");
          }
        } catch (e) {
          console.log("dense scope starvation re-query failed:", String(e).slice(0, 120));
        }
      }
      let matches: any[] = filters.edition
        ? docMatches.filter((m) => !m.metadata?.edition || String(m.metadata.edition) === filters.edition)
        : docMatches;
      console.log("dense scope (in code):", before, "→", matches.length, "in doc", filters.doc_number, filters.edition ? `@${filters.edition}` : "");
      if (filters && filters.edition && matches.length < 3) {
        if (docMatches.length > matches.length) {
          console.log("edition pin dropped:", filters.doc_number, "@", filters.edition, "→", docMatches.length, "doc-scoped hits (edition not in corpus)");
          matches = docMatches;
          filters.edition = undefined;
        }
      }
      if (matches.length < LIMITS.rerankKeep) {
        // sparse doc filter → widen with the unfiltered ranking. Same
        // lane: the optimistic results ARE that ranking (identical
        // vector, no filter) — reuse them; otherwise re-query with this
        // lane's vector.
        const unfiltered = sameLane && optimistic.length
          ? optimistic.map((h) => ({ id: h.id, score: h.score, metadata: h.metadata }))
          : (await env.VECTORIZE.query(vector, { topK: LIMITS.retrieveK, returnMetadata: "all" })).matches ?? [];
        const seen = new Set(matches.map((m: any) => m.id));
        matches = [...matches, ...unfiltered.filter((m: any) => !seen.has(m.id))];
      }
      c.matches = matches;
      return;
    }
    c.matches = (await env.VECTORIZE.query(vector, q)).matches ?? [];
  },
};
