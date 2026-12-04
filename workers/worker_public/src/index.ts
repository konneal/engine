import { MODELS, datasetsFor, SUGGESTIONS, STARTERS, roleModel } from "./config";
export { setProfile } from "./profile.ts";
import { retrieve } from "./pipeline";
import type { Hit } from "./pipeline";
import { handleCallback, handleLogin, handleLogout, handleMe, sessionFrom } from "./auth";
import { opCfg, opMemberCanWrite, opTokenMember } from "./livedata";
import { handleAppendMessage, handleConversations } from "./conversations";
import { handleMemories } from "./memories";
import { createImport, deleteUserDocument, getUserDocument, listUserDocuments, USER_DOC_LIMIT, type UserDocumentPorts } from "./userDocuments";
import { handleProjects, handleProjectFiles } from "./projects";
import { handleShareConversation, handleGetShared } from "./share";
import { understandQuery } from "./understand";
import { embed } from "./ai";
import { ftsMatchQuery } from "./lexical";
import { scoreFaithfulness } from "./faithfulness";
import { checkQuoteAnchors } from "./anchors";
import { bindModelNode, modelGroundingBlock } from "./modelplane";
import { refCodec } from "./codecs";
import { entitlementScope, standardKeysFrom } from "./requestScope";
import type { Env } from "./env";
import { portModelRunner } from "./env.ts";
export type { Env };
import { json, err, corsHeaders, withCors, readJson, authenticate, type ApiKey } from "./lib/http";
import { creditBudget, clientIp } from "./quota";

import { handleSearch } from "./search";
import { handleEnrich, handleSectionUnit, handleCaption, handleVisionJudge, handleVectors, handleJudge, handleCreateKey, handleListKeys, handleRevokeKey, handleKeyUsage, handleFamilySummary } from "./admin";
import { handleResearch } from "./research";
import { uploadAttachment, readAttachment, deleteAttachment, type AttachmentDeps } from "./attachments";
import { cfBlobs, cfStore, cfVectorIndex, cfModelRunner } from "./ports/cloudflare/adapters";
import { handleAsk } from "./ask";
import { handleMcp } from "./mcp";

// The HTTP surface is the OpenAPI document (workers/worker_public/openapi.yaml):
// scripts/gen-openapi-routes.mjs generates openapi-surface.gen.ts from it,
// and OPENAPI_HANDLERS below binds every operation to its handler. The
// Record<OpenApiOperationId, …> type makes the binding exhaustive at
// typecheck, and tests/openapi-surface.test.ts pins the bijection. Adding
// an endpoint = the yaml entry + one binding + regenerate. Dual-published
// routes (/api for the browser, /v1 for keyed integrators) bind the SAME
// handler — the tier split is the handler's, derived from the path.
// Non-API routes (pages, unit assets, rendered documents) live in
// INFRA_ROUTES. Mirrored in docs/spec-api.md.

import { matchRoute, routeMatchesPath, type RouteContext, type Route, type RouteHandler } from "./lib/router";
import { OPENAPI_SURFACE } from "./openapi-surface.gen";
import type { OpenApiOperationId } from "./openapi-surface.gen";
import { P } from "./profile.ts";

async function serveIndexPage(c: RouteContext): Promise<Response> {
  // HTML pages are served through the worker with must-revalidate so a
  // deploy can never leave the edge serving HTML that references
  // deleted fingerprinted assets.
  const target = new URL(c.path === "/index.html" ? "/" : c.path, c.url);
  const asset = await c.env.ASSETS.fetch(new Request(target, { method: "GET" }));
  if (asset.status === 200) {
    return new Response(asset.body, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
        ...corsHeaders(c.req),
      },
    });
  }
  return err(404, "not_found", "Page not found");
}

/** The member identity behind one member-data request: the service
 *  session first; else the Ommisa tier's introspected device-grant
 *  bearer (READ by default — mutations also need `opMemberCanWrite`).
 *  The CLI's memories/conversations/projects ride this. */
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
async function opIdentity(c: RouteContext, signIn: string): Promise<{ sub: string; write: boolean } | Response> {
  const session = await sessionFrom(c.req, c.env as any);
  if (session) return { sub: session.sub, write: true };
  const member = await opTokenMember(c.env, opCfg(c.env), c.req);
  if (!member) return err(401, "unauthorized", signIn);
  return { sub: member.sub, write: opMemberCanWrite(member) };
}
function opWriteRefused(c: RouteContext, who: { write: boolean } | Response): Response | null {
  if (!(who instanceof Response) && MUTATING_METHODS.has(c.req.method) && !who.write) {
    return err(403, "forbidden", "This sign-in grants read only — request a write scope at login.");
  }
  return null;
}

async function attachmentsUploadRoute(c: RouteContext): Promise<Response> {
  const session = await sessionFrom(c.req, c.env as any);
  if (!session) return withCors(err(401, "unauthorized", "Sign in to store attachments"), corsHeaders(c.req));
  const deps: AttachmentDeps = { blobs: cfBlobs(c.env.CHAT_UPLOADS), store: c.env.DB };
  const body = await readJson(c.req);
  const out = await uploadAttachment(deps, session.sub, String(body?.data_url ?? ""));
  if (out instanceof Response) return withCors(out, corsHeaders(c.req));
  return withCors(json({ id: out.id }, 201), corsHeaders(c.req));
}

async function attachmentsListRoute(c: RouteContext): Promise<Response> {
  const session = await sessionFrom(c.req, c.env as any);
  if (!session) return withCors(err(401, "unauthorized", "Sign in to list attachments"), corsHeaders(c.req));
  const rows = await c.env.DB.prepare("SELECT id, mime, bytes, created_at FROM attachments WHERE sub = ?1 ORDER BY created_at DESC LIMIT 200")
    .bind(session.sub)
    .all();
  return withCors(json({ attachments: rows.results ?? [] }), corsHeaders(c.req));
}

async function attachmentsGetRoute(c: RouteContext): Promise<Response> {
  const session = await sessionFrom(c.req, c.env as any);
  if (!session) return err(404, "not_found", "No such attachment");
  const deps: AttachmentDeps = { blobs: cfBlobs(c.env.CHAT_UPLOADS), store: c.env.DB };
  const out = await readAttachment(deps, session.sub, c.params.id!);
  return out ?? err(404, "not_found", "No such attachment");
}

async function attachmentsDeleteRoute(c: RouteContext): Promise<Response> {
  const session = await sessionFrom(c.req, c.env as any);
  if (!session) return withCors(err(401, "unauthorized", "Sign in to manage attachments"), corsHeaders(c.req));
  const deps: AttachmentDeps = { blobs: cfBlobs(c.env.CHAT_UPLOADS), store: c.env.DB };
  const gone = await deleteAttachment(deps, session.sub, c.params.id!);
  if (!gone) return withCors(err(404, "not_found", "No such attachment"), corsHeaders(c.req));
  return withCors(json({ ok: true }), corsHeaders(c.req));
}

async function memoriesRoute(c: RouteContext): Promise<Response> {
  const who = await opIdentity(c, "Sign in to use memory files");
  if (who instanceof Response) return withCors(who, corsHeaders(c.req));
  const refused = opWriteRefused(c, who);
  if (refused) return withCors(refused, corsHeaders(c.req));
  return withCors(await handleMemories(c.env, who.sub, c.req, { method: c.req.method, id: c.params.id }), corsHeaders(c.req));
}

function userDocumentPorts(env: Env): UserDocumentPorts {
  return { store: cfStore(env.DB), blobs: cfBlobs(env.USER_DOCS), lane: cfVectorIndex(env.USER_DOCS_INDEX), model: cfModelRunner(env.AI), answerModel: roleModel(env, "member") };
}

async function userDocumentsRoute(c: RouteContext): Promise<Response> {
  const who = await opIdentity(c, "Sign in to manage your documents");
  if (who instanceof Response) return withCors(who, corsHeaders(c.req));
  if (c.req.method === "GET") {
    const out = await listUserDocuments(userDocumentPorts(c.env).store, who.sub);
    return withCors(json({ ...out, quota: { used: out.documents.length, limit: USER_DOC_LIMIT } }), corsHeaders(c.req));
  }
  if (c.req.method === "POST") {
    const refused = opWriteRefused(c, who);
    if (refused) return withCors(refused, corsHeaders(c.req));
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file") as unknown;
    if (!file || typeof file !== "object" || !("arrayBuffer" in file) || !("size" in file)) {
      return err(400, "invalid_input", "Upload a file in the multipart \"file\" field.");
    }
    const blob = file as { arrayBuffer(): Promise<ArrayBuffer>; size: number; type: string; name: string };
    const out = await createImport(userDocumentPorts(c.env), c.ctx.waitUntil.bind(c.ctx), who.sub, blob);
    if ("error" in out) return withCors(out.error, corsHeaders(c.req));
    return withCors(json({ document: out.document }, 202), corsHeaders(c.req));
  }
  return err(405, "method_not_allowed", `The path is served, but not with ${c.req.method}`);
}

async function userDocumentItemRoute(c: RouteContext): Promise<Response> {
  const who = await opIdentity(c, "Sign in to manage your documents");
  if (who instanceof Response) return withCors(who, corsHeaders(c.req));
  if (c.req.method === "GET") {
    const row = await getUserDocument(userDocumentPorts(c.env).store, who.sub, c.params.id!);
    if (!row) return err(404, "not_found", "No such document for this member");
    return withCors(json({ document: row }), corsHeaders(c.req));
  }
  const refused = opWriteRefused(c, who);
  if (refused) return withCors(refused, corsHeaders(c.req));
  const gone = await deleteUserDocument(userDocumentPorts(c.env), who.sub, c.params.id!);
  if (!gone) return err(404, "not_found", "No such document for this member");
  return withCors(json({ ok: true }), corsHeaders(c.req));
}

async function projectsRoute(c: RouteContext): Promise<Response> {
  const who = await opIdentity(c, "Sign in to use projects");
  if (who instanceof Response) return withCors(who, corsHeaders(c.req));
  const refused = opWriteRefused(c, who);
  if (refused) return withCors(refused, corsHeaders(c.req));
  return withCors(await handleProjects(c.env, who.sub, c.req, { method: c.req.method, id: c.params.id }), corsHeaders(c.req));
}

async function projectFilesRoute(c: RouteContext): Promise<Response> {
  const who = await opIdentity(c, "Sign in to use projects");
  if (who instanceof Response) return withCors(who, corsHeaders(c.req));
  const refused = opWriteRefused(c, who);
  if (refused) return withCors(refused, corsHeaders(c.req));
  return withCors(await handleProjectFiles(c.env, who.sub, c.req, { method: c.req.method, id: c.params.id }), corsHeaders(c.req));
}

async function conversationsRoute(c: RouteContext): Promise<Response> {
  const who = await opIdentity(c, "Sign in to sync your conversations across devices");
  if (who instanceof Response) return withCors(who, corsHeaders(c.req));
  const refused = opWriteRefused(c, who);
  if (refused) return withCors(refused, corsHeaders(c.req));
  return withCors(await handleConversations(c.env, who.sub, c.req, { method: c.req.method, id: c.params.id }), corsHeaders(c.req));
}

async function appendMessageRoute(c: RouteContext): Promise<Response> {
  const who = await opIdentity(c, "Sign in to sync your conversations across devices");
  if (who instanceof Response) return withCors(who, corsHeaders(c.req));
  const refused = opWriteRefused(c, who);
  if (refused) return withCors(refused, corsHeaders(c.req));
  return withCors(await handleAppendMessage(c.env, who.sub, c.req, c.params.id!), corsHeaders(c.req));
}

async function shareRoute(c: RouteContext): Promise<Response> {
  const session = await sessionFrom(c.req, c.env as any);
  if (!session) return err(401, "unauthorized", "Sign in to share conversations");
  const convId = c.params.id;
  const conv = await c.env.DB.prepare("SELECT id, sub, title FROM conversations WHERE id = ?1 AND sub = ?2").bind(convId, session.sub).first();
  if (!conv) return err(404, "not_found", "No such conversation");
  const msgs = await c.env.DB.prepare("SELECT role, content, citations, model FROM messages WHERE conversation_id = ?1 ORDER BY created_at ASC").bind(convId).all();
  return handleShareConversation(c.env, session.sub, (conv as any).title, msgs.results ?? []);
}

async function getSharedRoute(c: RouteContext): Promise<Response> {
  return handleGetShared(c.env, c.params.slug ?? "");
}

async function datasetsRoute(c: RouteContext): Promise<Response> {
  const session = await sessionFrom(c.req, c.env as any);
  return json({ datasets: datasetsFor(session), suggestions: SUGGESTIONS(), starters: STARTERS() }, 200, corsHeaders(c.req));
}

async function healthRoute(c: RouteContext): Promise<Response> {
  return json({ ok: true, service: "rag-public", index_version: c.env.INDEX_VERSION, ...corsHeaders(c.req) });
}

/** The /v1 vs /api tier split: /v1 requires an API key; /api is the
 *  browser surface (anonymous, or member via a valid session cookie or
 *  the bubble bridge's Bearer token). Returns the 401 itself on a bad
 *  key. */
async function tierFor(c: RouteContext): Promise<{ tier: "anon" | "key" | "member"; key: ApiKey | null } | Response> {
  const isApi = c.path.startsWith("/v1/");
  // /mcp rides the same key tiering: a bearer presented to the JSON-RPC
  // endpoint authenticates like /v1 (key tier, the caller's quota and
  // telemetry) — but the endpoint stays open to anonymous agents, so an
  // ABSENT bearer is not an error, only a PRESENT-but-invalid one is.
  const isMcp = c.path === "/mcp";
  const bearer = c.req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  let key: ApiKey | null = null;
  if (isApi || (isMcp && bearer)) {
    key = await authenticate(c.env, c.req);
    if (!key) return err(401, "unauthorized", `Provide a valid API key: Authorization: Bearer ${P().publisher.id}_...`);
  }
  let tier: "anon" | "key" | "member" = key ? "key" : "anon";
  // No SESSION_SECRET precondition: the delegated bearer (the platform
  // bubble's OP-minted JWT, delegated.ts) admits the member lane on its
  // own — sessionFrom returns null honestly when neither lane applies.
  // The Ommisa tier rides the same admission: a device-grant CLI's
  // opaque bearer, introspected at the OP (livedata.ts).
  if (!isApi && (await sessionFrom(c.req, c.env as any))) tier = "member";
  else if (!isApi && (await opTokenMember(c.env, opCfg(c.env), c.req))) tier = "member";
  return { tier, key };
}

async function mcpRoute(c: RouteContext): Promise<Response> {
  const t = await tierFor(c);
  if (t instanceof Response) return t;
  return withCors(await handleMcp(c.env, c.ctx, c.req, t.tier, t.key), corsHeaders(c.req));
}

/** The caller's daily credit balance (2026-10-11): the meter the UI
 *  shows — resolved by the same tiering as ask (anon by IP, member by
 *  session, key by its owner member's shared cap). */
async function creditsRoute(c: RouteContext): Promise<Response> {
  const t = await tierFor(c);
  if (t instanceof Response) return t;
  const key = t.key;
  const memberKey = t.tier === "key" ? key?.owner_sub ?? null : null;
  const bucketId = memberKey ? `sub:${memberKey}` : t.tier === "key" ? `key:${key!.id}` : clientIp(c.req);
  const cb = await creditBudget(c.env, bucketId);
  return withCors(json({ credits: cb }), corsHeaders(c.req));
}

async function askRoute(c: RouteContext): Promise<Response> {
  const t = await tierFor(c);
  if (t instanceof Response) return t;
  return withCors(await handleAsk(c.env, c.ctx, c.req, t.tier, t.key), corsHeaders(c.req));
}

async function searchRoute(c: RouteContext): Promise<Response> {
  const t = await tierFor(c);
  if (t instanceof Response) return t;
  return withCors(await handleSearch(c.env, c.ctx, c.req, t.tier, t.key), corsHeaders(c.req));
}

async function adminStatsRoute(c: RouteContext): Promise<Response> {
  const { env, req, ctx } = c;
  if (!env.ADMIN_TOKEN) return err(501, "admin_disabled", "ADMIN_TOKEN secret is not configured");
  const auth = req.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${env.ADMIN_TOKEN}`) return err(401, "unauthorized", "Invalid admin token");
  const [byDay, byModel, feedback, convCount, cacheMix, durations, retriesRow] = await Promise.all([
    env.DB.prepare("SELECT day, tier, COUNT(*) as n, SUM(ok) as ok FROM queries WHERE day >= date('now','-7 days') GROUP BY day, tier ORDER BY day DESC").all(),
    env.DB.prepare("SELECT model, SUM(requests) as requests FROM spend WHERE day >= date('now','-7 days') GROUP BY model ORDER BY requests DESC").all(),
    env.DB.prepare("SELECT rating, COUNT(*) as n FROM feedback GROUP BY rating").all(),
    env.DB.prepare("SELECT COUNT(*) as n FROM conversations").first(),
    env.DB.prepare("SELECT COALESCE(cache, 'miss') AS cache, COUNT(*) AS n FROM queries WHERE day >= date('now','-7 days') AND route = 'ask' GROUP BY cache").all(),
    env.DB.prepare("SELECT duration_ms FROM queries WHERE day >= date('now','-7 days') AND route = 'ask' AND duration_ms IS NOT NULL").all(),
    env.DB.prepare("SELECT COALESCE(SUM(retries), 0) AS total, SUM(CASE WHEN retries > 0 THEN 1 ELSE 0 END) AS answers FROM queries WHERE day >= date('now','-7 days') AND route = 'ask'").all(),
  ]);
  const retries = (retriesRow as any)?.results?.[0] ?? { total: 0, answers: 0 };
  const ds = (durations.results as any[]).map((r) => r.duration_ms as number).sort((a, b) => a - b);
  const pct = (q: number) => (ds.length ? ds[Math.min(ds.length - 1, Math.floor(q * ds.length))] : null);
  const totalQueries = (byDay.results as any[]).reduce((a, r) => a + (r.n || 0), 0) || 0;
  const totalOk = (byDay.results as any[]).reduce((a, r) => a + (r.ok || 0), 0) || 0;
  const errorRate = totalQueries > 0 ? (((totalQueries - totalOk) / totalQueries) * 100).toFixed(1) : "0";
  ctx.waitUntil(env.DB.batch([
    env.DB.prepare("DELETE FROM queries WHERE day < date('now','-90 days')"),
    env.DB.prepare("DELETE FROM spend WHERE day < date('now','-90 days')"),
    env.DB.prepare("DELETE FROM feedback WHERE ts < datetime('now','-90 days')"),
  ]));
  return json({
    window: "7 days",
    queries_by_day: byDay.results,
    spend_by_model: byModel.results,
    feedback: feedback.results,
    cache_mix_7d: cacheMix.results,
    latency_ms: ds.length ? { n: ds.length, p50: pct(0.5), p95: pct(0.95) } : null,
    generate_retries_7d: { total: Number(retries.total) || 0, answers_retried: Number(retries.answers) || 0 },
    conversations: (convCount as any)?.n ?? 0,
    error_rate_pct: errorRate,
    index_version: env.INDEX_VERSION,
    pruned: "telemetry >90d",
  }, 200, corsHeaders(req));
}

// ── Self-verification (TODO.era3/03): the deterministic battery, exposed ──
async function verifyRoute(c: RouteContext): Promise<Response> {
  const { env, req } = c;
  const t = await tierFor(c);
  if (t instanceof Response) return t;
  const body = await readJson(req);
  const answer = typeof body?.answer === "string" ? body.answer : "";
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!answer || !query) return err(400, "invalid_input", "answer and query are required");
  try {
    const u = await understandQuery(env.AI, roleModel(env, "understand"), query, [], []);
    // the grounding must MIRROR the ask path's: the edition boost (the
    // publication's active edition, the codec's family) and the model
    // grounding — a verify that grounds against different passages than
    // the answer used judges a different answer
    let lexicalBoost: string | undefined;
    let editionSteer: { doc_number: string; edition: string } | null = null;
    try {
      const fam = u?.doc_number ? refCodec().familyOf(u.doc_number) : null;
      if (fam) {
        const row = await env.DB.prepare("SELECT edition FROM documents WHERE family = ?1 AND active = 1 ORDER BY edition DESC LIMIT 1")
          .bind(fam).first().catch(() => null);
        if (row?.edition) {
          lexicalBoost = String(row.edition);
          editionSteer = { doc_number: fam.split("-").pop() ?? "", edition: String(row.edition) };
        }
      }
    } catch {
      // degrade to unsteered retrieval
    }
    const bound = await bindModelNode(env, { query, standardKeys: entitlementScope(standardKeysFrom(body)) });
    const modelGrounding = bound && !bound.gated ? modelGroundingBlock(bound) : null;
    // the caller's grounding WINS when present: the verify button (and
    // the harness) hold the passages the answer was actually grounded on
    // — verify's own fresh retrieval is a DIFFERENT pipeline (no grade,
    // no listwise, no corrective widen) and returns different passages,
    // which judges the answer against text it never saw
    const supplied = (Array.isArray(body?.passages) ? body.passages : [])
      .map((p: unknown) => (typeof p === "string" ? p : (p as any)?.text ?? ""))
      .map((p: string) => p.trim())
      .filter(Boolean)
      .slice(0, 8);
    let passages: string[];
    let structured: { text: string; table?: boolean }[] = [];
    if (supplied.length) {
      passages = supplied;
      structured = supplied.map((p: string) => ({ text: p }));
    } else {
      const retrieved = await retrieve(env, query, { understanding: u, standardKeys: entitlementScope(standardKeysFrom(body)), lexicalBoost, editionSteer });
      passages = retrieved.hits.map((h: Hit) => h.text);
      structured = retrieved.hits.map((h: Hit) => ({ text: h.text, table: (h.metadata as any).block === "table" || undefined }));
    }
    const anchors = checkQuoteAnchors(answer, passages);
    const refs = [...answer.matchAll(/\[\[u:([^\]]+)\]\]/g)].map((m) => m[1]);
    // unit references resolve against the grounding in use
    const validRefs = refs.filter((r: string) =>
      supplied.length
        ? supplied.some((p: string) => p.includes(`u:${r}`))
        : structured.some((h) => h.text && !h.table));
    const checks = [
      { name: "quote_anchors", deterministic: true, pass: anchors.violations.length === 0, detail: `${anchors.violations.length} of ${anchors.total} quoted spans absent from the retrieved passages` },
      { name: "unit_references", deterministic: true, pass: refs.length === validRefs.length, detail: refs.length ? `${validRefs.length}/${refs.length} unit references resolve to served units` : "no unit references" },
      { name: "citations_present", deterministic: true, pass: new RegExp(`\\[[^\\]]*(${P().publisher.name})[^\\]]*\\]`).test(answer), detail: "normative claims should carry a passage citation" },
    ];
    // the answer's typed blocks are the machine grounding (the computed
    // verdict/aggregation values) — the judge sees them or every
    // computed value reads as ungrounded
    const machine = (Array.isArray(body?.blocks) ? body.blocks : [])
      .filter((b: any) => b?.type === "verdict" && b?.payload)
      .map((b: any) => [b.payload.check, b.payload.meaning, b.payload.definition, b.payload.violation_meaning]
        .filter((x: unknown) => typeof x === "string" && x).join(" — "))
      .filter(Boolean);
    if (modelGrounding) machine.unshift(modelGrounding);
    const faith = await scoreFaithfulness(
      env.AI,
      roleModel(env, "grader"),
      answer,
      structured,
      machine,
    );
    return json({
      checks,
      judged: faith ? { name: "faithfulness", deterministic: false, score: faith.score, ungrounded_claims: faith.ungrounded_claims.slice(0, 5) } : null,
      passages_used: passages.length,
    });
  } catch (e) {
    return err(502, "verify_failed", String(e).slice(0, 200));
  }
}

// comparison lane query (TODO.model-rag): direct retrieval against a
// comparison index, bypassing the full ask pipeline — for the annealment
// runner and the /compare demo
async function laneRoute(c: RouteContext): Promise<Response> {
  const { env, req } = c;
  const t = await tierFor(c);
  if (t instanceof Response) return t;
  const body = await readJson(req);
  const laneName = String(body?.lane ?? "");
  const query = String(body?.query ?? "").trim();
  const laneBindings: Record<string, any> = {
    primmel: env.EXP_PRIMMEL,
    composed: env.EXP_COMPOSED,
    plain: env.EXP_PLAIN,
    adoc: env.EXP_ADC,
    mko: env.EXP_MKO,
    primmel_flat: env.EXP_PFLAT,
  };
  const laneTables: Record<string, string> = {
    primmel: "chunks_primmel",
    composed: "chunks_composed",
    plain: "chunks_plain",
    adoc: "chunks_adoc",
    mko: "chunks_mko",
    primmel_flat: "chunks_primmel_flat",
  };
  const binding = laneBindings[laneName];
  const table = laneTables[laneName];
  if (!binding || !table) {
    return err(400, "invalid_lane", `lane must be one of: ${Object.keys(laneBindings).join(", ")}`);
  }
  if (!query || query.length > 2000) return err(400, "invalid_input", "query required (1-2000 chars)");

  try {
    // embed the query — through the port (the raw binding has no
    // .embed; this call site predates the ports and failed every call
    // with "ai.embed is not a function", unprobed until the primmel
    // lane eval went through the endpoint)
    const vector = await embed(portModelRunner(env), MODELS.embed, query);
    // dense retrieval from the comparison index
    const dense = await binding.query(vector, { topK: 20, returnMetadata: "all" });
    const hits = (dense.matches ?? []).map((m: any) => ({
      id: m.id,
      score: m.score,
      metadata: m.metadata ?? {},
      text: m.metadata?.chunk_text ?? "",
    }));
    // lexical retrieval from the comparison D1
    let lexical: any[] = [];
    try {
      // the FTS MATCH construction is the LEXICAL module's (one stopword
      // list, one term policy — the lane's SQL stays lane-specific)
      const match = ftsMatchQuery(query);
      if (match) {
        const res = await env.EXP_DB.prepare(
          `SELECT c.id, c.docidentifier, c.clause_anchor, c.clause_title, c.unit_id, c.block,
                  c.text, c.source_lane, c.linked_clause, bm25(${table}_fts) AS rank
             FROM ${table}_fts
             JOIN ${table} c ON c.rowid = ${table}_fts.rowid
            WHERE ${table}_fts MATCH ?1
            ORDER BY rank LIMIT ?2`
        ).bind(match, 10).all();
        lexical = (res.results ?? []).map((r: any) => ({
          id: r.id,
          score: 1 / (1 + Math.max(0, r.rank)),
          metadata: {
            docidentifier: r.docidentifier,
            clause_anchor: r.clause_anchor,
            clause_title: r.clause_title,
            unit_id: r.unit_id,
            block: r.block,
            source_lane: r.source_lane,
            linked_clause: r.linked_clause,
          },
          text: r.text,
        }));
      }
    } catch (e) {
      console.log("lane lexical failed:", String(e).slice(0, 100));
    }

    // fuse: dedupe by id, dense first, lexical appended
    const seen = new Set<string>();
    const fused = [...hits, ...lexical.filter((h: any) => !seen.has(h.id) && !hits.some((d: any) => d.id === h.id))];
    hits.forEach((h: any) => seen.add(h.id));
    lexical.forEach((h: any) => { if (!seen.has(h.id)) { fused.push(h); seen.add(h.id); } });

    return json({
      lane: laneName,
      query,
      hits: fused.slice(0, 10).map((h: any) => ({
        id: h.id,
        score: h.score,
        docidentifier: h.metadata?.docidentifier ?? "",
        clause_anchor: h.metadata?.clause_anchor ?? "",
        clause_title: h.metadata?.clause_title ?? "",
        unit_id: h.metadata?.unit_id ?? "",
        block: h.metadata?.block ?? "",
        source_lane: h.metadata?.source_lane ?? "",
        linked_clause: h.metadata?.linked_clause ?? "",
        text: String(h.text ?? "").slice(0, 400),
      })),
    });
  } catch (e) {
    return err(502, "lane_query_failed", String(e).slice(0, 200));
  }
}

async function feedbackRoute(c: RouteContext): Promise<Response> {
  const body = await readJson(c.req);
  const queryHash = typeof body?.query_hash === "string" ? body.query_hash : "";
  const rating = Number(body?.rating);
  if (!/^[a-f0-9]{64}$/.test(queryHash) || ![1, -1].includes(rating)) {
    return withCors(err(400, "invalid_input", "query_hash and rating (1 or -1) are required"), corsHeaders(c.req));
  }
  // an optional free-text note (the reason chips) - capped, stored with
  // the vote, and read by the triage script's clustering
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 280) : "";
  await c.env.DB.prepare("INSERT INTO feedback (query_hash, rating, ts, note) VALUES (?1,?2,?3,?4)")
    .bind(queryHash, rating, new Date().toISOString(), note || null)
    .run();
  return json({ ok: true, ...corsHeaders(c.req) });
}

// unit assets (answer contract v2): immutable, unit-keyed figure images
async function unitAssetRoute(c: RouteContext): Promise<Response> {
  const m = c.path.match(/^\/assets\/(u:[A-Za-z0-9_-]+)\.(png|jpe?g|gif|svg|webp)$/);
  if (!m) return err(404, "not_found", "Unknown asset");
  const obj = await c.env.UNIT_ASSETS.get(m[1] + "." + m[2]);
  if (!obj) return new Response("not found", { status: 404 });
  const types: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp" };
  return new Response(obj.body, { headers: { "content-type": types[m[2]] ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable", ...corsHeaders(c.req) } });
}

// rendered publication documents (metanorma-mirror layer 1/2): the
// clean corpus's own HTML renderings under docs/<slug>.{html,anchors.json},
// immutable — a citation becomes a door into the original document
async function docsRoute(c: RouteContext): Promise<Response> {
  const m = c.path.match(/^\/docs\/([a-z0-9-]+)\.(html|anchors\.json)$/);
  if (!m) return err(404, "not_found", "Unknown document");
  const obj = await c.env.UNIT_ASSETS.get(`docs/${m[1]}.${m[2]}`);
  if (!obj) return new Response("not found", { status: 404 });
  const type = m[2] === "html" ? "text/html; charset=utf-8" : "application/json; charset=utf-8";
  return new Response(obj.body, { headers: { "content-type": type, "cache-control": "public, max-age=31536000, immutable", ...corsHeaders(c.req) } });
}

async function researchRoute(c: RouteContext): Promise<Response> {
  // member-only: a valid RAG session cookie is required (research spend stays with humans)
  const session = c.env.SESSION_SECRET ? await sessionFrom(c.req, c.env as any) : null;
  return handleResearch(c.env, c.ctx, c.req, session);
}

// The non-API routes: the HTML pages, the unit-keyed figure assets and
// the rendered publication documents. Everything else is generated from
// the OpenAPI document.

// The service's own permission catalog (TODO.openapi/03): the identity
// service FETCHES this endpoint to verify every permission grant for
// this client — it never holds a copy. The catalog derives from the
// profile's own declarations (gated datasets, feature flags), so a
// deployment's catalog cannot drift from what it enforces.
function permissionsCatalog(): Record<string, unknown> {
  const groups: Record<string, unknown>[] = [];
  const perms: Record<string, unknown>[] = [];
  for (const d of P().datasets ?? []) {
    if (d.session && d.permission) {
      perms.push({
        id: "ai.dataset.externally-licensed",
        description: `Access the ${d.label} dataset (federated, externally licensed content)`,
      });
    }
  }
  if (P().publisher.features?.drafts) {
    perms.push({ id: "ai.drafts", description: "Ask the assistant to prepare draft acts" });
  }
  perms.push({ id: "ai.memories", description: "Personalized memory files on the assistant" });
  perms.push({ id: "ai.research", description: "Deep-research multi-pass questions" });
  perms.push({ id: "ai.keys.admin", description: "Create and revoke API keys" });
  groups.push({ id: "ai", description: `${P().publisher.product_name} gated capabilities`, permissions: perms });
  return {
    version: 1,
    verbs: ["read", "write", "admin"],
    groups,
  };
}

async function openapiCatalogRoute(c: RouteContext): Promise<Response> {
  return json(
    {
      openapi: "3.1.0",
      info: { title: `${P().publisher.product_name} API`, version: c.env.INDEX_VERSION ?? "0" },
      paths: {},
      "x-permissions-catalog": permissionsCatalog(),
    },
    200,
    corsHeaders(c.req),
  );
}

const INFRA_ROUTES: Route[] = [
  { method: "GET", pattern: "/", handler: serveIndexPage },
  { method: "GET", pattern: "/api/", handler: serveIndexPage },
  { method: "GET", pattern: "/api/openapi.json", handler: openapiCatalogRoute },
  { method: "GET", pattern: "/index.html", handler: serveIndexPage },
  // /mcp is both the docs page (GET) and the JSON-RPC endpoint (POST);
  // the worker must run first there or the assets router 405s the POST
  // against the page asset before the route table ever sees it.
  { method: "GET", pattern: "/mcp", handler: serveIndexPage },
  { method: "GET", pattern: "/assets/*", handler: unitAssetRoute },
  { method: "GET", pattern: "/docs/*", handler: docsRoute },
];

const OPENAPI_HANDLERS: Record<OpenApiOperationId, RouteHandler> = {
  askAnonymous: askRoute,
  credits: creditsRoute,
  creditsAlias: creditsRoute,
  askKeyed: askRoute,
  search: searchRoute,
  searchKeyed: searchRoute,
  verify: verifyRoute,
  verifyKeyed: verifyRoute,
  research: researchRoute,
  researchKeyed: researchRoute,
  laneQuery: laneRoute,
  laneKeyed: laneRoute,
  mcp: mcpRoute,
  feedback: feedbackRoute,
  datasets: datasetsRoute,
  keyUsage: async (c) => withCors(await handleKeyUsage(c.env, c.req), corsHeaders(c.req)),
  health: healthRoute,
  authLogin: (c) => handleLogin(c.env as any, c.req),
  authCallback: (c) => handleCallback(c.env as any, c.req),
  authMe: async (c) => withCors(await handleMe(c.env as any, c.req), corsHeaders(c.req)),
  authLogout: (c) => handleLogout(c.env as any, c.req),
  authLogoutLink: (c) => handleLogout(c.env as any, c.req),
  listConversations: conversationsRoute,
  createConversation: conversationsRoute,
  getConversation: conversationsRoute,
  renameConversation: conversationsRoute,
  deleteConversation: conversationsRoute,
  appendMessage: appendMessageRoute,
  shareConversation: shareRoute,
  getShared: getSharedRoute,
  uploadAttachment: attachmentsUploadRoute,
  listAttachments: attachmentsListRoute,
  getAttachment: attachmentsGetRoute,
  deleteAttachment: attachmentsDeleteRoute,
  listMemories: memoriesRoute,
  listUserDocuments: userDocumentsRoute,
  createUserDocument: userDocumentsRoute,
  getUserDocument: userDocumentItemRoute,
  deleteUserDocument: userDocumentItemRoute,
  createMemory: memoriesRoute,
  deleteMemory: memoriesRoute,
  listProjects: projectsRoute,
  createProject: projectsRoute,
  deleteProject: projectsRoute,
  listProjectFiles: projectFilesRoute,
  attachProjectFile: projectFilesRoute,
  detachProjectFile: projectFilesRoute,
  adminStats: adminStatsRoute,
  adminListKeys: (c) => handleListKeys(c.env, c.req),
  adminCreateKey: (c) => handleCreateKey(c.env, c.req),
  adminRevokeKey: (c) => handleRevokeKey(c.env, c.req, c.params.id),
  adminEnrich: (c) => handleEnrich(c.env, c.ctx, c.req),
  adminEnrichAlias: (c) => handleEnrich(c.env, c.ctx, c.req),
  adminSection: (c) => handleSectionUnit(c.env, c.ctx, c.req),
  adminFamilySummary: (c) => handleFamilySummary(c.env, c.req),
  adminFamilySummaryAlias: (c) => handleFamilySummary(c.env, c.req),
  adminSectionAlias: (c) => handleSectionUnit(c.env, c.ctx, c.req),
  adminVectors: (c) => handleVectors(c.env, c.req),
  adminCaption: (c) => handleCaption(c.env, c.req),
  adminVisionJudge: (c) => handleVisionJudge(c.env, c.req),
  adminJudge: (c) => handleJudge(c.env, c.req),
  adminJudgeAlias: (c) => handleJudge(c.env, c.req),
};

export const ROUTES: Route[] = [
  ...INFRA_ROUTES,
  ...OPENAPI_SURFACE.map((r) => ({
    method: r.method,
    pattern: r.pattern,
    handler: OPENAPI_HANDLERS[r.operationId],
  })),
];

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const cors = corsHeaders(req);

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const matched = matchRoute(ROUTES, req.method, path);
    if (matched) {
      return matched.route.handler({ env, req, ctx, url, path, params: matched.params });
    }
    // the surface declares methods per path; a path that exists under
    // another method is a 405, not a 404
    if (ROUTES.some((r) => routeMatchesPath(r.pattern, path))) {
      return err(405, "method_not_allowed", `The path is served, but not with ${req.method}`);
    }
    return err(404, "not_found", "Unknown route");
  },
};

