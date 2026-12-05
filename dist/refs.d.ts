import type { StoreQuery } from "./ports/store.ts";
import { type UnitKey, type UnitRow } from "./unitPayloads.ts";
export interface ResolvedBlock {
    unit_id: string;
    type: string;
    docidentifier: string;
    edition?: string;
    payload: Record<string, unknown>;
}
/** unit ids the passages actually contain (chunk metadata carries
 *  unit_id on typed MKO chunks). */
export declare function availableUnitIds(hits: ReadonlyArray<{
    metadata: {
        unit_id?: string | undefined;
    };
}>): Set<string>;
export declare function parseRefs(text: string): string[];
/** Drop refs that don't resolve to a used passage unit — a dangling ref
 *  renders as nothing (the token removed), and the violation is logged. */
export declare function sanitizeRefs(text: string, available: ReadonlySet<string>): {
    text: string;
    dropped: string[];
};
/** Payload rows → typed blocks, one per document's row (the one shape
 *  every consumer of typed units emits). A row whose payload does not
 *  parse is skipped — never fabricated data. */
export declare function blocksFromRows(rows: ReadonlyArray<UnitRow | null>): ResolvedBlock[];
/** Resolve validated refs to producer payloads from D1. A ref is tied to
 *  the document of the passage that carried the unit (`docs`): the same
 *  unit id lives in many publications, and another document's payload is
 *  never rendered in its place. Unknown-to-D1 ids are skipped — a ref
 *  without a payload renders as a plain token, never as fabricated data. */
export declare function resolveBlocks(db: StoreQuery, refs: string[], docs?: ReadonlyMap<string, UnitKey>): Promise<ResolvedBlock[]>;
/** One pass: validate + resolve + strip invalid tokens. */
export declare function contractV2(db: StoreQuery, answer: string, usedHits: ReadonlyArray<{
    metadata: {
        unit_id?: string | undefined;
        doc_id?: string | undefined;
        docidentifier?: string | undefined;
    };
}>): Promise<{
    text: string;
    blocks: ResolvedBlock[];
    dropped: string[];
}>;
/** Detect table-retyping: a markdown table in the answer while a typed
 *  table unit was available to reference. Enforcement signal for the
 *  corrective regen (same pattern as quote-anchor violations). */
export declare function tableRetyped(text: string, availableTable: boolean): boolean;
