import type { QueryUnderstanding } from "./understandContract.ts";
type PassageMeta = {
    doc_number?: string;
    docidentifier?: string;
};
/** "OIML R 60-1:2021" → "r 60-1": the publisher prefix and the edition
 *  drop, the series letter and the number (with any part) stay. */
export declare function identKey(docidentifier: string | null | undefined): string | null;
/** A passage is the named publication's own when its identifier names
 *  the same series and number — every part of a base-named publication
 *  ("R 60" covers R 60-1, R 60-A, the 1991 edition), only the named part
 *  when a part is named. The identifier decides whenever the passage has
 *  one: index metadata keys the number inconsistently (the base "60" on
 *  family grain, a part as "60-1" on some planes) and carries no series,
 *  so the number alone cannot tell R 60 from a B 60 or R 60-2 from the
 *  named R 60-1. A passage with no identifier falls back to the engine's
 *  own scope matcher, at the named part's grain. */
export declare function isNamedDocumentPassage(meta: PassageMeta, docNumber: string, docidentifier: string | null | undefined): boolean;
/** How many of the prompt's passages are the named publication's own. */
export declare function inScopePassages(used: ReadonlyArray<{
    metadata?: PassageMeta;
}>, docNumber: string, docidentifier: string | null | undefined): number;
export declare function docOverviewRefusal(args: {
    answer: string;
    refusal: string;
    understanding: QueryUnderstanding | null | undefined;
    used: ReadonlyArray<{
        metadata?: PassageMeta;
    }>;
}): boolean;
/** The regeneration's ground instruction: say what the publication is
 *  from its own passages, cite them, and still admit when none of them
 *  describes the publication. */
export declare function docOverviewInstruction(docidentifier: string): string;
export {};
