// Answer contract v2 — typed-chunk pin (FINAL position): doc-scoped
// queries get ONE typed unit chunk (table first) guaranteed a slot.
// Prose outranks serialized tables under the cross-encoder AND the
// per-doc diversity cap counts typed chunks against the same doc key —
// without this guarantee the model never sees a unit id to reference.
// Includes the small-to-big parent fetch: an embedded object answers
// WITH its clause — if the parent clause's prose passage is not already
// among the finals, one D1 read adds it. The typed unit cites; the
// clause grounds. And the reverse — clause completion: a ranked clause
// whose typed object no lane retrieved gets that object from D1.
import { LIMITS, THRESHOLDS } from "../config.ts";
import type { Hit } from "../../../shared/chunk";
import type { Stage } from "./types.ts";

const UNIT_COLS =
  "id, doc_id, docidentifier, doctype, doc_number, edition, language, clause_anchor, clause_title, status, superseded_by, corpus, tier, text, unit_id, block";

/** Question shapes whose ANSWER is a typed object: a stated quantity
 *  (minimum/maximum, a number, a limit, an MPE…) or a named
 *  table/figure/formula. Only these get the label-weighted pick and the
 *  clause completion — every other question keeps the plain overlap
 *  pick it had. */
const OBJECT_SEEKING =
  /\b(minimum|maximum|min|max|least|lowest|highest|numbers?|counts?|values?|limits?|ranges?|mpe|errors?|intervals?|tiers?|tables?|figures?|formulas?|equations?)\b|how many/i;

/** Function words: they match a label by accident, never by meaning. */
const LABEL_STOP = new Set([
  "the", "and", "for", "per", "with", "from", "into", "that", "this", "what", "which", "according",
  "does", "are", "how", "why", "when", "where", "who", "its", "their", "there", "about", "between",
  "across", "after", "before", "not", "can", "must", "shall", "has", "have", "had", "was", "were",
  "will", "would", "should",
]);

/** The serialized unit's structural labels — its caption, its column
 *  headers and its row labels: the parts that declare WHAT the object
 *  holds. Body cells merely mention. */
function labelText(h: Hit): string {
  const t = h.text.toLowerCase();
  const cols = /columns:(.*?)(?:; row:|$)/s.exec(t)?.[1] ?? "";
  const rows = [...t.matchAll(/(?:^|; )row: ([^|]+)/g)].map((m) => m[1]).join(" ");
  return `${h.metadata.clause_title ?? ""} ${cols} ${rows}`.toLowerCase();
}

/** The exact clause a hit speaks for. An MKO clause unit can carry its
 *  parent's anchor ("5.1" for §5.1.2) while its unit id names the
 *  clause; a plain chunk's anchor is its own. */
function clauseKeyOf(h: Hit): string {
  const m = /^u:sec-(.+)$/.exec(String(h.metadata.unit_id ?? ""));
  const key = m ? m[1] : String(h.metadata.clause_anchor ?? "");
  return /^(\d+|[A-Z])(\.\d+)*[A-Z]?$/.test(key) ? key : "";
}

/** A prose passage for the pin's purposes: not a summary, and not a
 *  table/figure/formula unit (an MKO clause unit has a unit id and
 *  block "clause" — it is still prose). */
const isProse = (h: Hit) =>
  !h.metadata.section_summary && (!h.metadata.unit_id || h.metadata.block === "clause" || !h.metadata.block);

/** Clause completion (big-to-small): the typed objects sitting under the
 *  top-ranked prose clauses, read from D1 by doc + exact clause. */
async function siblingUnits(env: any, prose: Hit[]): Promise<Hit[]> {
  if (!env.DB || !prose.length) return [];
  const found = await Promise.all(
    prose.map(async (h) => {
      const docId = String(h.metadata.doc_id ?? "");
      const key = clauseKeyOf(h);
      if (!docId || !key) return [];
      try {
        const res = await env.DB.prepare(
          `SELECT ${UNIT_COLS} FROM chunks WHERE doc_id = ?1 AND clause_anchor = ?2 AND block IN ('table','figure','formula') AND unit_id != '' LIMIT 8`,
        )
          .bind(docId, key)
          .all();
        return (res.results ?? []).map(
          (r: any) =>
            ({
              id: String(r.id),
              // it arrives through a ranked passage, like a descent child
              score: h.score * THRESHOLDS.sectionDescentDiscount,
              metadata: r,
              text: String(r.text ?? ""),
            }) as Hit,
        );
      } catch {
        return []; // additive lane; the retrieved pool stands
      }
    }),
  );
  const out: Hit[] = [];
  for (const list of found) for (const h of list) if (!out.some((x) => x.id === h.id)) out.push(h);
  return out;
}

/** Typed-chunk selection for the pin: among a doc's typed units pick the
 *  one whose text best overlaps the QUERY (the first candidate is wrong as
 *  often as right — annex example tables outrank nothing). Lexical-overlap
 *  heuristic over title + serialized rows; tables, figures and formulas
 *  compete on the same score so a figure question can pin the figure
 *  (which then feeds multimodal generation), while table-value questions
 *  still pin their table on overlap. When the query NAMES an artifact type
 *  ("figure", "table", "formula"/"equation"), units of that type get a
 *  dominating bonus — without it, clause units of the § tie with the
 *  figure under rerank variance and the multimodal answer flips on luck.
 *  For an object-seeking question the unit's LABELS are weighted over its
 *  body: the test-report format lists every quantity name of the family
 *  in blank forms, which win a plain term count and answer nothing. */
function pickTypedChunk(query: string, candidates: Hit[], ranked: Hit[]): Hit | null {
  if (!candidates.length) return null;
  const pool = candidates;
  const q = query.toLowerCase();
  const terms = q.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((t) => t.length > 2);
  const labelTerms = OBJECT_SEEKING.test(q) ? terms.filter((t) => !LABEL_STOP.has(t)) : [];
  const typeBonus: Record<string, number> = {};
  if (/\bfig(ure)?s?\b/.test(q)) typeBonus.figure = 1;
  if (/\btables?\b/.test(q)) typeBonus.table = 1;
  if (/\b(formulas?|equations?)\b/.test(q)) typeBonus.formula = 1;
  // the top-ranked PROSE passage usually sits in the answer clause: a
  // typed chunk from that same clause is the answering object, not a
  // same-topic example from an annex
  const topProse = ranked.find((h) => !h.metadata.unit_id);
  const topAnchor = topProse?.metadata.clause_anchor ?? "";
  let best: Hit | null = null;
  let bestScore = -1;
  for (const h of pool) {
    const hay = `${h.metadata.clause_title ?? ""} ${h.text}`.toLowerCase();
    let score = 0;
    for (const t of terms) if (hay.includes(t)) score++;
    if (typeBonus[h.metadata.block ?? ""]) score += terms.length * 2; // dominates
    else if (topAnchor && h.metadata.clause_anchor === topAnchor) score += terms.length;
    // blank annex FORMS (empty value cells) are not answer tables
    const cells = h.text.split("|").map((x) => x.trim());
    const filled = cells.filter((x) => x.length > 0).length;
    const density = cells.length ? filled / cells.length : 0;
    score += density * 2;
    if (labelTerms.length) {
      const labels = labelText(h);
      for (const t of labelTerms) if (labels.includes(t)) score += THRESHOLDS.typedLabelWeight;
    }
    if (score > bestScore) {
      bestScore = score;
      best = h;
    }
  }
  return best ?? pool[0];
}

export const typedPin: Stage = {
  name: "typed-pin",
  when: (c) => {
    // family scope: the hard doc filter, else the understanding's
    // family, else the UNION of the vocabulary link's candidate
    // families — a value question can straddle families that define
    // near-identical tables (n_LC class B = 5 000 exists in R 60-1 AND
    // R 76-2); pickTypedChunk's overlap + top-prose-anchor scoring then
    // picks the right table among them instead of the family choice
    // deciding in advance
    const glossaryFamilies = new Set<string>();
    for (const g of c.glossary) if (g.doc_number) glossaryFamilies.add(g.doc_number.split("-")[0]);
    const pinFamily = c.filters?.doc_number ?? c.u?.doc_number ?? null;
    return new Set<string>(pinFamily ? [pinFamily.split("-")[0]] : [...glossaryFamilies]).size > 0;
  },
  run: async (c) => {
    const { query, filters, u, glossary, hits, env } = c;
    const glossaryFamilies = new Set<string>();
    for (const g of glossary) if (g.doc_number) glossaryFamilies.add(g.doc_number.split("-")[0]);
    const pinFamily = filters?.doc_number ?? u?.doc_number ?? null;
    const pinFamilies = new Set<string>(pinFamily ? [pinFamily.split("-")[0]] : [...glossaryFamilies]);
    const base = (dn?: string) => String(dn ?? "").split("-")[0];
    const sameDocTyped = (h: Hit) =>
      !!h.metadata.unit_id && !!h.metadata.block && pinFamilies.has(base(h.metadata.doc_number));
    {
      // the pin guarantees the BEST query-overlap typed unit a slot — not
      // merely "some" typed unit. Hard doc scope pins unconditionally
      // (existing behavior); the glossary-family union (no hard scope)
      // pins only on real query overlap — the picker always returns
      // SOMETHING, and a near-zero-overlap table riding the window on
      // every vocabulary-linked query would be pollution.
      let pool = hits.filter(sameDocTyped);
      const fromClause = new Set<string>();
      if (OBJECT_SEEKING.test(query.toLowerCase())) {
        // clause completion: the answering clause ranks while its table
        // does not (measured 2026-12-05 — R 60-1 §5.1.2's prose was in
        // the window with a blank table cross-reference; its limits
        // table was in the index and in no lane's candidates)
        const prose = hits
          .filter((h) => isProse(h) && pinFamilies.has(base(h.metadata.doc_number)))
          .slice(0, THRESHOLDS.typedSiblingProse);
        const siblings = (await siblingUnits(env, prose)).filter(
          (x) => !pool.some((h) => h.id === x.id) && !c.finalHits.some((h) => h.id === x.id),
        );
        if (siblings.length) {
          pool = [...pool, ...siblings];
          for (const x of siblings) fromClause.add(x.id);
          console.log(
            "typed pin: clause completion —",
            siblings.map((x) => `${x.metadata.docidentifier} §${x.metadata.clause_anchor} (${x.metadata.block})`).join(", "),
          );
        }
      }
      const typed = pickTypedChunk(query, pool, hits);
      const hardScope = !!pinFamily;
      const overlap = (() => {
        if (!typed || hardScope) return Infinity;
        const terms = query.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((t) => t.length > 2);
        const hay = `${typed.metadata.clause_title ?? ""} ${typed.text}`.toLowerCase();
        return terms.filter((t) => hay.includes(t)).length;
      })();
      // tables are exempt from the overlap gate: a table in the window
      // renders as a block and summarizes harmlessly — the pollution
      // concern applies to other typed units, not to the one artifact
      // the answer contract most needs to reach the user
      const tableExempt = typed?.metadata.block === "table";
      if (typed && (overlap >= 3 || tableExempt) && !c.finalHits.some((h) => h.id === typed.id)) {
        c.finalHits = [...c.finalHits.slice(0, LIMITS.rerankKeep - 1), typed];
        console.log("typed pin:", typed.metadata.docidentifier, "§", typed.metadata.clause_anchor, `(${typed.metadata.block})${fromClause.has(typed.id) ? " [clause sibling]" : ""}${hardScope ? "" : " [glossary families]"}`);

        const anchor = typed.metadata.clause_anchor;
        const docId = typed.metadata.doc_id;
        const parentPresent = c.finalHits.some(
          (h) => h.metadata.doc_id === docId && h.metadata.clause_anchor === anchor && !h.metadata.unit_id,
        );
        if (anchor && docId && !parentPresent && env.DB) {
          try {
            // Read the parent prose clause from D1 directly: Vectorize rejects
            // $and arrays (40026) and does not index doc_id / clause_anchor.
            const res = await env.DB.prepare(
              `SELECT ${UNIT_COLS} FROM chunks WHERE doc_id = ?1 AND clause_anchor = ?2 AND (unit_id IS NULL OR unit_id = '') LIMIT 2`,
            )
              .bind(docId, anchor)
              .all();
            const row = (res.results ?? [])[0] as any;
            if (row && !c.finalHits.some((h) => h.id === String(row.id))) {
              const parent: Hit = {
                id: String(row.id),
                score: typed.score * THRESHOLDS.smallToBigDiscount,
                metadata: { ...row, unit_id: undefined, block: row.block || undefined },
                text: String(row.text ?? ""),
              };
              c.finalHits = [...c.finalHits, parent];
              console.log("small-to-big: parent §", anchor, "of", typed.metadata.docidentifier, "added");
            }
          } catch {
            // additive lane; primary results stand
          }
        }
      }
    }
  },
};
