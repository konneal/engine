// Answer contract v2 — symbolic unit references (SymGen-style,
// arXiv:2311.09188): the model may write [[u:<id>]] tokens pointing at
// typed MKO units among the passages. Every reference is VALIDATED
// against the units actually present in usedHits; invalid refs are
// dropped from the rendered text (logged, never shown). The payload
// data itself never passes through the LLM — blocks are resolved from
// the producer-validated D1 unit_payloads table.

import type { StoreQuery } from "./ports/store.ts";
import { unitPayloadRows, type UnitKey, type UnitRow } from "./unitPayloads.ts";
export interface ResolvedBlock {
  unit_id: string;
  type: string;
  docidentifier: string;
  edition?: string;
  payload: Record<string, unknown>;
}

// The passage headers show `unit u:<id> (table)`, so the model copies
// the WHOLE prefixed id into the token — `[[u:u:<id>]]` — and the inner
// colon makes the strict grammar unparseable: neither resolved nor
// sanitized, the raw token leaked to the client (observed live on the
// R 134-2 figure question, 0.2.162). The grammar tolerates the doubled
// prefix; normalizeRef folds it back to the single form every other
// layer keys on.
const REF = /\[\[(u:(?:u:)?[A-Za-z0-9_-]+)\]\]/g;

function normalizeRef(id: string): string {
  return id.startsWith("u:u:") ? id.slice(2) : id;
}

/** unit ids the passages actually contain (chunk metadata carries
 *  unit_id on typed MKO chunks). */
export function availableUnitIds(hits: ReadonlyArray<{ metadata: { unit_id?: string | undefined } }>): Set<string> {
  const ids = new Set<string>();
  for (const h of hits) {
    const u = h.metadata?.unit_id;
    if (u) ids.add(u);
  }
  return ids;
}

export function parseRefs(text: string): string[] {
  return [...text.matchAll(REF)].map((m) => normalizeRef(m[1]));
}

/** Drop refs that don't resolve to a used passage unit — a dangling ref
 *  renders as nothing (the token removed), and the violation is logged. */
export function sanitizeRefs(text: string, available: ReadonlySet<string>): { text: string; dropped: string[] } {
  const dropped: string[] = [];
  const out = text.replace(REF, (_full, id: string) => {
    const normalized = normalizeRef(id);
    // normalized already carries the single "u:" prefix — the template
    // must not add another
    if (available.has(normalized)) return `[[${normalized}]]`;
    dropped.push(normalized);
    return "";
  });
  return { text: out, dropped };
}

/** Payload rows → typed blocks, one per document's row (the one shape
 *  every consumer of typed units emits). A row whose payload does not
 *  parse is skipped — never fabricated data. */
export function blocksFromRows(rows: ReadonlyArray<UnitRow | null>): ResolvedBlock[] {
  const blocks: ResolvedBlock[] = [];
  for (const r of rows) {
    if (!r) continue;
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(String(r.payload));
    } catch {
      continue;
    }
    blocks.push({
      unit_id: String(r.unit_id),
      type: String(r.type),
      docidentifier: String(r.docidentifier ?? ""),
      edition: r.edition ? String(r.edition) : undefined,
      payload,
    });
  }
  return blocks;
}

/** Resolve validated refs to producer payloads from D1. A ref is tied to
 *  the document of the passage that carried the unit (`docs`): the same
 *  unit id lives in many publications, and another document's payload is
 *  never rendered in its place. Unknown-to-D1 ids are skipped — a ref
 *  without a payload renders as a plain token, never as fabricated data. */
export async function resolveBlocks(
  db: StoreQuery,
  refs: string[],
  docs?: ReadonlyMap<string, UnitKey>,
): Promise<ResolvedBlock[]> {
  if (!refs.length) return [];
  const uniq = [...new Set(refs)].slice(0, 12);
  const keys = uniq.map((id) => docs?.get(id) ?? { unit_id: id });
  return blocksFromRows(await unitPayloadRows(db, keys));
}

/** One pass: validate + resolve + strip invalid tokens. */
export async function contractV2(
  db: StoreQuery,
  answer: string,
  usedHits: ReadonlyArray<{ metadata: { unit_id?: string | undefined; doc_id?: string | undefined; docidentifier?: string | undefined } }>,
): Promise<{ text: string; blocks: ResolvedBlock[]; dropped: string[] }> {
  const available = availableUnitIds(usedHits);
  const { text, dropped } = sanitizeRefs(answer, available);
  if (dropped.length) console.log("refs: dropped", dropped.length, "invalid (not in passages)");
  const refs = parseRefs(text);
  // each ref resolves within the document of the passage that carried it
  const docs = new Map<string, UnitKey>();
  for (const h of usedHits) {
    const u = h.metadata?.unit_id;
    if (u && !docs.has(u)) docs.set(u, { unit_id: u, doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier });
  }
  const blocks = await resolveBlocks(db, refs, docs);
  return { text, blocks, dropped };
}

/** Detect table-retyping: a markdown table in the answer while a typed
 *  table unit was available to reference. Enforcement signal for the
 *  corrective regen (same pattern as quote-anchor violations). */
export function tableRetyped(text: string, availableTable: boolean): boolean {
  if (!availableTable) return false;
  return /(^|\n)\s*\|[^\n]+\|\s*(\n\s*\|[-: |]+\|\s*)?(\n|$)/.test(text) && (text.match(/\|/g) ?? []).length >= 6;
}
