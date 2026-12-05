// Contract completion (MECE: ask.ts orchestrates, this module owns the
// two post-generation completions). Both heal the same gap — the answer
// references normative objects that contractV2 did not (or could not)
// resolve into blocks — using the producer's own payloads:
//
//   table completion: the answer presents a numeric value from a table
//     in the answer's document family → resolve and attach that table
//   figure completion (#172): the model names figure units in PROSE as
//     often as in [[u:…]] tokens, and token refs whose unit wasn't in
//     the used passages drop — either way the answer shows no figure
//     while the payload and asset exist; every u:fig mention in the
//     final text (tokenized or not) resolves from D1
//
// Additive throughout: any failure returns what it has.
import type { StoreQuery } from "./ports/store.ts";
import { resolveBlocks, type ResolvedBlock } from "./refs.ts";
import { publicationUnitRows, type UnitKey } from "./unitPayloads.ts";
import type { Hit } from "./pipeline.ts";

export async function completeTables(
  db: StoreQuery,
  answer: string,
  used: Hit[],
): Promise<ResolvedBlock[]> {
  const blocks: ResolvedBlock[] = [];
  try {
    const answerNums = new Set((answer.match(/\d[\d ,.]{1,8}\d/g) ?? []).map((x) => x.replace(/[ ,.]/g, "")));
    if (!answerNums.size) return blocks;
    // match by docidentifier (the chunks and unit_payloads use different
    // doc_id schemes — 'dirty:r60-1-2006-eng' vs 'mko:oiml-r-60-1' — but
    // both carry the publication name)
    const fams = [...new Set(used.map((h) => h.metadata.docidentifier).filter(Boolean))].slice(0, 3);
    for (const fam of fams) {
      const base = String(fam).replace(/\s*\([A-Z]\)\s*$/, "").split(":")[0].trim();
      const rows = await publicationUnitRows(db, "table", `%${base}%`, 8);
      for (const r of rows) {
        const tableNums = new Set((String(r.payload).match(/\d[\d ,.]{1,8}\d/g) ?? []).map((x) => x.replace(/[ ,.]/g, "")));
        let hits = 0;
        for (const n of answerNums) if (tableNums.has(n)) hits++;
        if (hits >= 1) {
          // the table resolves within its own document — the unit id alone is shared across publications
          const resolved = await resolveBlocks(db, [r.unit_id], new Map([[r.unit_id, { unit_id: r.unit_id, doc_id: r.doc_id, docidentifier: r.docidentifier }]]));
          blocks.push(...resolved);
          console.log("contract D1 completion: table", r.unit_id, "in", base, "—", hits, "matching values");
          break;
        }
      }
      if (blocks.length) break;
    }
  } catch {
    // additive; primary results stand
  }
  return blocks;
}

export async function completeFigures(
  db: StoreQuery,
  answer: string,
  alreadyAttached: ResolvedBlock[],
  used: Hit[] = [],
  query?: string,
  namedDoc: string | null = null,
): Promise<ResolvedBlock[]> {
  // the model names figures BOTH ways: unit ids (u:fig-3) and bare
  // producer anchors (fig-2a of D 36) — collect both forms; bare
  // anchors get the unit prefix and D1 resolution drops every candidate
  // that is not a real unit (a bare mention can never fabricate a block)
  const unitForm = (answer.match(/u:fig[\w.-]*/g) ?? []).map((x) => x.replace(/[.,;:)]+$/, ""));
  const bareForm = (answer.match(/\bfig-[\w.-]+\b/g) ?? []).map((x) => x.replace(/[.,;:)]+$/, ""));
  let mentioned = [...new Set([...unitForm, ...bareForm.map((x) => (x.startsWith("u:") ? x : "u:" + x))])].slice(0, 6);
  // the part the question names ("Figure 2 in OIML R 60-2"): every part of
  // a family carries the family's number, so without this the completion
  // attached the sibling part's figures — R 60-1's under a question about
  // R 60-2 (measured 2026-12-05). The part comes from the understanding's
  // normalized reference (the text scan keeps only the family); a
  // family-level or absent reference changes nothing.
  const namedLabel = namedDoc ? namedDoc.split(":")[0].trim().toUpperCase() : "";
  const namedPart = namedLabel && /-\d|-[A-Z]\b/.test(namedLabel) ? namedLabel : "";
  const ofNamedPart = (h: Hit) => !namedPart || String(h.metadata.docidentifier ?? "").toUpperCase().startsWith(namedPart);
  const docOf = new Map<string, UnitKey>();
  // natural prose names figures without any identifier at all — "Figure 3
  // of R 60-2 shows…" (the #172 residual): resolve those by number within
  // the publications the answer used, never across the corpus at large
  const proseNums = new Set(
    (answer.match(/\bFig(?:ure|\.)s?\s*([0-9]{1,2}[a-z]?)/g) ?? [])
      .map((x) => x.replace(/\bFig(?:ure|\.)s?\s*/i, "").toLowerCase()),
  );
  // the figure-SEEKING question (the MKO typed units carry UUID ids —
  // no fig-N the model could name, and "sketch"/"drawing" prose the
  // prose-number scan cannot see): when the question asks about a
  // figure and a figure unit grounded the answer, the contract
  // completes with THAT unit — the tables' mechanical philosophy, not
  // a hope that the model names an unnameable id
  if (query && /\bfig(ure|s)?\b/i.test(query)) {
    for (const h of used.slice(0, 12)) {
      if (h.metadata.unit_id && h.metadata.block === "figure" && ofNamedPart(h)) {
        mentioned.push(h.metadata.unit_id);
        if (!docOf.has(h.metadata.unit_id)) docOf.set(h.metadata.unit_id, { unit_id: h.metadata.unit_id, doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier });
      }
    }
    mentioned = [...new Set(mentioned)].slice(0, 6);
  }
  if (proseNums.size) {
    const fams = [...new Set([namedPart, ...used.map((h) => h.metadata.docidentifier).filter(Boolean)].filter(Boolean))].slice(0, 3);
    for (const fam of fams) {
      const base = String(fam).replace(/\s*\([A-Z]\)\s*$/, "").split(":")[0].trim();
      const rows = await publicationUnitRows(db, "figure", `%${base}%`, 24);
      for (const r of rows) {
        const m = r.unit_id.match(/fig-?([0-9]{1,2}[a-z]?)/i);
        if (m && proseNums.has(m[1].toLowerCase())) {
          mentioned.push(r.unit_id);
          if (!docOf.has(r.unit_id)) docOf.set(r.unit_id, { unit_id: r.unit_id, doc_id: r.doc_id, docidentifier: r.docidentifier });
        }
      }
    }
    mentioned = [...new Set(mentioned)].slice(0, 6);
  }
  const have = new Set(alreadyAttached.map((b) => b.unit_id));
  const missing = mentioned.filter((id) => !have.has(id));
  if (!missing.length) return [];
  const figs = await resolveBlocks(db, missing, docOf);
  if (figs.length) console.log("figure completion:", figs.map((b) => b.unit_id).join(", "), "attached from D1");
  return figs;
}
