/** The Workers AI binding — run() only. Domain code goes through
 *  portModelRunner(env); a precisely-typed AI closes the door on passing
 *  the raw binding where a ModelRunner is expected (the v2.107 outage). */
export interface AiBinding {
    run(model: string, body: unknown): Promise<unknown>;
}
export interface Env {
    AI: AiBinding;
    VECTORIZE: any;
    EXP_PRIMMEL: any;
    EXP_COMPOSED: any;
    EXP_PLAIN: any;
    EXP_ADC: any;
    EXP_MKO: any;
    EXP_PFLAT: any;
    GLOSSARY: any;
    EXP_DB: D1Database;
    CACHE: KVNamespace;
    DB: D1Database;
    ASSETS: Fetcher;
    INDEX_VERSION: string;
    UNIT_ASSETS: R2Bucket;
    CHAT_UPLOADS: R2Bucket;
    USER_DOCS: R2Bucket;
    USER_DOCS_INDEX: any;
    ANON_DAY_ASK: string;
    ANON_DAY_SEARCH: string;
    KEY_DAY_ASK_DEFAULT: string;
    ANON_DAY_HARD_CAP: string;
    ADMIN_TOKEN?: string;
    MEMBER_DAY_ASK?: string;
    ENRICH_MODEL?: string;
    VISION_FALLBACK_KEY?: string;
    VISION_FALLBACK_MODEL?: string;
    VISION_FALLBACK_URL?: string;
    VISION_FALLBACK_API?: string;
    OIDC_ISSUER?: string;
    OIDC_CLIENT_ID?: string;
    OIDC_CLIENT_SECRET?: string;
    OIDC_REDIRECT_URI?: string;
    /** TODO.ai-platform/14 — the Ommisa tier: the OP device-grant client
     *  ids (comma/space separated) whose opaque access tokens this
     *  deployment admits as member-read credentials via introspection.
     *  Empty/absent = the tier is off. */
    OIDC_DEVICE_CLIENT_IDS?: string;
    /** the services whose OP-minted personal access tokens (the PAT form
     *  of introspection — no client_id on the wire) this deployment admits
     *  as member-read credentials. Empty/absent = PATs stay anonymous. */
    OIDC_PAT_SERVICES?: string;
    SESSION_SECRET?: string;
    /** TODO.ai-platform/03 — the "my account" live-data delegation: the
     *  platform instance's API base + its client id at the OP (the
     *  delegation's scope target). Absent = the account chip honestly
     *  reports the live read unwired on this deployment. */
    SMART_PLATFORM_API?: string;
    SMART_PLATFORM_CLIENT_ID?: string;
    INTERNAL_SERVICE?: {
        fetch(input: RequestInfo, init?: RequestInit): Promise<Response>;
    };
}
import type { ModelRunner } from "./ports/model.ts";
import type { VectorIndex } from "./ports/vector.ts";
import type { Kv } from "./ports/kv.ts";
import type { Blobs } from "./ports/blobs.ts";
import type { Runtime } from "./ports/runtime.ts";
import type { StoreQuery } from "./ports/store.ts";
export declare function portModelRunner(env: Env): ModelRunner;
export declare function portIndex(env: Env, which?: "public" | "primmel" | "composed" | "plain" | "adoc" | "mko" | "pflat" | "glossary"): VectorIndex;
export declare function portKv(env: Env): Kv;
export declare function portBlobs(env: Env): Blobs;
export declare function portStore(env: Env): StoreQuery;
/** Does the deployment bind this lane index? Presence wiring stays in
 *  the ports layer so domain stages never touch raw bindings. */
export declare function hasLane(env: Env, which: "glossary"): boolean;
export declare function portRuntime(ctx: ExecutionContext | undefined): Runtime;
