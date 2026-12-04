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
/** The payload rows for the given unit keys, aligned with them: null
 *  where no row belongs to the citing document. The document-scoped
 *  table answers first; the legacy table fills a key only with its own
 *  document's row. */
export declare function unitPayloadRows(db: StoreQuery, keys: readonly UnitKey[]): Promise<(UnitRow | null)[]>;
/** Every unit of one type under a publication (by docidentifier
 *  pattern), from the document-scoped table — or the legacy one where
 *  that deployment has none. */
export declare function publicationUnitRows(db: StoreQuery, type: string, docidentifierLike: string, limit: number): Promise<UnitRow[]>;
/** Store a generated description on a unit — on its document's row when
 *  the document is known, and on the legacy row only when that row IS
 *  the same document's: a bare unit id names the last writer, and a
 *  caption meant for one publication must never land on another's. */
export declare function writeUnitDescription(db: StoreQuery, unitId: string, description: string, docId?: string | null): Promise<void>;
