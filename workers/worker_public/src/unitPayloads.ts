// Typed-unit payloads are per DOCUMENT: a unit id is unique only within
// its publication — `u:table-1` exists in eleven of them. The legacy
// unit_payloads table is keyed by unit_id alone, so every MKO load
// overwrote the earlier documents' payloads and a reference resolved to
// whichever document loaded last (observed 2026-12-05: an answer citing
// OIML R 60-1 §5.1.2 Table 1 rendered OIML R 91-2's influence-factors
// table under it). unit_payloads_doc is keyed by (unit_id, doc_id); a
// legacy row stands only for the document that cited the unit.
import type { StoreQuery } from "./ports/store.ts";

export interface UnitRow {
  unit_id: string;
  doc_id: string | null;
  type: string;
  docidentifier: string | null;
  edition: string | null;
  payload: string;
}

/** A unit as its citing passage names it: the id and the document. */
export interface UnitKey {
  unit_id: string;
  doc_id?: string | null;
  docidentifier?: string | null;
}

const COLS = "unit_id, doc_id, type, docidentifier, edition, payload";

/** May a legacy row stand for this key? A key that names no document
 *  keeps the legacy reading (the by-id tool contract); one that names a
 *  document accepts only that document's row — another publication's
 *  payload is never rendered in its place. */
function belongs(row: UnitRow, key: UnitKey): boolean {
  if (!key.doc_id && !key.docidentifier) return true;
  if (key.doc_id) return row.doc_id === key.doc_id;
  return row.docidentifier === key.docidentifier;
}

async function byIds(db: StoreQuery, table: string, ids: string[]): Promise<UnitRow[] | null> {
  const ph = ids.map((_, i) => `?${i + 1}`).join(",");
  try {
    const res = await db.prepare(`SELECT ${COLS} FROM ${table} WHERE unit_id IN (${ph})`).bind(...ids).all<UnitRow>();
    return res.results ?? [];
  } catch {
    return null; // a deployment without that table
  }
}

/** The payload rows for the given unit keys, aligned with them: null
 *  where no row belongs to the citing document. The document-scoped
 *  table answers first; the legacy table fills a key only with its own
 *  document's row. */
export async function unitPayloadRows(db: StoreQuery, keys: readonly UnitKey[]): Promise<(UnitRow | null)[]> {
  const out: (UnitRow | null)[] = new Array(keys.length).fill(null);
  if (!keys.length) return out;
  const ids = [...new Set(keys.map((k) => k.unit_id))];
  const scoped = keys.some((k) => k.doc_id) ? await byIds(db, "unit_payloads_doc", ids) : null;
  const byDoc = new Map<string, UnitRow>();
  for (const r of scoped ?? []) byDoc.set(`${r.unit_id}|${r.doc_id}`, r);
  const legacy = new Map<string, UnitRow>();
  for (const r of (await byIds(db, "unit_payloads", ids)) ?? []) if (!legacy.has(r.unit_id)) legacy.set(r.unit_id, r);
  keys.forEach((key, i) => {
    let row: UnitRow | null = key.doc_id ? (byDoc.get(`${key.unit_id}|${key.doc_id}`) ?? null) : null;
    const l = legacy.get(key.unit_id);
    if (!row && l && belongs(l, key)) row = l;
    out[i] = row;
  });
  return out;
}

/** Every document's row for one unit id — the by-id tool's read. A unit
 *  id is unique only within its publication, so a bare id is answered
 *  with ALL of its publications' rows, each labelled with its document;
 *  the legacy table stands only where the deployment has no
 *  document-scoped one. */
export async function unitRowsById(db: StoreQuery, unitId: string): Promise<UnitRow[]> {
  const scoped = await byIds(db, "unit_payloads_doc", [unitId]);
  if (scoped?.length) return scoped;
  return (await byIds(db, "unit_payloads", [unitId])) ?? [];
}

/** Every unit of one type under a publication (by docidentifier
 *  pattern), from the document-scoped table — or the legacy one where
 *  that deployment has none. */
export async function publicationUnitRows(
  db: StoreQuery,
  type: string,
  docidentifierLike: string,
  limit: number,
): Promise<UnitRow[]> {
  for (const table of ["unit_payloads_doc", "unit_payloads"]) {
    try {
      const res = await db
        .prepare(`SELECT ${COLS} FROM ${table} WHERE type = ?1 AND docidentifier LIKE ?2 LIMIT ${limit}`)
        .bind(type, docidentifierLike)
        .all<UnitRow>();
      return res.results ?? [];
    } catch {
      // the document-scoped table is absent — the legacy one stands
    }
  }
  return [];
}

/** Store a generated description on a unit — on its document's row when
 *  the document is known, and on the legacy row only when that row IS
 *  the same document's: a bare unit id names the last writer, and a
 *  caption meant for one publication must never land on another's. */
export async function writeUnitDescription(db: StoreQuery, unitId: string, description: string, docId?: string | null): Promise<void> {
  if (docId) {
    try {
      await db
        .prepare("UPDATE unit_payloads_doc SET payload = json_set(payload, '$.description', ?1) WHERE unit_id = ?2 AND doc_id = ?3")
        .bind(description, unitId, docId)
        .run();
    } catch {
      // a deployment without the document-scoped table
    }
  }
  await db
    .prepare("UPDATE unit_payloads SET payload = json_set(payload, '$.description', ?1) WHERE unit_id = ?2 AND (?3 IS NULL OR doc_id = ?3)")
    .bind(description, unitId, docId ?? null)
    .run();
}
