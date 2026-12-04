export declare function isOperationIntent(query: string): boolean;
/** camelCase/snake anchors meet the question's words: "updates an
 *  entity record" must reach putEntityRecord even when its description
 *  words the action differently ("replaces the stored…"). */
export declare function anchorWords(anchor: string): string[];
/** The platform-source corpora a deployment serves — the ones its
 *  datasets name (the API plane, the guides). The operations lane and
 *  the conversational yield both key on this: the SAME engine serves the
 *  public origin, whose datasets name no platform corpus. */
export declare function platformCorporaOf(datasets: readonly {
    corpora?: readonly string[];
}[]): string[];
/** A platform-knowledge question the understanding step filed as
 *  "conversational". On the operations origin the assistant's own
 *  identity is "you answer questions about the platform's API
 *  operations", so a question about the PLATFORM reads to the
 *  classifier as a question about the SERVICE — measured 2026-12-04:
 *  "Which platform operation updates an entity record?" came back
 *  intent=conversational in 5 of 12 draws and the turn answered from
 *  the identity prompt, no retrieval. The subject decides: the
 *  deterministic operations lane matched an operation by name, or the
 *  retrieval pool holds a passage from a platform-source corpus — the
 *  indexed material answers it, so it is a knowledge question. Only the
 *  operations lane's own NAME match counts (a verb-only match is the
 *  lane's documented noise), and a service that indexes no platform
 *  source never re-routes. Pure service questions ("who are you?",
 *  "what can you do?") match no operation by name and hold no platform
 *  passage — they stay conversational. */
export declare function platformKnowledgeQuestion(query: string, ops: Pick<OperationsLane, "matched">, pool?: readonly {
    metadata?: {
        corpus?: string;
    };
}[], datasets?: readonly {
    corpora?: readonly string[];
    session?: boolean;
}[]): {
    knowledge: boolean;
    corpora: string[];
};
export declare function matchOperations(query: string, rows: {
    anchor: string;
    text: string;
    docidentifier?: string;
}[]): {
    anchor: string;
    text: string;
    docidentifier?: string;
}[];
export declare function catalogNote(anchors: string[]): string;
/** The lane's whole result: the authoritative note (matched lines +
 *  name index) AND the matched rows themselves — the ask path rides the
 *  matched operations as CITABLE PASSAGES, because the refusal logic
 *  keys on passages and a side-note cannot outrank the passages'
 *  silence (observed live 2026-09-29: the note was present and the
 *  model still refused "the only API operation in the current context
 *  is the blob download"). */
export interface OperationsLane {
    note?: string;
    matched: {
        anchor: string;
        text: string;
        docidentifier?: string;
    }[];
}
export declare function operationsLane(db: any, query: string): Promise<OperationsLane>;
