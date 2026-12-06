export declare function toolNarration(t: string): boolean;
export declare const TOOL_NARRATION_NOTICE = "Correction notice: your draft narrated an internal tool call ('the \u2026 tool returned \u2026') instead of answering. Rewrite: answer the question directly from the retrieved passages, cite the clauses, and never mention tools, queries, wire formats, or JSON.";
export declare function intentPreamble(t: string): boolean;
export declare const INTENT_PREAMBLE_NOTICE = "Correction notice: your draft announced a plan ('I'll look up \u2026') instead of answering. Do not narrate intent \u2014 answer the question NOW from the retrieved passages: give the values, clause references and citations the question asks for.";
export declare function redirectOffer(t: string): boolean;
export declare const REDIRECT_OFFER_NOTICE = "Correction notice: your draft only offered to answer other questions ('I can answer questions about \u2026 instead') and did not answer this one. If the retrieved passages answer the question, answer it now from them and cite the clause for every claim. If they do not, reply with exactly the refusal sentence you were given, and offer no menu of other topics.";
/** The first guard a draft violates, as that guard's correction notice —
 *  null for a clean draft. One order for both lanes. */
export declare function guardViolation(t: string): string | null;
