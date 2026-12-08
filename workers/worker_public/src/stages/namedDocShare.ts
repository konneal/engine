// Named-document share (law 13's composition question, prototype): a
// process-intent question that NAMES a publication keeps a guaranteed
// share of that publication's passages. process_intent drops the named
// document's dense scope BY DESIGN — the certification-system answer
// lives outside the publication — and 0.2.200 closed the classifier's
// misdraws by naming the flag's boundary in the prompt. The residual
// composition gap stays: even a TRUE process question reads better with
// the named publication's own clauses within reach, and a question the
// classifier misdraws (the evening peak measured 5 of 6 on edition
// questions before 0.2.200) lost its window entirely. This stage does
// NOT scope: the pool stays full-corpus, the process corpus ranks
// freely. It embeds the USER'S OWN words (a lane that exists for the
// user's surface is fed that surface — the lexicalQuery lesson), runs a
// small doc-filtered dense query, and seats the best still-absent
// matches into the window — appended after ranking without a rerank
// score, the way the window floor keeps every structurally-guaranteed
// unit. Never under a declared seal: the chip's hard scope already
// binds its family, and a seat that argues with it would re-open the
// 2026-09-08 refusal.
import { THRESHOLDS, MODELS } from "../config.ts";
import { embed } from "../ai.ts";
import { portModelRunner, portIndex } from "../env.ts";
import { toHits } from "../../../shared/chunk.ts";
import type { Stage } from "./types.ts";

export const namedDocShare: Stage = {
  name: "named-doc-share",
  failure: "additive",
  when: (c) => !!(c.u?.process_intent && c.u?.doc_number) && !c.opts.sealScope,
  run: async (c) => {
    const doc = c.u!.doc_number!;
    const present = c.finalHits.filter((h) => h.metadata.doc_number === doc).length;
    if (present >= THRESHOLDS.namedDocShareSeats) return;
    const vec = await embed(portModelRunner(c.env), MODELS.embed, c.folded);
    const matches = await portIndex(c.env, "public").query({
      vector: vec,
      topK: THRESHOLDS.namedDocShareK,
      filter: { doc_number: doc },
    });
    const seen = new Set(c.finalHits.map((h) => h.id));
    const seated = toHits(matches.filter((m) => !seen.has(m.id))).slice(
      0,
      Math.max(0, THRESHOLDS.namedDocShareSeats - present),
    );
    if (!seated.length) return;
    c.finalHits = [...c.finalHits, ...seated];
    console.log("named-doc share: seated", seated.length, "passage(s) of doc", doc, "(", present, "already in window )");
  },
};
