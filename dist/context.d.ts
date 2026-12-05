/** One act the declared entity's lifecycle machine offers at its current
 *  state, FOR THE DECLARING USER'S ROLE (the platform filters before
 *  publishing; the wire is advisory — the platform re-validates every
 *  proposed act authoritatively on the way back). */
export interface MachineAct {
    /** the machine's own action id (the model's vocabulary) */
    action: string;
    /** the state the act lands the entity on */
    to: string;
    /** the declared guard (the caller-supplied computed input the
     *  transition requires), when the transition declares one */
    guard?: string;
}
/** The affordance channel (TODO.ai-platform/08): the entity declaration's
 *  machine facet — the lifecycle machine's current state (the fact,
 *  published even when the role fires nothing) + the acts offered to the
 *  declaring user's role (EMPTY means "the user can read but not act").
 *  Only ever present on the entity kind. */
export interface MachineContext {
    state: string;
    acts: MachineAct[];
}
export interface DeclaredContext {
    kind: "page" | "entity" | "document" | "account";
    /** display label ("this certificate R60/2021-A-EX1-26.01") — echoed
     *  into context_applied for the panel's context line */
    label: string;
    /** the publishing page's route (page/entity contexts) */
    route?: string;
    /** the corpus reference to scope retrieval to (entity/document
     *  contexts): the URN the SMART models carry as clause provenance
     *  (urn:oiml:pub:r:60-1:2021) or the plain docidentifier */
    doc?: string;
    edition?: string;
    /** the affordance channel's machine facet (entity kind only) */
    machine?: MachineContext;
}
/** The account context's live-read echo (TODO.ai-platform/03): WHEN the
 *  live data was read, WHICH stores answered, and how many records the
 *  answer could ground in. Present only on a successful read — a failed
 *  or refused read reports through `note` instead, never silently. */
export interface LiveEcho {
    read_at: string;
    stores: string[];
    records: number;
}
export interface AppliedContext {
    kind: "page" | "entity" | "document" | "account" | "none";
    label?: string;
    /** the publication the DECLARED context actually scoped retrieval to
     *  ("OIML R 60:2021"); null when the declaration did not scope this
     *  answer (see `note` for the honest why) */
    scoped_to?: string | null;
    /** why a doc-carrying declaration did not scope the answer:
     *  the corpus does not carry it, or the question named its own
     *  publication (the user's explicit words always win over the chip);
     *  for the account kind: why the live data was NOT read (the honest
     *  degradation — sign in, the window lapsed, the cone refused) */
    note?: "document-not-in-corpus" | "question-document-wins" | "sign-in-required" | "live-window-expired" | "live-unavailable";
    /** the account kind's live-read echo (TODO.ai-platform/03) */
    live?: LiveEcho;
    /** the model plane's bound node (TODO.ai-platform/05): the model-aware
     *  chip grounded this answer in the model node itself — its constraint,
     *  its provenance, its tests */
    model?: {
        node_id: string;
        kind: string;
        standard: string;
        clause?: string;
    };
    /** the affordance channel's echo (TODO.ai-platform/08): the declared
     *  machine's state + how many acts it offered the declaring user's role
     *  — the panel's honest context line reads THIS, never its own copy */
    machine?: {
        state: string;
        offered: number;
    };
}
export declare const NO_CONTEXT: AppliedContext;
export declare function parseMachine(v: any): MachineContext | undefined;
/** The proposal bound (TODO.ai-platform/08): a draft act the offered set
 *  does not carry is never proposed. An absent facet is not a bound (the
 *  page publishes none); a present facet with an empty acts array bounds
 *  to NOTHING — the user can read but not act. */
export declare function machineOffers(machine: MachineContext | undefined, action: string): boolean;
/** Parse + bound the ask body's optional `context` field. Anything
 *  malformed degrades to null (no context), never to a 400 — a context
 *  the service can't parse is a context it must not apply. */
export declare function parseContext(body: any): DeclaredContext | null;
import { type DocScope } from "./codecs.ts";
export type { DocScope };
/** Parse the two reference forms the estate speaks: the URN the SMART
 *  models carry as clause provenance (urn:oiml:pub:r:60-1:2021) and the
 *  plain docidentifier (OIML R 60-1:2021 / R 60). Part designations
 *  parse but do not narrow the scope (the family IS the scope). */
export declare function parseDocRef(doc: string, edition?: string): DocScope | null;
/** Read the FIRST publication the question's own text names, in the
 *  letter+number forms the corpus speaks ("R 76", "r76-1", "OIML B 18",
 *  "R 60:2021"). "A document named in the question wins over the declared
 *  chip" is only honest when it is the user's own words that win — the
 *  understand stage's doc_number is an LLM extraction that also fires on
 *  domain priors ("maximum permissible errors" → R 76, no document named
 *  — the merged tree's ctx-document-r111 flake) and can miss a naming the
 *  text plainly carries; both directions are decided from the TEXT here.
 *  A glued single digit is a class/designation ("E2 weights"), never a
 *  naming; part designations parse but do not narrow the family. */
export declare function namedDocumentIn(query: string): DocScope | null;
/** Resolve the declared document against the publications registry: the
 *  family must exist in the corpus, else the scope honestly does not
 *  apply (the answer runs on the general corpus and context_applied's
 *  scoped_to stays null). A registry READ failure proceeds with the
 *  parsed scope — a scoped refusal is more honest than silently
 *  widening to the whole corpus. */
/** The seal's grain fix (the 2026-10-09 gate): the corpus stores PART
 *  publications at family grain — R 60-1:2021's chunks carry
 *  doc_number "60" with the part identity only in the docidentifier —
 *  so a scope naming a part ("60-1") admits a family-grain chunk only
 *  when the chunk's OWN identifier stem names the same part (the
 *  stem's last token is the number, edition and language markers
 *  stripped). Exact grain agreement always matches; R 60-2 never
 *  passes an R 60-1 chip. */
export declare function matchesDocScope(meta: {
    doc_number?: string;
    docidentifier?: string;
}, scopeDocNumber: string): boolean;
/** The platform-side form of a doc scope. Vectorize filters return
 *  results only for the fields the index has indexed for filtering — on
 *  this index doc_number, edition, language and doctype; a filter on
 *  doc_id, clause_anchor or docidentifier returns nothing, and `$and` /
 *  `$or` arrays are rejected (measured 2026-12-03 on the production
 *  index). The scope's number is asked for as written and, for a part,
 *  as its family's base too: the index stores "60" on family grain and
 *  "60-1" on some planes. */
export declare function docScopeFilter(scopeDocNumber: string): {
    doc_number: {
        $in: string[];
    };
};
/** The scopes that bind the lexical lane at its SOURCE. The lane ranks
 *  the whole corpus and enters the pool twice — the union before the
 *  rerank and the RRF after it — so no pool-level cut can hold it: every
 *  hard scope filters the list here, once, for both entries. The
 *  document scope is the dense lane's own (the same grain rule): the
 *  cross-encoder re-scores whatever it is handed, so an unscoped union
 *  put 23–40 off-document candidates beside the scoped ones and let
 *  another publication's overview into a part-scoped window (measured
 *  2026-12-05). Off-document breadth stays the dense lane's widening. */
export interface LexicalScopes {
    /** the understood document — absent or null means unscoped */
    doc?: string | null;
    /** a declared context's seal: the family, optionally the edition */
    seal?: {
        doc_number: string;
        edition?: string;
    } | null;
    /** the license entitlement set — absent or null means inert */
    standardKeys?: ReadonlySet<string> | null;
}
export declare function bindLexicalLane<T extends {
    metadata: LexicalMeta;
}>(hits: T[], scopes: LexicalScopes): T[];
interface LexicalMeta {
    doc_number?: string;
    docidentifier?: string;
    edition?: string;
    standard_key?: string;
}
export declare function resolveDocScope(env: any, ctx: DeclaredContext): Promise<DocScope | null>;
export declare function appliedContext(declared: DeclaredContext | null, scope: DocScope | null, note?: AppliedContext["note"], live?: LiveEcho): AppliedContext;
/** Validate a context_applied object arriving from a client (the
 *  conversations API stores the echo with the message). Bounded and
 *  shape-checked; garbage degrades to null (nothing stored). */
export declare function parseAppliedContext(v: any): AppliedContext | null;
/** The prompt note the declared context contributes (rides the
 *  retrieval-note slot buildMessages already carries). The entity note
 *  is explicit about the wave-02 boundary: the entity's OWN DATA is not
 *  in scope (that is wave 03's live-data exchange) — the grounding is
 *  the governing publication's clauses. */
export declare function contextNote(declared: DeclaredContext | null, scope: DocScope | null): string | undefined;
/** A minimal knowledge-intent understanding for when the understand
 *  call failed but a declared document still scopes retrieval: the
 *  whole doc-scoped machinery (the family boost, the typed pin, the
 *  grade skip) keys off understanding.doc_number. */
export declare function syntheticUnderstanding(scope: DocScope): {
    intent: "knowledge";
    docidentifier: string;
    doc_number: string;
    edition: string | null;
    language: null;
    process_intent: boolean;
    doc_overview: boolean;
    term: null;
    defined_terms: never[];
    standalone_query: string;
    complexity: "simple";
    query_variants: never[];
    sub_queries: never[];
    hypothetical_answer: string;
    follow_ups: never[];
};
