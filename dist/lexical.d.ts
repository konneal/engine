import type { Hit } from "./pipeline";
/** Build a safe FTS5 MATCH query from user text: alphanumeric tokens,
 *  joined with OR so jargon hits don't require full-phrase match. */
export declare function ftsMatchQuery(query: string): string | null;
export declare function rowsToHits(rows: any[]): Hit[];
/** Lexical ranking WITHIN a document set (the graph lanes' identity
 *  resolution): BM25 over the corpus's own FTS, restricted to the
 *  documents' doc_number values. This is the working substitute for
 *  Vectorize metadata filtering, which is dead on this index (measured
 *  2026-10-05: filters return empty for values proven present). */
export declare function lexicalWithin(env: {
    DB: D1Database;
}, query: string, docNumbers: string[], k?: number): Promise<{
    id: string;
    score: number;
    metadata: Record<string, unknown>;
}[]>;
/** The lexical lane's query: the user's OWN words plus the understanding's
 *  rewrite. BM25 is the exact-term lane — identifiers, part numbers, defined
 *  terms — and a rewrite may paraphrase away the string the user typed:
 *  measured 2026-12-05, a bare operation name rewritten into a sentence
 *  matched generic words, model-plane summaries crowded the window and the
 *  exact chunk fell out of the top 8 on roughly a third of draws. The
 *  original rides FIRST so its terms survive ftsMatchQuery's term cap;
 *  identical strings are not duplicated. */
export declare function lexicalQuery(query: string, rewritten: string): string;
export declare function lexicalPrefilter(env: {
    DB: D1Database;
}, query: string, k?: number): Promise<Hit[]>;
