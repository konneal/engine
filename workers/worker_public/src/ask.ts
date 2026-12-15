// The ask path (TODO.impl/30): answer generation, streaming, the answer
// cache, contract completion, verdicts, drafts, live-data and the context
// echo — everything between "request validated" and "response written".
// index.ts routes here; this module owns the answer contract.

import { LIMITS, MODELS, THRESHOLDS, num, sha256Hex, roleModel, answerEffort, requestEffort, effortBudget, generationSampling, DATASETS } from "./config";
import { conversationalLane } from "./conversationalGate";
import { portModelRunner } from "./env.ts";
import { refCodec } from "./codecs";
import { buildMessages, citations, fill, promptVars, retrieve, retrievalQuery, identityNote, splitHistory, listwiseRerank, refusalAnswer, Hit } from "./pipeline";
import { sessionFrom } from "./auth";
import { retrieveInternal } from "./internal_gateway";
import { understandQuery } from "./understand";
import { gradePassages, gradeRetrieval } from "./grader";
import summarizePrompt from "../prompts/summarize.md";
import { embed, generateOnce, isCapacityError, CAPACITY_PAUSE_MS } from "./ai";
import { reflect } from "./reflect";
import { scoreFaithfulness } from "./faithfulness";
import { entailmentVerdict } from "./entailment";
import { checkQuoteAnchors, ANCHOR_CORRECTION_NOTE } from "./anchors";
import { cacheableAnswer, canonicalRefusal, exciseMisplacedPin, refusalShaped, mixedRefusal, pureRefusal, MIXED_REFUSAL_NOTICE } from "./refusal";
import { docOverviewInstruction, docOverviewRefusal } from "./docOverview";
import { contractV2, tableRetyped } from "./refs";
import { completeTables, completeFigures } from "./completion";
import { unitPayloadRows } from "./unitPayloads.ts";
import { NO_CONTEXT, appliedContext, contextNote, namedDocumentIn, parseContext, resolveDocScope, syntheticUnderstanding } from "./context";
import { liveDataConfig, liveTokenFor, opCfg, opTokenMember, resolveLiveAccount, type LiveRecord } from "./livedata";
import { bindModelNode, bindConstraintByQuantities, licenseBoundaryNote, licenseBoundaryRefusal, licensedEntryForPackage, modelCitation, modelEcho, modelGroundingBlock, standardForDocNumber } from "./modelplane";
import { evaluate as machineEvaluate, extractChecks, extractParamsWithUnits, symbolsIn, verdictNote } from "./verdict";
import { evaluateConditionSets, quantitiesIn, type ConditionVerdict } from "./conditions";
import { evaluateAggregation, type AggregationVerdict } from "./aggregation";
import { matchLicensedTopic, boundaryNoteText } from "./boundary";
import { answerQuality, experimentalSourceLabels, qualityNote } from "./quality";
import { detectDraftIntent, prepareDraft } from "./drafts";
import { detectApiCallIntent, prepareApiCall } from "./apicalls";
import { memoryNote } from "./memories";
import { entitlementScope, resolveRequestScope, requestSalt, standardKeysFrom } from "./requestScope";
import { rawSessionToken, type SessionClaims } from "./session";
import { cacheKeyMaterial, corpusGen, exactCacheKey, freshRequested } from "./answercache";
import { parseAblate } from "./ablate";
import { decisionsEnabled, gateQuestion, runDecisionPass, telemetryDecisions } from "./decisionWire";
import type { DecisionItem } from "./decisions";
import { STAGE_NAMES } from "./stages/index.ts";
import { routeFor, fastRouteStages } from "./route.ts";
import { partitionSubsets, type Partitionable } from "./speculative.ts";
import speculativeVerifyPrompt from "../prompts/speculative-verify.md";
import type { Env } from "./env";
export type { Env };
import { json, err, corsHeaders, readJson, validateQuery, type ApiKey } from "./lib/http";
import { chargeTokens, checkQuota, clientIp, creditBudget, creditEstimate, estimateTokens, telemetry, tokenBudget, usageTotal } from "./quota";
import { graphExpand, editionNote } from "./graph";
import { registerNote, searchRegister, certificateLinks, registerAggregateIntent, registerAggregate, aggregateNote, aggregateBlock, queryFamily, registerBypassesCache } from "./certificates";
import { queryUserLane, memberDocFields, fieldsAsText } from "./userDocuments";
import { assembleDocument, verifyAnchors, escalationAllowed, chargeEscalation, escalationSystem } from "./escalation";
import { ESCALATION_DAILY_DEFAULT } from "./config";
import { cfModelRunner, cfStore, cfVectorIndex } from "./ports/cloudflare/adapters";
import { TOOL_DECLARATION, parseToolCall, runTool, toolNote } from "./tools";
import { operationsLane, platformCorporaOf, platformKnowledgeQuestion, type OperationsLane } from "./operations.ts";
import { extractNameplate, nameplateRegisterQuery } from "./nameplate.ts";
import { P } from "./profile.ts";
import { toolNarration, intentPreamble, redirectOffer, guardViolation } from "./answerGuards.ts";


/** User-uploaded image for multimodal questions: a data URL
 *  (data:image/(png|jpeg|webp|gif);base64,…) up to 6 MB of payload. The
 *  question text still drives retrieval; the image is CONTEXT for the
 *  answer model (photo of a nameplate, a schematic, a scale dial). Null =
 *  no image; undefined-but-present-invalid throws at the boundary. */
function userImageDataUrl(body: any): string | null {
  const img = body?.image;
  if (img == null) return null;
  if (typeof img !== "string" || img.length > 6_000_000) return null;
  const m = img.match(/^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
  if (!m || !m[2]) return null;
  return img;
}

// drafts are candidates, not the answer: half the window budget keeps
// each draft short and keeps the parallel leg inside the single-call
// latency it must beat
const DRAFT_TOKEN_BUDGET = 1600;

/** The verifier's passage listing: the same [n] label grammar the
 *  answer path builds (the final answer cites against it). */
function speculativeListing(hits: Hit[]): string {
  return hits
    .map((h, i) => {
      const id = (h.metadata.docidentifier || h.metadata.doc_id || "source").replace(/\s*\(([A-Z])\)\s*$/, "").trim();
      const edition = h.metadata.edition && !id.includes(h.metadata.edition) ? ":" + h.metadata.edition : "";
      const anchor = h.metadata.clause_anchor ? ` §${h.metadata.clause_anchor}` : "";
      return `[${i + 1}] ${id}${edition}${anchor} ${h.text.replace(/\s+/g, " ").slice(0, 700)}`;
    })
    .join("\n\n");
}

/** Speculative draft-verify: draft per diversified subset (parallel,
 *  cheap model, contract-shaped messages), then ONE strong call
 *  verifies every candidate against the FULL window and produces the
 *  final answer. Null on any failure — the caller's normal generation
 *  stands. */
async function speculativeDraftVerify(
  env: Env,
  opts: { query: string; hits: Hit[]; lang?: string | null; draftModel: string; verifierModel: string },
): Promise<{ answer: string; chosen: number; nDrafts: number } | null> {
  const subsets = partitionSubsets(opts.hits as unknown as Partitionable[]);
  if (!subsets) return null;
  const draftSets = subsets.map((subset) =>
    buildMessages(opts.query, subset as unknown as Hit[], opts.lang ?? undefined, [], undefined, undefined, DRAFT_TOKEN_BUDGET).messages,
  );
  const drafts = await Promise.all(
    draftSets.map((m) => generateOnce(env, opts.draftModel, m, "low").catch(() => null)),
  );
  const candidates = drafts
    .map((d) => (d ?? "").trim())
    .filter((d) => d.length > 0);
  if (!candidates.length) return null;
  const candidateText = candidates
    .map((d, i) => `<candidate ${i + 1} (prepared from a partial view)>\n${d}\n</candidate ${i + 1}>`)
    .join("\n\n");
  const system = fill(speculativeVerifyPrompt.trimEnd(), promptVars({}));
  const answer = await generateOnce(env, opts.verifierModel, [
    { role: "system", content: system },
    { role: "user", content: `Question: ${opts.query}\n\nCandidate draft answers:\n${candidateText}\n\nFull context passages:\n${speculativeListing(opts.hits)}` },
  ], "low").catch(() => null);
  if (!answer || !answer.trim()) return null;
  return { answer, chosen: candidates.length, nDrafts: drafts.length };
}

async function cacheGet(env: Env, gen: string, ns: string, query: string, lang?: string, salt?: string | null) {
  const key = exactCacheKey(env.INDEX_VERSION, gen, ns, await sha256Hex(cacheKeyMaterial(query, lang, salt)));
  const hit = await env.CACHE.get(key, "json");
  return hit ? { key, value: hit as any } : null;
}

// the refusal canonicalizer lives in ./refusal (the pinned sentence, the
// start-anchored variant, and the rag#88 drift family — the same shapes
// the harnesses accept, canonicalized, never more)

/** Start an embed call without awaiting failures — null result means the
 *  caller simply embeds fresh. */
function embedWarm(env: Env, text: string): Promise<number[] | null> {
  return embed(portModelRunner(env), MODELS.embed, text).catch(() => null);
}

/** GLM-5.3-Flash is natively multimodal: when the used passages contain
 *  figure units with uploaded assets, attach the actual pixels to the
 *  generation call so the model interprets the producer's figure, not
 *  just its stored caption. Additive — failures simply send no images.
 *  Two hard-won shape rules (probed live, 2026-09-09): images ride their
 *  OWN short trailing user message, never the passages message (long
 *  text + image parts in one message triggers nondeterministic Workers
 *  AI 8005s that scale with payload size), and only the ONE pinned
 *  figure attaches (the type-intent pin already chose the answering
 *  object; a second base64 blob doubles the flake surface for nothing). */
async function attachFigureImages(env: Env, messages: { role: string; content: any }[], usedHits: Hit[], query: string): Promise<void> {
  // Attach only when the question WANTS the drawing (names a figure-ish
  // artifact) or the pinned figure sits in the top prose passage's own
  // clause (it IS the answering object) — a plain definition question
  // gains nothing from pixels and pays the multimodal flake surface
  const figIntent = /\b(fig(ure)?s?|diagram|drawing|graph|chart)\b/i.test(query);
  const topProseAnchor = usedHits.find((h) => !h.metadata.unit_id)?.metadata.clause_anchor;
  const figures = usedHits
    .filter((h) => h.metadata.unit_id && h.metadata.block === "figure")
    .filter((h) => figIntent || (!!h.metadata.clause_anchor && h.metadata.clause_anchor === topProseAnchor))
    .slice(0, 1);
  if (!figures.length) return;
  // the figure is understood together with its context: its own caption,
  // the clause it belongs to, and the same publication's prose that
  // references a figure (where the reader is sent from)
  const fig = figures[0];
  const figAnchor = fig.metadata.clause_anchor ?? "";
  const figTitle = fig.metadata.clause_title ?? "";
  const referencing = usedHits
    .filter((h) => !h.metadata.unit_id && h.metadata.docidentifier === fig.metadata.docidentifier && /\bfig(ure)?s?\.?\s*\d/i.test(h.text ?? ""))
    .slice(0, 2)
    .map((h) => `clause ${h.metadata.clause_anchor ?? ""}${h.metadata.clause_title ? ` (${h.metadata.clause_title})` : ""}: ${(h.text ?? "").slice(0, 400)}`);
  const parts: unknown[] = [];
  const names: string[] = [];
  let figCaption = "";
  for (const h of figures) {
    try {
      // the figure's payload is its OWN document's — the unit id alone is
      // shared across the corpus's publications
      const [row] = await unitPayloadRows(env.DB, [{ unit_id: h.metadata.unit_id!, doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier }]);
      const payload = row ? JSON.parse(String(row.payload)) : {};
      const uri = typeof payload.uri === "string" ? payload.uri : "";
      // the producer's caption first; the caption LANE's output (a
      // generated description) second — the field drift that kept
      // generated captions out of this context
      if (typeof payload.caption === "string" && payload.caption.trim()) figCaption = payload.caption.trim();
      else if (typeof payload.description === "string" && payload.description.trim()) figCaption = payload.description.trim();
      const m = typeof uri === "string" ? uri.match(/^\/assets\/(.+)/) : null;
      if (!m) continue;
      const obj = await env.UNIT_ASSETS.get(m[1]);
      if (!obj) continue;
      const buf = new Uint8Array(await obj.arrayBuffer());
      const ext = m[1].split(".").pop()?.toLowerCase() ?? "png";
      const mime = ext === "svg" ? "image/svg+xml" : `image/${ext === "jpg" ? "jpeg" : ext}`;
      let binary = "";
      for (let i = 0; i < buf.length; i += 8192) binary += String.fromCharCode(...buf.subarray(i, i + 8192));
      parts.push({ type: "image_url", image_url: { url: `data:${mime};base64,${btoa(binary)}` } });
      names.push(h.metadata.unit_id!);
    } catch {
      // additive — one unreadable asset never blocks the answer
    }
  }
  if (!parts.length) return;
  const context: string[] = [];
  if (figCaption) context.push(`Its caption reads: \"${figCaption}\".`);
  if (figAnchor) context.push(`It belongs to clause ${figAnchor}${figTitle ? ` (${figTitle})` : ""} of its publication.`);
  if (referencing.length) context.push(`The publication's prose references it from — ${referencing.join(" — and from — ")}.`);
  messages.push({
    role: "user",
    content: [
      {
        type: "text",
        text:
          `The original image of figure unit ${names.join(", ")} is attached; interpret the drawing directly when answering about this figure.` +
          (context.length ? ` To understand what the figure is doing: ${context.join(" ")}` : ""),
      },
      ...parts,
    ] as unknown as string,
  });
  console.log("figure images attached:", names.join(", "));
}

async function generateStream(env: Env, model: string, messages: any[], effort?: string): Promise<ReadableStream<Uint8Array> | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res: any = await env.AI.run(model, {
        messages,
        stream: true,
        max_tokens: effortBudget(effort ?? answerEffort(env)),
        reasoning_effort: effort ?? answerEffort(env),
        ...generationSampling(model),
      });
      if (res && typeof res.getReader === "function") return res as ReadableStream<Uint8Array>;
      if (res && res.body && typeof res.body.getReader === "function") return res.body;
    } catch (e) {
      console.error("stream failed:", model, String(e).slice(0, 120));
      if (attempt === 0 && isCapacityError(e)) await new Promise((r) => setTimeout(r, CAPACITY_PAUSE_MS));
    }
  }
  return null;
}

/** The fallback is a text-only model: image parts must be flattened out
 *  first or it errors on (or silently ignores) the pixels the primary
 *  was carrying — and the figure-attach NOTE with them: a message saying
 *  "the image is attached" to a model that cannot see images gets
 *  ANSWERED instead of the question (observed in the wild). The
 *  user-image message keeps its text (the question) minus its note. */
function flattenForTextModel(messages: any[]): any[] {
  const isFigureAttachMessage = (m: any) =>
    Array.isArray(m.content) &&
    m.content.some((part: any) => part?.type === "text" && /^The original image of figure unit /.test(part.text ?? ""));
  return messages
    .filter((m: any) => !isFigureAttachMessage(m))
    .map((m: any) =>
      typeof m.content === "string"
        ? m
        : { ...m, content: m.content.filter((p: any) => p?.type === "text").map((p: any) => (p?.text ?? "").replace(/\n?\(The user attached an image with this question; interpret it directly when answering\.\)/, "")).join("\n") },
    );
}

/** Compact overflow history into a short continuity summary. Null = keep
 *  nothing (degrades to plain truncation, never to failure). */
async function summarizeHistory(
  env: Env,
  model: string,
  turns: Array<{ role: string; content: string }>,
): Promise<string | null> {
  try {
    const convo = turns
      .map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.content.slice(0, 1200)}`)
      .join("\n")
      .slice(0, 24000);
    const res: any = await env.AI.run(model, {
      messages: [
        {
          role: "system",
          content: summarizePrompt.trimEnd(),
        },
        { role: "user", content: convo },
      ],
      // reasoning tokens share this budget — DeepSeek-V4 needs 3072+ or
      // the summary is never reached
      max_tokens: model.includes("deepseek") ? 3072 : 2048,
      reasoning_effort: "low",
      ...generationSampling(model),
      // Qwen3 thinking-mode sampling (model card) — prevents the
      // repetition loops that eat the budget before the summary lands
      ...(model.includes("deepseek") ? {} : { top_k: 20 }),
    });
    const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
    return typeof text === "string" && text.trim() ? text.trim().slice(0, 1200) : null;
  } catch {
    return null;
  }
}

/** The prompt's character weight — text parts only, image data URLs
 *  excluded (a photo must not read as half a million characters). */
function messageChars(messages: any[]): number {
  let n = 0;
  for (const m of messages) {
    if (typeof m.content === "string") n += m.content.length;
    else if (Array.isArray(m.content)) for (const part of m.content) if (part?.type === "text" && typeof part.text === "string") n += part.text.length;
  }
  return n;
}

/** Post-generation true-up: the model's own usage when the stream
 *  reported it, the character estimate otherwise — charged, then the
 *  budget's fresh state returned for the quota payload. */
async function chargeAnswerTokens(env: Env, bucketId: string, stats: { usage?: unknown } | undefined, promptChars: number, answerChars: number, extraTokens = 0, keyDayLimitAsks?: number): Promise<{ tokens_used: number; token_limit: number }> {
  const total = (usageTotal(stats?.usage) ?? estimateTokens(promptChars + answerChars)) + extraTokens;
  await chargeTokens(env, bucketId, total);
  const budget = await tokenBudget(env, bucketId, keyDayLimitAsks);
  return { tokens_used: budget.used, token_limit: budget.limit };
}

async function* sseTokens(stream: ReadableStream<Uint8Array>, stats?: { usage?: unknown }): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    // bounded read: a stalled stream (no error, no chunk) delivers what
    // it has instead of hanging the ask at zero tokens
    const { done, value } = await Promise.race([
      reader.read(),
      new Promise<{ done: true; value?: undefined }>((r) => setTimeout(() => r({ done: true }), 120_000)),
    ]);
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const evt = JSON.parse(payload);
        const tok =
          typeof evt?.response === "string"
            ? evt.response
            : evt?.choices?.[0]?.delta?.content;
        if (evt.usage && stats && stats.usage === undefined) stats.usage = evt.usage;
        if (tok) yield tok;
      } catch {
        // partial JSON in line splitting — ignore
      }
    }
  }
}

async function handleAsk(
  env: Env,
  ctx: ExecutionContext,
  req: Request,
  tier: "anon" | "key" | "member",
  key: ApiKey | null,
): Promise<Response> {
  // the latency program's clock: every telemetry write below reports the
  // wall time from request entry to its own exit
  const tStart = Date.now();
  const telemetryMeta = () => ({ durationMs: Date.now() - tStart, keyId: key?.id ?? null, retries: generateRetries });
  // the latency anatomy, surfaced as standard Server-Timing headers on
  // the JSON response — the reduction program's per-stage data
  const stageTiming: Record<string, number> = {};
  let generateRetries = 0;
  // how the question was read, for the reader: the interpretation that
  // steered retrieval — a wrong read is visible before it costs trust
  const serverTiming = () =>
    Object.entries(stageTiming)
      .map(([k, v]) => `${k};dur=${v}`)
      .concat([`generate-retries;desc=count;dur=${generateRetries ?? 0}`, `total;dur=${Date.now() - tStart}`])
      .join(", ");
  const body = await readJson(req);
  const q = validateQuery(body);
  if (!q) return err(400, "invalid_input", `query is required (1-${LIMITS.maxInputChars} chars)`);
  // the ablation boundary (TODO.sota/09): a runner-scored configuration
  // rides the body behind the admin credential. Failures are loud — a
  // runner must never mistake a rejected configuration for a measured one.
  const ablated = parseAblate(body, env.ADMIN_TOKEN, req.headers.get("x-admin-token"), STAGE_NAMES);
  if (!ablated.ok) return err(ablated.status, ablated.code, ablated.message);
  const ablate = ablated.config;

  // The declared context (TODO.ai-platform/02): the panel's opt-in chips.
  // A declared context makes the answer depend on MORE than the query, so
  // it bypasses both answer caches (read AND write) exactly as a
  // contextual (history-carrying) turn does.
  const declaredCtx = parseContext(body);

  // The draft act (TODO.ai-platform/04): the user asks the assistant to
  // PREPARE an act (the application prefill is the pilot) — never to
  // perform it. The answer depends on the conversation, the account's
  // live standing and the registry, never on the query alone, so a draft
  // ask bypasses both answer caches (read AND write) exactly as a
  // declared-context ask does.
  const draftAct = P().publisher.features?.drafts ? detectDraftIntent(q.query) : null;
  // The api_call draft (TODO.ai-platform/09): the operations deployment's
  // proposal grammar — one platform operation, bounded by the affordance
  // channel's machine facet (machine acts) or the preference family's
  // closed world (the operation directory). Same cache posture as the
  // prefill draft: the answer depends on the conversation and the
  // account's standing, never on the query alone.
  const apiCallIntent = !draftAct && P().publisher.features?.api_call_drafts ? detectApiCallIntent(q.query, declaredCtx) : null;

  const session = tier === "member" ? await sessionFrom(req, env as any) : null;
  // The Ommisa tier: no service session but a device-grant CLI's opaque
  // bearer → the OP's introspection answer admits a member-READ
  // credential (livedata.ts). No sessionRaw behind it, so the draft and
  // live-data lanes keep their honest "unsigned" refusals.
  const opMember = !session && tier === "member" ? await opTokenMember(env, opCfg(env), req) : null;
  const member: SessionClaims | null = session
    ?? (opMember
      ? {
          sub: opMember.sub,
          roles: [],
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
          via: "op-token",
          scope: opMember.scope,
        }
      : null);
  // resolved before the quota check: the effort choice prices the ask
  const effort = requestEffort(env, member, (body as any)?.effort);
  // the fast route floors GENERATION effort at low (a scoped or
  // definitional question needs no deep reasoning; the caller's
  // declared effort always wins). Quota keeps the declared weight —
  // the floor is a serving decision, not a billing one.
  const declaredEffort = (body as any)?.effort;
  const routeEffort = (route: "fast" | "deep") =>
    route === "fast" && !declaredEffort ? ("low" as const) : effort;

  // the owner-member law (2026-10-12): a member-owned API key draws
  // from HER credit cap — key traffic and web traffic share ONE daily
  // bucket (sub:<owner>), so a key can never multiply an allowance.
  // Ownerless service keys keep the per-key bucket.
  const memberKey = tier === "key" ? key?.owner_sub ?? null : null;
  const limit =
    memberKey ? num(env as any, "MEMBER_DAY_ASK", 300)
    : tier === "key" ? key!.day_limit
    : tier === "member" || member ? num(env as any, "MEMBER_DAY_ASK", 300)
    : num(env as any, "ANON_DAY_ASK", 20);
  const bucketId = memberKey ? `sub:${memberKey}` : tier === "key" ? `key:${key!.id}` : member ? `sub:${member.sub}` : clientIp(req);
  // the KEY'S OWN day_limit drives BOTH counters (asks and tokens) — the
  // owner's 2026-11-09 ruling: the serving cap is for USERS, not
  // operators; quota.ts derives tokens = asks × 2000, so an operator
  // key minted at day_limit 50000 carries a 100M-token day, while the
  // default user key stays at 4M
  const keyDayLimit = tier === "key" ? key?.day_limit : undefined;
  const quota = await checkQuota(env, "ask", bucketId, limit, effort === "low" ? 1 : 2);
  const creditPreview = creditEstimate({ effort, toolTurns: body?.multi_turn !== false ? 3 : 0, image: false });
  if (!quota.ok) {
    return err(429, "quota_exceeded", `Daily question limit reached (${quota.limit}). Try again tomorrow.`);
  }
  // the real allowance is the day's TOKENS (the 2026-09-29 shift): the
  // request cap above is the anti-abuse backstop, this is the budget
  const tokBudget = await tokenBudget(env, bucketId, keyDayLimit);
  // the credit preview (2026-10-11): what this ask will cost, shown in
  // the refusal when the day's credits are spent — effort + armed tool
  // turns + multimodality, one honest number
  if (tokBudget.used >= tokBudget.limit) {
    const cb = await creditBudget(env, bucketId, keyDayLimit);
    return err(429, "quota_exceeded", `Daily credits reached (${cb.credits_limit} credits, ${cb.credits_used} used). Try again tomorrow.`);
  }
  (quota as any).tokens_used = tokBudget.used;
  (quota as any).token_limit = tokBudget.limit;

  const hardCap = num(env as any, "ANON_DAY_HARD_CAP", 5000);
  if (tier === "anon" && quota.used > hardCap) {
    return err(503, "generation_disabled", "Generation is temporarily paused; search remains available.");
  }
  if ((await env.CACHE.get("sys:generation")) === "off") {
    return err(503, "generation_disabled", "Generation is temporarily paused; search remains available.");
  }

  // the agent's rounds, visible to the user as they happen: each step the
  // assistant takes before and during the answer streams as an event (the
  // owner's 2026-10-04 direction — the user must see the system-to-model
  // questioning sessions, not stare at a spinner)
  const agentSteps: string[] = [];
  // THE AGENT-MODE CHANNEL (the owner's directive: users see every call
  // as it runs): the streamed lane's SSE opens IMMEDIATELY — the channel
  // exists before the pipeline starts, and every step (and the answer
  // tokens) enqueues into it live. The json lane leaves it null and the
  // steps fall back to the agentSteps buffer for its single response.
  let live: { send: (ev: unknown) => void; close: () => void } | null = null;
  let liveResponse: Response | null = null;
  const mark = (step: string) => {
    if (live) live.send({ type: "agent", step });
    else agentSteps.push(step);
    console.log(`agent-step: ${step}`);
  };

  // THE STREAM-FIRST HOIST (the owner's directive: users see every call as
  // it runs): the SSE response returns NOW — before the vision step, the
  // understanding, the register bridge — so every agent step streams to
  // the user at the moment it runs, never replayed from a buffer. The json
  // lane leaves the channel null and the buffer still collects for its
  // single response.
  const wantsStream = body?.stream === true || (tier === "anon" && body?.stream !== false);
  if (wantsStream) {
    const encoder = new TextEncoder();
    let ctrl: ReadableStreamDefaultController<Uint8Array> | null = null;
    const sse = new ReadableStream({
      start(c) { ctrl = c; },
    });
    live = {
      send: (ev: unknown) => { try { ctrl!.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`)); } catch { /* the client went away */ } },
      close: () => { try { ctrl!.close(); } catch { /* closed */ } },
    };
    liveResponse = new Response(sse, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no", ...corsHeaders(req) } });
  }

  // Members get federated retrieval (OIML + ISO/IEC) merged into the same
  // pipeline via the service binding; rag-public never touches the
  // internal index itself, and generation/rerank stay in ONE pipeline.
  // The key-tier licensed federation (the LIVE_MEMBER_TOKEN retirement):
  // an API-key caller with a VALIDATED entitlement set rides the same
  // lane — the key is re-verified server-side by the internal worker and
  // the entitlement set is the licensed scope the hard cut honors.
  const service = env.INTERNAL_SERVICE;
  const fedAuth = {
    cookie: req.headers.get("cookie") ?? "",
    authorization: req.headers.get("authorization") ?? "",
  };
  const keyLicensed = tier === "key" && standardKeysFrom(body).size > 0;
  // Dataset scope + memory selection (MECE: the derivation lives in
  // ./requestScope; this path only wires it). A request that explicitly
  // disables every dataset is a user error.
  const scope = resolveRequestScope(body, member, { keyWithEntitlements: keyLicensed });
  if ("error" in scope) return err(400, "invalid_input", "datasets: at least one dataset must stay enabled");
  const { corpora, narrowed, isoOn } = scope;
  // The license entitlement set (TODO.external-refs/08): request-scoped,
  // validated against the profile's declared licensed list; the hard
  // retrieval scope it feeds is fail-closed (an unentitled ask — empty
  // set, the anon default — never sees licensed chunks, citation-level
  // metadata stays). It salts the answer cache with the effort segment
  // below.
  const standardKeys = entitlementScope(scope.standardKeys);
  // Personalized memory files (#171): member-scoped, selected per ask;
  // the note rides buildMessages as a trusted-user-facts preamble, and
  // the selections SALT the answer cache (requestScope.requestSalt).
  const [memNote, memoryUsed] = member && scope.memoryIds.length ? await memoryNote(env, member.sub, scope.memoryIds) : [null, []];
  const requestSaltStr = requestSalt(scope, memoryUsed);
  // per-request depth toggle (⚡ fast / 🧠 thorough): effort changes the
  // answer, so it salts the cache with the selections above
  const salt = requestSaltStr ? `${requestSaltStr}|effort:${effort}` : `effort:${effort}`;
  const federate = (member || keyLicensed) && service && isoOn
    ? (q2: string) => retrieveInternal(service, fedAuth, q2)
    : undefined;
  // The member's OWN documents federate beside the corpus (TODO.sota/20
  // slice 4): their lane, filtered by their sub inside the callback —
  // no unfiltered path exists. The lane hits carry the member's
  // citations ("Member document — <name>").
  const userDocs = member && env.USER_DOCS_INDEX
    ? (q2: string) => queryUserLane(cfModelRunner(env.AI), cfVectorIndex(env.USER_DOCS_INDEX), member.sub, q2, THRESHOLDS.userLaneK)
    : undefined;

  const ns = tier === "key" ? `k:${key!.id}` : member ? `m:${member.sub}` : "anon";
  const model = roleModel(env, member ? "member" : "anon");
  const prev = typeof body?.prev === "string" ? body.prev.slice(0, 800) : undefined;
  const rawHistory = Array.isArray(body?.history) ? body.history : [];
  const history = rawHistory
    .filter((h: any) => (h?.role === "user" || h?.role === "assistant") && typeof h?.content === "string" && h.content.trim())
    .slice(-24)
    .map((h: any) => ({ role: h.role, content: h.content.slice(0, 4000) }));
  const contextual = history.length > 0;
  // user-uploaded image: present-but-invalid is a boundary error (silent
  // drop would answer a DIFFERENT question than the one the user asked)
  const userImage = body?.image != null ? userImageDataUrl(body) : null;
  if (body?.image != null && !userImage) {
    return err(400, "invalid_image", "image must be a data URL (data:image/png|jpeg|webp|gif;base64,…) up to 6 MB");
  }
  // Tier-2 image reuse (TODO.new-era/8): stored attachments materialize
  // as the question's image. Explicit attachment_ids win (member-gated,
  // ownership-checked, at most one — the multimodal shape rule); with
  // none given, the conversation's most recent image re-attaches itself,
  // so "identify this" works turns after the upload.
  let storedImage: string | null = null;
  const attachIds: string[] = Array.isArray(body?.attachment_ids)
    ? body.attachment_ids.filter((x: unknown) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 2)
    : [];
  if (attachIds.length && env.DB && member) {
    for (const aid of attachIds) {
      const row = await env.DB.prepare("SELECT mime, r2_key FROM attachments WHERE id = ?1 AND sub = ?2").bind(aid, member.sub).first<{ mime: string; r2_key: string }>();
      if (!row) continue;
      try {
        const obj = await (env as any).CHAT_UPLOADS.get(row.r2_key);
        if (!obj) continue;
        const b64 = btoa(String.fromCharCode(...new Uint8Array(await obj.arrayBuffer())));
        storedImage = `data:${row.mime};base64,${b64}`;
        break; // the multimodal shape rule: one image per question
      } catch {
        /* the object's gone — ask without it */
      }
    }
  }
  const effectiveImage = userImage ?? storedImage;
  // STEP 1 — vision understanding (the certificate-photo flow): the
  // photograph's reading runs FIRST, before the question understanding —
  // the extracted manufacturer/model is what the question is ABOUT, and
  // the register bridge re-queries with it below. One vision call, its
  // step marked for the user as it runs.
  let nameplate: Awaited<ReturnType<typeof extractNameplate>> | null = null;
  if (effectiveImage && /certificate|certified|certification/i.test(q.query)) {
    mark("Reading the nameplate photograph");
    nameplate = await extractNameplate((env as any).AI, roleModel(env, "member"), effectiveImage).catch(() => null);
    if (nameplate?.manufacturer) {
      mark(`Nameplate read: ${nameplate.manufacturer}${nameplate.model ? ` ${nameplate.model}` : ""}`);
    }
  }

  // history compaction: turns beyond the budget slice are summarized into a
  // continuity block (below) instead of silently dropped
  const budget = num(env as any, "INPUT_TOKEN_BUDGET", LIMITS.inputTokenBudget);
  const { kept: keptHistory, overflow } = splitHistory(history, budget);
  const summary = overflow.length >= 2 ? ((await summarizeHistory(env, roleModel(env, "understand"), overflow)) ?? undefined) : undefined;
  let retrieved;
  // fresh (regenerate) skips the cache read; contextual follow-ups,
  // declared-context asks, draft asks and image asks skip the cache
  // entirely — the answer depends on the conversation / declared context
  // / image, not the query text alone. The fresh parse is answercache's
  // single freshRequested, honored at every answer-cache read below.
  const fresh = freshRequested(body);
  // multi-turn agent (2026-10-11): the tool loop is ON by default — the
  // model may chain tools; a caller opts OUT for the cheap single-pass
  // (and the credit estimate prices the difference)
  const multiTurn = body?.multi_turn !== false;
  // the corpus-generation stamp (KV sys:corpus_gen) namespaces both
  // answer caches; corpus surgery bumps it (scripts/invalidate_answer_
  // cache.py) and old-generation entries miss (oimlsmart/rag#72)
  const gen = await corpusGen(env.CACHE);
  const withImage = effectiveImage || storedImage;
  const registerBypass = registerBypassesCache(q.query);
  const cached = fresh || contextual || declaredCtx || draftAct || apiCallIntent || withImage || ablate || registerBypass ? null : await cacheGet(env, gen, ns, q.query, q.lang, salt);
  let probeTokensUsed = 0;

  // THE PIPELINE: one body, two deliveries. Every `return` inside is an
  // exit — for the streamed lane each exit converts to its live events
  // via `finish` (and null, meaning the SSE already carried everything);
  // for the json lane the same payload returns as the response.
  const pipeline = async (
    channel: { send: (ev: unknown) => void; close: () => void } | null,
    qq: { query: string; lang?: string },
  ): Promise<Response | null> => {
    // the channel is a parameter: effectively const inside, so every
    // guard on it narrows for the whole body
    const live = channel;
    // the streamed lane's graceful degradation: a serving failure reaches
    // the user as a line, never as a dropped stream
    const q = qq;
    const finishLine = (message: string) => {
      if (live) {
        live!.send({ type: "token", v: message });
        live!.send({ type: "done", model, query_hash: "", context_applied: NO_CONTEXT });
        live!.close();
        return null;
      }
      return err(503, "serving_busy", message);
    };
  const readAs = () =>
    understanding
      ? {
          intent: understanding.intent,
          doc: understanding.docidentifier,
          edition: understanding.edition ?? null,
          term: understanding.term,
          terms: (understanding.defined_terms ?? []).slice(0, 4),
          lang: q?.lang ?? null,
        }
      : undefined;

  if (cached) {
    telemetry(env, ctx, tier, "ask", null, true, (cached.value.answer ?? "").length, cached.value.query_hash, q.lang, "exact", telemetryMeta());
    // echo the context the CACHED answer was computed under — the payload
    // stores it (cacheable excludes declared-context answers, but a model
    // node named in the question binds WITHOUT a chip and its echo must
    // survive the cache, not silently flatten to "none")
    const cctx = cached.value.context_applied ?? NO_CONTEXT;
    if (live) {
      live!.send({ type: "citations", citations: cached.value.citations ?? [], quota, context_applied: cctx, ...(cached.value.source_quality ? { source_quality: cached.value.source_quality, confidence_note: cached.value.confidence_note ?? null, ...(cached.value.experimental_sources ? { experimental_sources: cached.value.experimental_sources } : {}), ...(cached.value.entailment ? { entailment: cached.value.entailment } : {}) } : {}) });
      live!.send({ type: "token", v: cached.value.answer ?? "" });
      live!.send({ type: "done", model: cached.value.model ?? model, query_hash: cached.value.query_hash, served_from: "cache", context_applied: cctx });
      live!.close();
      return null;
    }
    return json({ ...cached.value, cached: true, quota, context_applied: cctx });
  }

  // warm the folded-query embedding concurrently with understanding —
  // retrieval reuses it when the understanding leaves the query as-is
  const warmQuery = retrievalQuery(q.query, prev);
  const warmEmbed = embedWarm(env, warmQuery);
  // cross-turn entity memory: resolved entities for this conversation
  // (present when the client passes conversation_id) make pronoun
  // follow-ups O(1) — "it / the 2017 one" resolve against the map
  const conversationId = typeof body?.conversation_id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.conversation_id) ? body.conversation_id : null;

  // Tier-2 continuation: no new image, but the conversation carries one —
  // its most recent stored image re-attaches to this question. The query
  // scopes by the CONVERSATION'S OWNER (the messages table carries no
  // sub; ownership rides the conversation row) and the whole resolution
  // fails open: an optional feature never takes the ask down.
  try {
    if (!effectiveImage && !attachIds.length && conversationId && env.DB && member) {
      const prior = await env.DB.prepare(
        "SELECT m.attachment_id AS aid, a.mime, a.r2_key FROM messages m JOIN attachments a ON a.id = m.attachment_id JOIN conversations c ON c.id = m.conversation_id AND c.sub = ?2 WHERE m.conversation_id = ?1 AND m.role = 'user' AND m.attachment_id IS NOT NULL ORDER BY m.created_at DESC LIMIT 1",
      ).bind(conversationId, member.sub).first<{ aid: string; mime: string; r2_key: string }>();
      if (prior) {
          const obj = await (env as any).CHAT_UPLOADS.get(prior.r2_key);
          if (obj) {
            const bytes = new Uint8Array(await obj.arrayBuffer());
            let bin = "";
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            storedImage = `data:${prior.mime};base64,${btoa(bin)}`;
          }
      }
    }
  } catch {
    /* the reuse path is optional — the ask answers without the image */
  }

let convEntities: Array<{ entity: string; kind: string }> = [];
  if (conversationId) {
    try {
      const rows = await env.DB.prepare("SELECT entity, kind FROM conversation_entities WHERE conversation_id = ?1 LIMIT 12").bind(conversationId).all();
      convEntities = (rows.results ?? []) as any;
      if (convEntities.length) console.log("entity map:", convEntities.length, "entries");
    } catch {
      /* memory is additive */
    }
  }
  // ── fast path: standalone (non-contextual) near-duplicate of a recently
  // answered question — serve from the semantic cache WITHOUT paying the
  // understanding call. Contextual turns and declared-context asks never
  // take this path (they always run understanding + live retrieval);
  // fresh already bypassed the exact cache above and bypasses this one.
  let understanding: any = null;
  // the loose redirect-offer family's gate (refusal.ts): knowledge-seek
  // questions only, uncited answers only — a conversational turn's
  // scope vocabulary is the answer itself. "Cited" is the ANSWER TEXT
  // carrying citation markers, NEVER the prompt's hit count: retrieval
  // always returns passages (the model just declines to cite them on a
  // refusal) — gating on usedHits left every refusal "cited" and the
  // wall dark through three deploys (2026-10-11)
  const answerCites = (t: string) => /\[[^\]]+\]/.test(t);
  const refusalScope = (cited: boolean, offerLed = false) => ({ cited, conversational: conversationalLane(understanding?.intent, !!platformQuestion?.knowledge, declaredCtx?.kind), ...(offerLed ? { offerLed: true } : {}) });
  // a query naming a model node (/req/…, /term/…) is node-SCOPED: its
  // ── Option C: optimistic parallel retrieval ──
  // The dense lane (folded-query embed + unfiltered Vectorize query) runs
  // CONCURRENTLY with understanding instead of after it — the serial
  // understand→retrieve chain collapses to max(understand, dense). The
  // warm embedding IS the folded-query vector retrieve() would compute,
  // and the query is issued with retrieve's exact parameters (topK,
  // no filter), so when understanding emits no filter the optimistic
  // results replace the primary dense query bit-for-bit; with a filter
  // they union in as discounted candidates covering filter misses.
  let optimisticVec: number[] | null = null;
  let optimisticHits: Hit[] = [];
  const t0 = Date.now();
  if (!cached) {
    const understandingP = understandQuery(portModelRunner(env), roleModel(env, "understand"), q.query, history, convEntities);
    try {
      optimisticVec = (await warmEmbed) ?? null;
      if (optimisticVec) {
        const ores = await env.VECTORIZE.query(optimisticVec, { topK: LIMITS.retrieveK, returnMetadata: "all" });
        optimisticHits = (ores.matches ?? []).map((m: any) => ({
          id: m.id, score: m.score, metadata: m.metadata, text: (m.metadata?.chunk_text ?? ""),
        })) as Hit[];
      }
    } catch {
      // optimistic path is additive; retrieve() runs its own dense lane
    }
    understanding = await understandingP;
    stageTiming.understand = Date.now() - t0;
    console.log("stage: understand+optimistic", Date.now() - t0, "ms");
  }
  // ── The declared context's document scope (TODO.ai-platform/02) ──
  // The entity/document chip's corpus reference pins retrieval to that
  // publication FAMILY by writing the same understanding fields a named
  // document in the query would — the whole doc-scoped machinery (the
  // Vectorize filter, the family boost, the typed pin, the grade skip)
  // keys off them. A document named IN THE QUESTION wins over the chip:
  // the context informs, it never overrides the user's explicit words —
  // and context_applied's note says which way it went, never silently.
  // "Named" is read from the question TEXT (namedDocumentIn), never from
  // understand's extraction alone: the LLM also fires on domain priors
  // ("maximum permissible errors" → R 76 with no document named — an
  // inference must never steal the user's explicit chip) and can miss a
  // naming the text plainly carries (the win must not depend on that
  // flake either).
  const docScope = declaredCtx && declaredCtx.kind !== "account" ? await resolveDocScope(env, declaredCtx) : null;
  const named = declaredCtx && declaredCtx.kind !== "account" ? namedDocumentIn(q.query) : null;
  let ctxApplied;
  let declaredScoped = false;
  if (!declaredCtx) {
    ctxApplied = NO_CONTEXT;
    // chip-less but the question TEXT names a publication: the same
    // deterministic naming the chip path uses must scope retrieval here
    // too — leaving it to the understanding model's extraction made
    // "What is OIML D 29?" a coin flip (nodoc → unscoped pool loses D 29
    // to R 29 and D-family neighbors; doc#29 → scoped pool answers). The
    // text is the user's own words; the LLM understanding augments but
    // never gates an explicit naming.
    const bare = understanding?.process_intent ? null : namedDocumentIn(q.query);
    if (bare && understanding?.doc_number !== bare.doc_number) {
      understanding = {
        ...(understanding ?? syntheticUnderstanding(bare)),
        docidentifier: bare.label,
        doc_number: bare.doc_number,
        edition: bare.edition ?? understanding?.edition ?? null,
      };
      console.log("question names", bare.label, "— scoping retrieval from the text");
    }
  } else if (declaredCtx.kind === "account") {
    // Provisional echo (TODO.ai-platform/03): the live read's outcome
    // refines it after the conversational branch — a conversational turn
    // never reads the account. The account context NEVER scopes corpus
    // retrieval (scoped_to stays null; the corpus answers the regulatory
    // half, the records answer the account half).
    ctxApplied = appliedContext(declaredCtx, null);
  } else if (docScope && (!named || named.doc_number === docScope.doc_number)) {
    // the chip scopes; a same-family document named in the question
    // agrees with it. An understand extraction the text does not name is
    // an inference — the chip overrides it.
    if (understanding?.doc_number && understanding.doc_number !== docScope.doc_number) {
      console.log("context scope: understand's doc#" + understanding.doc_number, "is inferred, not named in the question — the declared", docScope.label, "scopes");
    }
    understanding = {
      ...(understanding ?? syntheticUnderstanding(docScope)),
      docidentifier: docScope.label,
      doc_number: docScope.doc_number,
      edition: docScope.edition ?? understanding?.edition ?? null,
    };
    ctxApplied = appliedContext(declaredCtx, docScope);
    declaredScoped = true;
    console.log("context scope:", docScope.label, `(${declaredCtx.kind})`);
  } else if (docScope && named) {
    // the question names a DIFFERENT publication — the user's explicit
    // words win over the chip, and retrieval follows the named document.
    // When understand extracted the same document its fields stay (they
    // can carry a phrased edition pin the text parse does not read).
    if (understanding?.doc_number !== named.doc_number) {
      understanding = {
        ...(understanding ?? syntheticUnderstanding(named)),
        docidentifier: named.label,
        doc_number: named.doc_number,
        edition: named.edition ?? null,
      };
    }
    ctxApplied = appliedContext(declaredCtx, null, "question-document-wins");
    console.log("context scope: the question names", named.label, "— it wins over the declared", docScope.label);
  } else if (declaredCtx.doc) {
    ctxApplied = appliedContext(declaredCtx, null, "document-not-in-corpus");
    console.log("context scope:", declaredCtx.doc, "not in the corpus — the general corpus answers");
  } else {
    ctxApplied = appliedContext(declaredCtx, null);
  }
  if (conversationId && understanding) {
    const now = Date.now();
    const ents: Array<[string, string]> = [];
    if (understanding.docidentifier) ents.push([understanding.docidentifier, "document"]);
    for (const t of understanding.defined_terms) ents.push([t, "term"]);
    if (ents.length) {
      const upsert = (e: string, k: string) => env.DB.prepare("INSERT OR REPLACE INTO conversation_entities (conversation_id, entity, kind, ts) VALUES (?1, ?2, ?3, ?4)").bind(conversationId, e, k, now).run();
      ctx.waitUntil(Promise.allSettled(ents.map(([e, k]) => upsert(e, k))));
    }
  }
  console.log("understand:", understanding?.intent ?? "null", understanding?.doc_number ? `doc#${understanding.doc_number}${understanding.edition ? "@" + understanding.edition : ""}` : "nodoc", "|", q.query.slice(0, 50));
  const graphDocNumbers = await graphExpand(env, understanding);
  const eNote = await editionNote(env, understanding);
  // the certificate register as a database (TODO.new-era/6): a
  // register-shaped question queries the D1 table directly and the rows
  // join the prompt as an authoritative note — exact matches, never a
  // similarity guess about certification standing
  let register = await searchRegister(env.DB, q.query);
  // the nameplate bridge's register leg (the VISION leg ran first — see
  // the nameplate extraction before the understanding): the photograph's
  // own reading is authoritative over the text lane's tokens ("this",
  // "have" — stopwords that can match an unrelated holder)
  if (nameplate?.manufacturer) {
    mark(`certificates.search — ${nameplate.manufacturer}${nameplate.model ? ` ${nameplate.model}` : ""}`.slice(0, 140));
    const bridged = await searchRegister(env.DB, nameplateRegisterQuery(nameplate, q.query), true);
    if (bridged?.rows?.length) {
      register = bridged;
      console.log("nameplate-bridge:", nameplate.manufacturer, nameplate.model ?? "", "→", bridged.rows.length, "register rows");
    }
  }
  console.log("register-search:", JSON.stringify({ shaped: !!register, tokens: register?.tokens ?? null, rows: register?.rows?.length ?? null, first: register?.rows?.[0]?.num ?? null }));
  function queryFamilyForAggregate(query: string): string | null {
    return queryFamily(query);
  }
  // the AGGREGATE register intent (TODO 2026-10-11): count/latest
  // questions are answered by deterministic computation — the numbers
  // ride as an authoritative note AND a typed block the UI renders
  let registerBlock: any = null;
  let aggregateNoteText: string | undefined;
  const aggIntent = registerAggregateIntent(q.query);
  if (aggIntent) {
    const fam = queryFamilyForAggregate(q.query);
    if (fam) {
      const agg = await registerAggregate(env.DB, fam);
      if (agg) {
        // DETERMINISTIC ANSWER (the verdict engine's law applied to the
        // register): a count/latest question is computed data — the
        // model never enters the loop, so its scope training can never
        // refuse a computed fact. The prose mirrors the note; the block
        // carries the same numbers for the UI.
        const latestLine = agg.latest
          ? `The latest certificate in the snapshot is ${agg.latest.num} — holder ${agg.latest.holder}, model "${agg.latest.model}"${agg.latest.year ? `, issued ${agg.latest.year}` : ""}, status ${agg.latest.status}.`
          : "No certificate rows are present in the snapshot.";
        const linkLine = agg.latest?.pdf_key
          ? `\n\n[The latest certificate's document](${`/cert-pdf/${agg.latest.pdf_key}`}) is on file.`
          : "";
        // the series letter comes from the data (the certificate numbers
        // carry it: "R60/…") — the register's families are Recommendations
        const series = agg.latest?.num?.match(/^[A-Za-z]+/)?.[0] ?? "R";
        const answer = aggIntent === "count"
          ? `The ${P().publisher.name} ${series} ${agg.family} family holds **${agg.count} certificate${agg.count === 1 ? "" : "s"}** in the ${P().publisher.name}-CS register snapshot (${agg.valid} valid${agg.suspended ? `, ${agg.suspended} suspended` : ""}).\n\nCertificates are issued per recommendation family — the register carries no edition dimension, so the 2021 you named does not narrow the count. The register is a snapshot rather than live certification status.`
          : `${latestLine}${linkLine}\n\nCertificates are issued per recommendation family — the register carries no edition dimension. The register is a snapshot rather than live certification status.`;
        const block = aggregateBlock(agg);
        registerBlock = block;
        aggregateNoteText = aggregateNote(agg);
        const queryHash = await sha256Hex(q.query);
        telemetry(env, ctx, tier, "ask", model, true, answer!.length, queryHash, q.lang, undefined, telemetryMeta());
        const tq = await chargeAnswerTokens(env, bucketId, undefined, q.query.length, answer!.length, keyDayLimit);
        const payload = {
          answer,
          citations: [{ docidentifier: `${P().publisher.name}-CS certificate register (family ${agg.family})`, corpus: "register" }],
          model,
          query_hash: queryHash,
          follow_ups: [] as string[],
          blocks: [block],
          context_applied: NO_CONTEXT,
          read: readAs(),
          ...(ablate ? { ablate } : {}),
          quota: { ...quota, ...tq, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview },
        };
        if (live) {
          live!.send({ type: "citations", citations: payload.citations, quota: payload.quota, context_applied: NO_CONTEXT });
          live!.send({ type: "token", v: answer });
          live!.send({ type: "done", model, query_hash: queryHash, blocks: [block], follow_ups: [], context_applied: NO_CONTEXT, read: readAs() });
          live!.send({ type: "quota", quota: payload.quota });
          live!.close();
          return null;
        }
        return json(payload);
      }
    }
  }
  const regNote = aggregateNoteText
    ?? (register ? [registerNote(register.rows), certificateLinks(register.rows)].filter(Boolean).join("\n") : undefined);
  // The operations catalog lane belongs to a deployment that serves the
  // API plane: it runs only where the profile's datasets name a platform
  // corpus (the operations origin). The same engine serves the public
  // origin, whose datasets name none — there the lane's AUTHORITATIVE
  // note and its citable operation passages must never enter the prompt
  // (observed 2026-12-04, the moment the lane's rows returned to D1: the
  // public origin began answering platform-operation questions).
  const platformCorpora = platformCorporaOf(DATASETS());
  const ops = platformCorpora.length
    ? await operationsLane(env.DB, q.query)
    : { matched: [] as OperationsLane["matched"] };
  // The register lane owns the answer surface when it holds rows — the
  // aggregate path's philosophy (the note answers the structure, the
  // model narrates) extended to the standing lane. Measured 2026-10-28:
  // one note among fifteen system notes loses to the retrieval volume —
  // 11/14 standing probes answered the corpus-refusal template WITH the
  // note in the prompt (the photo path already knew this: its
  // refusal-rescue at the answer gates exists for exactly this shape).
  // The passage pool narrows to the certificate plane's own chunks (the
  // register's digitalized documents, metadata cert_holder); when the
  // dense lane missed them the note alone carries the answer — it says
  // so itself.
  const registerOwns = !!register?.rows?.length;
  const registerCitation = registerOwns
    ? [{ docidentifier: `${P().publisher.name}-CS certificate register`, corpus: "register" }]
    : [];
  const escalationCitation = () =>
    escalatedDoc
      ? [{ docidentifier: `${escalatedDoc.docidentifier} (the complete publication)`, corpus: "escalated" }]
      : [];

  // A platform-knowledge question the understanding step filed as
  // "conversational" takes the knowledge route instead (./operations
  // platformKnowledgeQuestion): on the operations origin the assistant's
  // identity is "you answer questions about the platform's API
  // operations", so a question about the PLATFORM reads to the
  // classifier as one about the SERVICE — measured 2026-12-04: the
  // deploy smoke's "Which platform operation updates an entity record?"
  // classified conversational in 5 of 12 draws and answered 1/6 from
  // the identity prompt, no retrieval. The deterministic operations
  // lane matching an operation BY NAME is the evidence the indexed
  // material answers it; the matched operation rides the pool as a
  // citable passage either way. Everything else keeps the classifier's
  // verdict — this is a narrow yield, not a second classifier.
  const platformQuestion = understanding?.intent === "conversational"
    ? platformKnowledgeQuestion(q.query, ops, [], DATASETS())
    : { knowledge: false, corpora: platformCorpora };
  // the refusal scope and the read echo report the route the turn
  // actually took. A DECLARED ACCOUNT CHIP vetoes the conversational lane
  // (engine 0.2.209): "Where is my application?" classified conversational
  // in 1 of 6 draws (2026-12-15, live on production), the early return
  // predates the account block, and the answer shipped with
  // `context_applied.kind = "none"` — the sign-in note lost, the chip the
  // user pointed at in the UI silently dropped. The declared context is a
  // HARD scope that outranks the routing opinion — the same law as the
  // seal's (the chip keeps its dense filter even when the classifier emits
  // process_intent): an account-shaped turn is never small talk.
  const conversational = conversationalLane(understanding?.intent, !!platformQuestion.knowledge, declaredCtx?.kind);

  // Conversational route, decided by query UNDERSTANDING (any language, any
  // phrasing) — not string matching. No retrieval: nothing in the corpus
  // answers "who are you". The model speaks for itself from the service
  // facts in identityNote (composed from the DATASETS catalog). A declared
  // context is honestly NOT applied here (nothing grounds a conversational
  // turn) — the echo reports none.
  if (conversational) {
    const queryHash = await sha256Hex(q.query);
    const messages = [
      { role: "system", content: identityNote(!!member) },
      ...(summary ? [{ role: "system", content: `Earlier in this conversation (summarized for continuity):\n${summary}` }] : []),
      ...keptHistory.slice(-6),
      { role: "user", content: q.query },
    ];
    if (live) {
      // the reading arrives first — a conversational turn is still a reading
      if (readAs()) live!.send({ type: "read", read: readAs() });
      live!.send({ type: "citations", citations: [], context_applied: NO_CONTEXT, quota, });
      const stats: { usage?: unknown } = {};
      let full = "";
      const stream = await generateStream(env, model, messages, effort);
      try {
        if (stream) {
          for await (const tok of sseTokens(stream, stats)) {
            full += tok;
            live!.send({ type: "token", v: tok });
          }
        } else {
          live!.send({ type: "token", v: "The generation model is unavailable; please retry." });
        }
      } catch {
        // stream ended prematurely — deliver what we have
      }
      const tq = await chargeAnswerTokens(env, bucketId, stats, messageChars(messages!), full.length, probeTokensUsed, keyDayLimit);
      live!.send({ type: "quota", quota: { ...quota, ...tq, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
      live!.send({ type: "done", model, query_hash: queryHash, context_applied: NO_CONTEXT, read: readAs() });
      telemetry(env, ctx, tier, "ask", model, true, full.length, queryHash, q.lang, undefined, telemetryMeta());
      live!.close();
      return null;
    }
    let answer = await generateOnce(env, model, messages, effort);
    if (answer === null) answer = await generateOnce(env, roleModel(env, "fallback"), messages, effort);
    if (answer === null) {
      telemetry(env, ctx, tier, "ask", model, false, 0, queryHash, q.lang, undefined, telemetryMeta());
      return err(502, "generation_failed", "The generation model is unavailable; please retry.");
    }
    telemetry(env, ctx, tier, "ask", model, true, answer!.length, queryHash, q.lang, undefined, telemetryMeta());
    return json({ answer, citations: [], model, query_hash: queryHash, follow_ups: [], context_applied: NO_CONTEXT, read: readAs(), quota, });
  }

  // ── The draft act (TODO.ai-platform/04) — the assistant PREPARES, the
  // user commits in the platform's real UI. Branched after the
  // conversational route (a draft ask is not one) and before retrieval
  // (the draft grounds in the conversation + the registry anchor, not
  // the corpus passages). THE SERVICE NEVER WRITES: the only credential
  // in play is the read-scoped delegation (the RFC 8693 exchange, the
  // same one the "my account" reads ride), and it only ever feeds the
  // ROLE check — the refusal speaks the platform's own vocabulary. The
  // draft rides the response's `draft` field to the panel, which hands
  // it to the platform's real form; the commit is the user's own click.
  if (draftAct) {
    const draftCtxApplied = declaredCtx ? appliedContext(declaredCtx, null) : NO_CONTEXT;
    const queryHash = await sha256Hex(q.query);
    // The delegation's honest states, computed exactly as the live-data
    // path computes them (livedata.ts): the member's session → the
    // exchange → the read-scoped token whose roles the draft reads.
    const liveCfg = liveDataConfig(env);
    const sessionRaw = rawSessionToken(req);
    let delegation;
    if (!member || !sessionRaw) delegation = { status: "unsigned" as const };
    else if (!liveCfg) delegation = { status: "not_configured" as const };
    else {
      const exchanged = await liveTokenFor(env, sessionRaw, member);
      delegation = exchanged.ok
        ? { status: "ok" as const, token: exchanged.token }
        : { status: exchanged.reason };
    }
    const verdict = await prepareDraft(env, {
      act: draftAct,
      query: q.query,
      history: keptHistory,
      member,
      delegation,
      platformClientId: liveCfg?.platformClientId,
      model: roleModel(env, "understand"),
    });
    console.log("draft act:", draftAct, "→", verdict.status === "draft" ? `draft (${Object.keys(verdict.draft.fields).length} fields)` : `refused (${verdict.reason})`);
    const citations = verdict.citation ? [{ ...verdict.citation, corpus: P().publisher.id }] : [];
    const draftPayload = verdict.status === "draft" ? verdict.draft : undefined;
    telemetry(env, ctx, tier, "ask", model, true, verdict.answer!.length, queryHash, q.lang, undefined, telemetryMeta());
    if (live) {
      if (readAs()) live!.send({ type: "read", read: readAs() });
      live!.send({ type: "citations", citations, context_applied: draftCtxApplied, ...(draftPayload ? { draft: draftPayload } : {}), quota, });
      live!.send({ type: "token", v: verdict.answer });
      live!.send({ type: "done", model, query_hash: queryHash, context_applied: draftCtxApplied, read: readAs(), ...(ablate ? { ablate } : {}) });
      live!.close();
      return null;
    }
    const tq = await chargeAnswerTokens(env, bucketId, undefined, q.query.length, verdict.answer!.length, keyDayLimit);
    return json({ answer: verdict.answer, citations, model, query_hash: queryHash, follow_ups: [], context_applied: draftCtxApplied, read: readAs(), ...(draftPayload ? { draft: draftPayload } : {}), ...(ablate ? { ablate } : {}), quota: { ...quota, ...tq, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
  }

  // ── The api_call draft (TODO.ai-platform/09) — the operations
  // assistant's proposal grammar (apicalls.ts): one platform operation,
  // prepared as a draft, bounded by the affordance channel's machine
  // facet or the preference family's closed world. THE SERVICE NEVER
  // WRITES here either: the draft rides the response's `draft` field;
  // the panel pre-flights it against the platform's specification and
  // the platform's own gates judge the execution. Branched where the
  // prefill draft branches — the draft grounds in the conversation +
  // the operation directory, not the corpus passages.
  if (apiCallIntent) {
    const callCtxApplied = declaredCtx ? appliedContext(declaredCtx, null) : NO_CONTEXT;
    const queryHash = await sha256Hex(q.query);
    const verdict = await prepareApiCall(env, {
      intent: apiCallIntent,
      query: q.query,
      history: keptHistory,
      member,
      declared: declaredCtx,
      model: roleModel(env, "acts"),
    });
    console.log("api_call draft:", apiCallIntent, "→", verdict.status === "draft" ? `draft (${verdict.draft.call.method} ${verdict.draft.call.path})` : `refused (${verdict.reason})`);
    const draftPayload = verdict.status === "draft" ? verdict.draft : undefined;
    telemetry(env, ctx, tier, "ask", model, true, verdict.answer!.length, queryHash, q.lang, undefined, telemetryMeta());
    if (live) {
      if (readAs()) live!.send({ type: "read", read: readAs() });
      live!.send({ type: "citations", citations: [], context_applied: callCtxApplied, ...(draftPayload ? { draft: draftPayload } : {}), quota, });
      live!.send({ type: "token", v: verdict.answer });
      live!.send({ type: "done", model, query_hash: queryHash, context_applied: callCtxApplied, read: readAs(), ...(ablate ? { ablate } : {}) });
      live!.close();
      return null;
    }
    const tq = await chargeAnswerTokens(env, bucketId, undefined, q.query.length, verdict.answer!.length, keyDayLimit);
    return json({ answer: verdict.answer, citations: [], model, query_hash: queryHash, follow_ups: [], context_applied: callCtxApplied, read: readAs(), ...(draftPayload ? { draft: draftPayload } : {}), ...(ablate ? { ablate } : {}), quota: { ...quota, ...tq, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
  }

  // (declared before the retrieval try: the account block, the refusal
  // gate, the prompt and the response all read them)
  let liveRecords: LiveRecord[] | undefined;
  // set by the contract check when the answer presents a served table's
  // data without its reference and the corrected retry still omitted the
  // token — the worker then attaches the table block itself
  let accountNote: string | undefined;
  // ── The model plane's node binding (TODO.ai-platform/05) ──
  // "this requirement" on a model surface grounds in the model NODE
  // itself (its constraint, its provenance, its tests): the declared
  // entity label leads with the canonical node id (the platform's
  // publish contract); a question may name one too. The standard comes
  // from the DECLARED or question-NAMED publication only — understand's
  // LLM extraction is an inference and never narrows the bind (the
  // wave-02 lesson); scope-less binds hold only when the node id is
  // unambiguous across the indexed standards.
  const modelDocHint = named ?? docScope ?? namedDocumentIn(q.query);
  const boundModel = P().publisher.features?.model_plane
    ? (await bindModelNode(env, {
        label: declaredCtx?.label,
        query: q.query,
        standard: standardForDocNumber(modelDocHint?.doc_number),
        standardKeys,
      })) ?? (await bindConstraintByQuantities(env, q.query, standardKeys))
    : null;
  if (boundModel) {
    ctxApplied = { ...ctxApplied, model: modelEcho(boundModel) };
    console.log("model plane: bound", boundModel.node_id, `[${boundModel.standard}]`, boundModel.clause?.urn ?? "no-clause", boundModel.gated ? "(gated: license)" : "");
  }
  // A GATED binding (licensed package, unentitled caller) keeps its
  // citation + echo — metadata the honesty posture keeps — and withholds
  // the grounding block and the verdict engine: no licensed machine
  // content enters the prompt by the binding lane either.
  const modelNote = boundModel && !boundModel.gated ? modelGroundingBlock(boundModel) : undefined;
  // ── the verdict engine (TODO.era3/01) ──
  // the worker EXECUTES the bound node's machine checks against the
  // question's stated values; the model narrates the computed verdict
  // and the verdict BLOCK is server-built — data, never generated prose
  // The member's own imported values are the STATED STATE for their
  // checks (TODO.sota/20: "compare my recorded errors against R 60
  // Table 4"): fetched directly (the verdict paths precede retrieval),
  // composed once, and fed to BOTH the machine evaluation and the note
  // channel. Member-gated, ready documents only.
  const memberDocs = member && !ablate?.noVerdict ? await memberDocFields(cfStore(env.DB), member.sub).catch(() => []) : [];
  const memberFieldsText = memberDocs.length ? fieldsAsText(memberDocs) : "";
  const statedText = memberFieldsText ? `${q.query}\n${memberFieldsText}` : q.query;
  const memberDocNote = memberDocs.length
    ? `MEMBER DOCUMENT DATA — these are the QUESTION-ASKER'S OWN recorded values from their imported documents; treat them as the stated state for any conformance check, and cite the document name when you use them:\n${memberFieldsText}`
    : undefined;
  let machineVerdict = boundModel && !boundModel.gated && !ablate?.noVerdict ? machineEvaluate(boundModel.content, statedText) : null;
  if (machineVerdict === null && boundModel && !boundModel.gated) {
    // unit semantics (TODO.sota/04): the stated values' units reach the
    // units register for their dimensions; a comparison mixing
    // dimensions voids with the reason instead of answering a number
    try {
      const unitTokens = [...new Set(Object.values(extractParamsWithUnits(q.query, symbolsIn(extractChecks(boundModel.content))).units).map((u) => u.toLowerCase()))];
      if (unitTokens.length) {
        const marks = unitTokens.map(() => "?").join(",");
        // the register keys symbols in the symbols JSON (ascii/unicode),
        // not in `short` (full names) — D1's json_extract reads them
        const rows = await env.DB.prepare(
          `SELECT lower(coalesce(json_extract(symbols, '$.ascii'), json_extract(symbols, '$.unicode'))) AS sym, dimension_ascii FROM units_db WHERE lower(coalesce(json_extract(symbols, '$.ascii'), json_extract(symbols, '$.unicode'))) IN (${marks})`,
        )
          .bind(...unitTokens).all().catch(() => ({ results: [] }));
        const dimensions: Record<string, string> = {};
        for (const r of (rows.results ?? []) as any[]) dimensions[String(r.sym)] = String(r.dimension_ascii ?? "");
        machineVerdict = machineEvaluate(boundModel.content, q.query, { dimensions });
      }
    } catch {
      // the plain evaluation above already ran; nothing to salvage
    }
  }
  const machineNote = machineVerdict && boundModel ? verdictNote(machineVerdict, boundModel) : undefined;
  // ── condition-set membership (konneal/engine#90): the test-method
  // packages' severity menus as machine-verifiable membership. Fires
  // when no explicit node binding ran and the question states
  // quantities alongside severity vocabulary; the candidate sets come
  // from the model node store (kind condition_set), license-gated like
  // every model lane.
  // the model lanes' node store read: the doc hint joins the STANDARD id
  // (iec-60068-2-78 carries the part; oiml-r60 does not) — when the hint
  // names a part of a part-less package ("R 60-1"), retry on the stem
  const modelNodeRows = async (kind: string, docNum: string | undefined) => {
    const attempt = (num: string | undefined) => {
      const sql = num
        ? `SELECT standard, node_id, content FROM model_nodes WHERE kind = '${kind}' AND standard LIKE '%' || ?1`
        : `SELECT standard, node_id, content FROM model_nodes WHERE kind = '${kind}'`;
      return num ? env.DB.prepare(sql).bind(num) : env.DB.prepare(sql);
    };
    let rows = await attempt(docNum).all().catch(() => ({ results: [] }));
    if (!(rows.results ?? []).length && docNum && docNum.includes("-")) {
      rows = await attempt(docNum.replace(/-\d+$/, "")).all().catch(() => ({ results: [] }));
    }
    return rows;
  };
  let conditionVerdict: ConditionVerdict | null = null;
  let conditionStandard: string | null = null;
  if (!machineVerdict && !boundModel && !ablate?.noVerdict && P().publisher.features?.model_plane) {
    const ql = q.query.toLowerCase();
    const severityWord = /\b(severity|test|valid|tolerance|condition|within)\b/.test(ql);
    const stated = quantitiesIn(statedText);
    if (severityWord && Object.keys(stated).length >= 1) {
      const docNum = modelDocHint?.doc_number;
      // the doc number joins the STANDARD id (iec-60068-2-78), which is
      // the doc number prefixed with the package-family prefix
      const rows = await modelNodeRows("condition_set", docNum);
      const candidates = (rows.results ?? []).filter((r: any) => {
        const entry = licensedEntryForPackage(String(r.standard));
        return !entry || (standardKeys?.has(entry.key) ?? false);
      });
      const v = evaluateConditionSets(
        candidates.map((r: any) => ({ node_id: String(r.node_id), content: JSON.parse(String(r.content ?? "{}")) })),
        q.query,
      );
      if (v) {
        conditionVerdict = v;
        conditionStandard = String((rows.results?.[0] as any)?.standard ?? "");
      }
    }
  }
  const conditionNote = conditionVerdict && conditionStandard
    ? `${conditionVerdict.note} (computed from the ${conditionStandard} condition sets — machine evaluation, cite the package's clause.)`
    : undefined;
  const verdictBlock = machineVerdict
    ? {
        unit_id: boundModel!.node_id,
        type: "verdict",
        docidentifier: `${P().publisher.name} model (${boundModel!.standard})`,
        payload: {
          verdict: machineVerdict.verdict,
          on_violation: machineVerdict.on_violation,
          violation_meaning: machineVerdict.violation_meaning,
          missing: machineVerdict.missing,
          checks: machineVerdict.checks,
        },
      }
    : null;
  if (machineVerdict) console.log("verdict engine:", boundModel!.node_id, "→", machineVerdict.verdict.toUpperCase(), machineVerdict.missing.length ? `(missing ${machineVerdict.missing.join(",")})` : "");
  const conditionBlock = conditionVerdict
    ? {
        unit_id: conditionVerdict.matched[0] ?? conditionVerdict.nearest!.node_id,
        type: "verdict",
        docidentifier: `${P().publisher.name} model (${conditionStandard})`,
        payload: {
          verdict: conditionVerdict.verdict,
          missing: [],
          checks: conditionVerdict.checks.map((c) => ({
            expression: `${c.quantity_kind} within ${c.band}`,
            values: { stated: c.stated },
            result: c.in_band,
          })),
          ...(conditionVerdict.nearest
            ? { nearest: conditionVerdict.nearest }
            : { matched: conditionVerdict.matched }),
        },
      }
    : null;
  if (conditionVerdict) console.log("condition engine:", conditionVerdict.matched.join("|") || conditionVerdict.nearest!.node_id, "→", conditionVerdict.verdict.toUpperCase());
  // ── table-payload aggregation (konneal/engine#91): count / min / max
  // / interval lookup over the typed table nodes — deterministic
  // arithmetic where the answer IS the table's content. Fires when no
  // node binding, machine verdict or condition verdict ran; the
  // candidates are license-gated like every model lane.
  let aggregationVerdict: AggregationVerdict | null = null;
  let aggregationStandard: string | null = null;
  if (!machineVerdict && !boundModel && !conditionVerdict && P().publisher.features?.model_plane) {
    const docNum = modelDocHint?.doc_number;
    const rows = await modelNodeRows("table", docNum);
    const candidates = (rows.results ?? []).filter((r: any) => {
      const entry = licensedEntryForPackage(String(r.standard));
      return !entry || (standardKeys?.has(entry.key) ?? false);
    });
    const v = evaluateAggregation(
      candidates.map((r: any) => ({ node_id: String(r.node_id), content: JSON.parse(String(r.content ?? "{}")) })),
      q.query,
    );
    if (v) {
      aggregationVerdict = v;
      aggregationStandard = String((rows.results?.[0] as any)?.standard ?? "");
    }
  }
  const aggregationNote = aggregationVerdict
    ? `${aggregationVerdict.note}${aggregationStandard ? ` (standard ${aggregationStandard}.)` : ""}`
    : undefined;
  const aggregationBlock = aggregationVerdict
    ? {
        unit_id: aggregationVerdict.table,
        type: "verdict",
        docidentifier: `${P().publisher.name} model table${aggregationStandard ? ` (${aggregationStandard})` : ""}`,
        payload: {
          check: `${aggregationVerdict.operation}: ${aggregationVerdict.column ?? aggregationVerdict.table_title ?? aggregationVerdict.table} = ${aggregationVerdict.value}${aggregationVerdict.unit ? ` ${aggregationVerdict.unit}` : ""}`,
          meaning: aggregationVerdict.table_title,
          operation: aggregationVerdict.operation,
          value: aggregationVerdict.value,
          unit: aggregationVerdict.unit,
          row: aggregationVerdict.row,
        },
      }
    : null;
  if (aggregationVerdict) console.log("aggregation engine:", aggregationVerdict.operation, aggregationVerdict.table, "→", aggregationVerdict.value);
  // ── the licensed boundary note (TODO.rag/12): an unentitled question
  // that is topically ABOUT a licensed standard gets the boundary
  // posture — the citation graph names the public publications that
  // reference the licensed document, and the note instructs the model
  // to attribute, never to recite the licensed parameters.
  let boundaryNote: string | null = null;
  // the boost rides RETRIEVAL (the lexical lane below): chunks whose
  // prose references the licensed document — the referencing
  // publication's own clause — surface for a question the document's
  // vocabulary alone would miss
  let boundaryBoost: string | undefined;
  let licensedDocNumbers: string[] | undefined;
  // the EDITION boost: the grounding pool tilts to the publication's
  // ACTIVE edition (the graph's own registry) — the dirty corpus's
  // superseded editions otherwise outrank the current ones on shared
  // vocabulary, and the answer's current-edition values then read as
  // ungrounded against superseded passages. The family key is the
  // profile codec's (familyOf) — no publisher grammar here.
  let editionBoost: string | undefined;
  try {
    const fam = understanding?.doc ? refCodec().familyOf(understanding.doc) : null;
    if (fam) {
      const row = await env.DB.prepare("SELECT edition FROM documents WHERE family = ?1 AND active = 1 ORDER BY edition DESC LIMIT 1")
        .bind(fam).first<any>().catch(() => null);
      if (row?.edition) editionBoost = String(row.edition);
    }
  } catch {
    // a registry hiccup degrades to unsteered retrieval
  }
  const lexicalBoost = [boundaryBoost, editionBoost].filter(Boolean).join(" ") || undefined;
  if (P().sources?.licensed?.length) {
    const match = matchLicensedTopic(q.query, P().sources.licensed);
    if (match && (standardKeys?.has(match.entry.key) ?? false)) {
      // the entitled caller: the licensed lane pulls the package's own
      // units so they compete with (and outrank) the public restatements
      licensedDocNumbers = match.entry.package ? [match.entry.package] : undefined;
    } else if (match && !(standardKeys?.has(match.entry.key) ?? false)) {
      const docNum = match.entry.doc_number ?? "";
      boundaryBoost = docNum || undefined;
      let citing: string[] = [];
      if (docNum) {
        const rows = await env.DB.prepare(
          "SELECT n.label AS label FROM graph_edges e JOIN graph_nodes n ON e.src = n.id WHERE e.kind = 'cites' AND e.dst LIKE ?1 LIMIT 4",
        ).bind(`%${docNum}%`).all().catch(() => ({ results: [] }));
        citing = (rows.results ?? []).map((r: any) => String(r.label ?? "").replace(/^doc:/, ""));
      }
      boundaryNote = boundaryNoteText(match, citing);
    }
  }
  // ── the adaptive route (TODO.sota/05): understanding's features pick
  // fast (the registry minus the expansion lanes) or deep (full). The
  // ablation override wins when present — the grid measures the routes
  // by forcing them; adaptive is the serving default. The decision
  // reads the FINAL understanding (the declared-context and text-naming
  // reconciliations above may have written the scope the router trusts).
  const routeMode = ablate?.route ?? "adaptive";
  const routed = routeMode === "adaptive"
    ? routeFor(understanding, q.query)
    : { route: routeMode, features: [`forced-${routeMode}`] };
  const routeSubset = ablate?.stages ?? (routed.route === "fast" ? fastRouteStages(STAGE_NAMES) : null);
  if (routeSubset) console.log("route:", routed.route, routed.features.join("+"), "—", STAGE_NAMES.length - routeSubset.length, "lanes dropped");
  // the CRAG state, hoisted out of the retrieval try so the manifest can
  // report it (TODO.sota/14.6 v2) — the coarse retrieval grade and the
  // corrective retry's firing/acceptance
  const crag: { grade: string | null; corrective: { fired: boolean; accepted: boolean; grade: string | null } | null } = { grade: null, corrective: null };
  // the decision pass's gate (TODO.decisions/01): one cheap clef-flash
  // noul over the question, prefetched in parallel with retrieval — the
  // pass itself runs only if the gate clears and the ops switch is on
  const decisionsArmed = decisionsEnabled(env) && !(ablate as any)?.noDecisions;
  const decisionsGatePromise = decisionsArmed ? gateQuestion(env, q.query) : Promise.resolve(null);
  try {
    const tR = Date.now();
    // ── The "my account" live read (TODO.ai-platform/03) — resolved
    // HERE, after the conversational branch (a conversational turn never
    // reads the account) and before retrieval (the records join the
    // prompt beside the corpus passages). The cones bind exactly as for
    // the user's own browser: the exchange (the identity service's RFC
    // 8693 session delegation) re-judges the standing live, and the
    // platform's API enforces the visibility — this service only ever
    // maps what the platform answered. Every failure degrades honestly:
    // the answer runs on the corpus and the context line says WHY the
    // live data was not read.
    if (declaredCtx?.kind === "account") {
      const live = await resolveLiveAccount(env, rawSessionToken(req), member);
      if (live.status === "ok") {
        liveRecords = live.records;
        ctxApplied = appliedContext(declaredCtx, null, undefined, {
          read_at: live.readAt,
          stores: live.stores,
          records: live.records.length,
        });
        const lines = live.records.map(
          (r) => `- ${r.label} [${[r.status, r.detail].filter(Boolean).join("; ")}] ${r.url}`,
        );
        accountNote =
          `Live account data (read ${live.readAt} from ${P().prompts.vars.account_note_source ?? `the user's own ${P().publisher.product_name} account`} — exactly what they may see, never more):\n` +
          (lines.length ? lines.join("\n") : "(the account surfaces answered empty)") +
          `\nAnswer account questions from these records ONLY: name the record when you use it, never invent one, and say honestly when they do not hold the answer. The corpus passages still ground the regulatory claims (the requirements, the procedures); the records are the user's own work.`;
        console.log("live data:", live.records.length, "records from", live.stores.join("+") || "none");
      } else {
        const note =
          live.reason === "sign_in_required" ? "sign-in-required"
          : live.reason === "window_expired" ? "live-window-expired"
          : "live-unavailable";
        ctxApplied = appliedContext(declaredCtx, null, note);
        accountNote =
          live.reason === "sign_in_required"
            ? "Context note: the user asked with the 'my account' context but is not signed in — the account data was NOT read; answer from the corpus and say so."
            : live.reason === "window_expired"
              ? "Context note: the user's live access window lapsed — the account data was NOT read; answer from the corpus, say the live read did not happen, and suggest signing in again to refresh it."
              : "Context note: the live account read was refused or unreachable — the account data was NOT read; answer from the corpus and say so honestly.";
        console.log("live data: not read —", live.reason);
      }
    }
    // The DECLARED context's scope is a HARD seal (TODO.ai-platform/02):
    // the panel's context line claims the grounding, so no passage from
    // outside the declared publication may reach the answer. The seal is
    // applied to the CANDIDATE POOL inside retrieve — the soft-steer
    // widenings (the sparse-filter union, the full-corpus lexical union,
    // the sub-query lanes) can otherwise outscore the filtered dense lane
    // under the cross-encoder and push every in-family passage out of the
    // top-N before a post-hoc seal ever sees one. A document named IN THE
    // QUESTION keeps the soft steer by design (the widen covers sparse
    // publications there).
    retrieved = await retrieve(env, q.query, { prev, understanding, federate, userDocs, warmEmbed, graphDocNumbers,
      sealScope: declaredScoped ? docScope : null, optimisticHits, optimisticVec,
      datasetScope: narrowed ? corpora : null, standardKeys, lexicalBoost, licensedDocNumbers,
      ...(routeSubset ? { stageSubset: routeSubset } : {}) });
    stageTiming["retrieve-core"] = Date.now() - tR;
    console.log("stage: retrieve", Date.now() - tR, "ms");
    // ── TTFT surgery: the two post-retrieval LLM calls run IN PARALLEL —
    // they consume the same candidate list (grade is coarse: good/weak;
    // listwise reorders survivors). Doc-scoped queries skip the grade
    // entirely (the filter already pins the corpus; grading adds only latency).
    const docScoped = !!(understanding?.doc_number);
    // the grader rides roleModel with the judges: the GRADER_MODEL secret
    // governs every grading path, and this one had kept reading the static
    // config (the retired model) like the judge route did
    const gradePromise = docScoped
      ? Promise.resolve("skipped-doc-scoped" as const)
      : (() => {
          const tg = Date.now();
          return gradeRetrieval(env.AI, roleModel(env, "grader"), q.query, retrieved.hits.map((h: Hit) => h.text))
            .catch(() => null)
            .finally(() => (stageTiming["grade"] = Date.now() - tg));
        })();
    if (retrieved.hits.length >= 4 && (member || understanding?.complexity === "complex")) {
      const tl = Date.now();
      const reordered = await listwiseRerank(env, roleModel(env, "listwise"), understanding?.standalone_query || q.query, retrieved.hits);
      stageTiming.listwise = Date.now() - tl;
      if (reordered) {
        console.log("listwise: reordered", reordered[0]?.metadata?.docidentifier ?? "?", "to top");
        retrieved = { ...retrieved, hits: reordered };
      }
    }
    const grade = await gradePromise;
    crag.grade = grade;
    stageTiming.retrieve = Date.now() - tR;
    console.log("stage: grade+listwise", Date.now() - tR, "ms since retrieve start | grade:", grade);
    if (grade === "weak" && understanding?.docidentifier) {
      const broaden = `${understanding.standalone_query || q.query} ${understanding.docidentifier}`.trim();
      const tc = Date.now();
      const second = await retrieve(env, q.query, { prev, understanding, queryOverride: broaden, federate, userDocs, datasetScope: narrowed ? corpora : null, standardKeys, sealScope: declaredScoped ? docScope : null, lexicalBoost, licensedDocNumbers, ...(routeSubset ? { stageSubset: routeSubset } : {}) });
      const grade2 = await gradeRetrieval(env.AI, roleModel(env, "grader"), q.query, second.hits.map((h: Hit) => h.text));
      stageTiming.corrective = Date.now() - tc;
      if (grade2 === "good") retrieved = second; // corrective retry must be strictly better
      crag.corrective = { fired: true, accepted: grade2 === "good", grade: grade2 };
    }
  } catch (e) {
    console.log("ask: retrieval failed:", String(e).slice(0, 300));
    telemetry(env, ctx, tier, "ask", MODELS.embed, false, 0, await sha256Hex(q.query), q.lang, undefined, telemetryMeta());
    return finishLine("Search is briefly busy — please retry in a moment.");
  }
  // the figure stratum (TODO.sota/14.10): figure payloads' generated
  // captions ride their passages (buildMessages appends them) so the
  // model has words for the drawing and a reason to cite the unit —
  // one batched D1 read per turn that retrieved figures, fail-open
  {
    const figs = retrieved.hits.filter((h: Hit) => (h.metadata as any).block === "figure" && (h.metadata as any).unit_id).slice(0, 20);
    if (figs.length) {
      try {
        // each figure's caption is read within its own document
        const rows = await unitPayloadRows(
          env.DB,
          figs.map((h: Hit) => ({ unit_id: String((h.metadata as any).unit_id), doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier })),
        );
        rows.forEach((row, i) => {
          if (!row) return;
          let d: unknown;
          try {
            d = JSON.parse(String(row.payload))?.description;
          } catch {
            return;
          }
          if (typeof d === "string" && d.trim()) (figs[i].metadata as any).figure_description = d.slice(0, 600);
        });
      } catch { /* the caption is additive — the passage serves without it */ }
    }
  }
  const { hits } = retrieved;
  if (hits.length === 0 && !liveRecords?.length && (!boundModel || boundModel.gated)) {
    // the license boundary refusal (TODO.external-refs/08) outranks the
    // plain "no information" sentence when the question's publication is
    // licensed and unentitled: name the standard, state the boundary,
    // point at the declare flow
    const answer =
      licenseBoundaryRefusal(modelDocHint?.doc_number ?? understanding?.doc_number ?? null, standardKeys) ?? refusalAnswer();
    const out = { answer, citations: [], model, query_hash: await sha256Hex(q.query), context_applied: ctxApplied, ...(ablate ? { ablate } : {}), route: { route: routed.route, features: routed.features } };
    telemetry(env, ctx, tier, "ask", model, true, answer!.length, out.query_hash, q.lang, undefined, telemetryMeta());
    return json({ ...out, quota, });
  }

  const processNote = understanding?.process_intent
    ? P().retrieval.process_note
    : undefined;
  // the license boundary (TODO.external-refs/08): the question's named or
  // understood publication is licensed and the caller's set lacks the key
  // — the refusal-class note rides the retrieval-note channel beside the
  // other structured facts
  const licenseNote = licenseBoundaryNote(modelDocHint?.doc_number ?? understanding?.doc_number ?? null, standardKeys);
  // the vocabulary binding (L2): the corpus's defined-term candidates for
  // the question's subject — the model adjudicates among them and uses
  // the corpus term (with its defining publication) when it names the
  // subject; everyday words stop hiding the defined term
  // filter the note by the understanding's own defined_terms when it
  // identified them — the note bridges everyday words to the corpus
  // term; when the understanding already named the right term, offering
  // wrong alternatives (creep when the question is about months of use)
  // gives the answer model a way to pick the wrong one
  const glossaryForNote = (() => {
    const g = retrieved.glossary ?? [];
    if (!g.length) return g;
    const dt = (understanding?.defined_terms ?? []).map((s: string) => s.toLowerCase());
    if (!dt.length) return g;
    const matched = g.filter((x) => dt.some((d: string) => x.term.toLowerCase().includes(d.split(" ")[0]) || d.includes(x.term.toLowerCase().split(" ")[0])));
    return matched.length ? matched : g; // understanding named terms the glossary didn't carry — keep all
  })();
  const vocabNote = glossaryForNote.length
    ? "Vocabulary binding — defined terms in the indexed corpus that may name this question's subject:\n" +
      glossaryForNote.map((g) => `- ${g.term} (${g.docidentifier}): ${g.definition}`).join("\n") +
      "\nIf the question describes a symptom or behavior in everyday words, OPEN the answer by naming the matching defined term, quote its definition, and cite its defining publication; keep using that term throughout. Match TIME SCALE carefully: change under a constant load over minutes/hours is creep; change over months/years of use is span stability or durability — do not call long-term drift creep."
    : undefined;
  // the matched operations ride as CITABLE PASSAGES ahead of the
  // retrieved hits — the refusal logic and the citation machinery key on
  // passages, and a side-note cannot outrank the passages' silence
  const opsHits: Hit[] = ops.matched.map((m) => ({
    id: `ops:${m.anchor}`,
    score: 0.999,
    metadata: {
      doc_id: "smart-ops:catalog",
      docidentifier: m.docidentifier ?? "Platform API",
      doctype: "api-operation",
      doc_number: "",
      edition: "",
      language: "en",
      clause_anchor: m.anchor,
      clause_title: `Platform operation ${m.anchor}`,
      tier: "curated",
      corpus: "smart-ops",
      text_ref: "",
    },
    text: `${m.anchor} — ${m.text}`,
  }));
  // The register lane owns the answer surface when it holds rows — the
  // aggregate path's philosophy (the note answers the structure, the
  // model narrates) extended to the standing lane. Measured 2026-10-28:
  // one note among fifteen system notes loses to the retrieval volume —
  // 11/14 standing probes answered the corpus-refusal template WITH the
  // note in the prompt (the photo path already knew this: its
  // refusal-rescue at the answer gates exists for exactly this shape).
  // The passage pool narrows to the certificate plane's own chunks (the
  // register's digitalized documents, metadata cert_holder); when the
  // dense lane missed them the note alone carries the answer — it says
  // so itself.
  const passagePool = registerOwns
    ? [...opsHits, ...hits].filter((h) => !!(h.metadata as any).cert_holder)
    : [...opsHits, ...hits];
  const baseNotes = [ops.note, processNote, eNote, regNote, memberDocNote, contextNote(declaredCtx, docScope), accountNote, modelNote, vocabNote, memNote, machineNote, conditionNote, aggregationNote, boundaryNote, licenseNote];
  const promptNotes = [...baseNotes, ...(retrieved.notes ?? [])].filter(Boolean).join("\n") || undefined;
  const built = buildMessages(
    q.query,
    passagePool,
    q.lang,
    keptHistory,
    promptNotes,
    summary,
    budget,
    ablate?.noCompress !== true,
  );
  // The selective brute-force escalation (TODO.sota/21): the compressed
  // pipeline graded weak on a DOCUMENT-SCOPED question and the
  // corrective retry did not recover — answer from the WHOLE publication
  // uncut on the 1M-ctx model. The measured trade (18.1): brute force
  // 100% vs the window's ~92.9% at ~1/20th... reversed: the escalation
  // BUYS ~7pp at ~250k tokens, member/key only, daily-capped. One
  // message swap here feeds both delivery lanes.
  let escalateAnswer = false;
  let escalatedDoc: Awaited<ReturnType<typeof assembleDocument>> | null = null;
  let messages = built.messages;
  let usedHits = built.usedHits;
  const escalateWanted = crag.grade === "weak" && !crag.corrective?.accepted;
  if (
    escalateWanted &&
    understanding?.docidentifier &&
    (tier === "member" || tier === "key") &&
    !withImage
  ) {
    const day = new Date().toISOString().slice(0, 10);
    const bucket = tier === "key" ? `key:${key!.id}` : `sub:${member!.sub}`;
    if (await escalationAllowed(env.CACHE, bucket, num(env as any, "ESCALATION_DAILY", ESCALATION_DAILY_DEFAULT), day)) {
      const doc = await assembleDocument(cfStore(env.DB), understanding.docidentifier, 900_000, q.lang || "en").catch(() => null);
      if (doc && doc.text.length > 20_000) {
        const history = keptHistory.slice(-6);
        messages = [
          { role: "system", content: escalationSystem() },
          ...history,
          { role: "user", content: `Question: ${q.query}\n\nPublication ${doc.docidentifier}${doc.truncated ? " (truncated)" : ""}:\n\n${doc.text}` },
        ];
        usedHits = [];
        escalatedDoc = doc;
        escalateAnswer = true;
        await chargeEscalation(env.CACHE, bucket, day);
        console.log("escalation: answering from the whole", doc.docidentifier, `(${doc.text.length} chars)`);
      }
    }
  }
  // the decision pass (TODO.decisions/01): starts here so its calls run
  // concurrently with generation — the checklist section arrives the
  // moment the model's last token lands, never delaying the answer
  const decisionPromise = decisionsArmed && decisionsGatePromise
    ? decisionsGatePromise.then((g) =>
        g != null && g >= THRESHOLDS.decisionsGateMin
          ? runDecisionPass(env, {
              question: q.query,
              gate: g,
              passages: usedHits.map((h: Hit) => h.text),
              docidentifier: understanding?.docidentifier ?? null,
            })
          : null)
    : Promise.resolve(null);
  await attachFigureImages(env, messages, usedHits, q.query);
  // the agent loop (the owner's 2026-09-28 direction): ONE bounded tool
  // round, armed only where a tool can help. The model may call
  // the registry tools through the strict line protocol; the worker
  // executes it deterministically and the ATTRIBUTED result joins the
  // messages — what the tool returned, for the string it asked. The
  // invocations record into pendingTools; the stream emits them as its
  // first events (the UI shows what the agent consulted).
  const pendingTools: { name: string; query: string; output: string }[] = [];
  // the agent's own consumption (2026-10-11): every tool probe is a real
  // model call — its usage joins the charge so credits price the true cost

  // On an IMAGE turn the probe CARRIES THE IMAGE (2026-10-03, the owner's
  // architecture): the model that reads the plate is the model that issues
  // the tool call — one reader, one tool, no parallel extraction racing a
  // second vision pass that drifts hour to hour. The old probe dropped the
  // image-bearing message, which is why the private bridge had to exist.
  if (multiTurn && env.DB && !nameplate?.manufacturer) {
    try {
      const imageTurn = typeof withImage === "string";
      if (imageTurn) mark("Reading the photograph to identify the instrument");
      // the loop v2 (the owner's 2026-10-12 direction): the MODEL decides
      // whether and what to query — no intent regex arms it. Three
      // bounded rounds; each result joins the messages ATTRIBUTED and the
      // next probe re-reads them (the model composes db.find predicates
      // over the published schema and corrects from schema-named
      // errors). Cross-turn memory: the conversation history above
      // already carries the prior answers (which quote their tool
      // results) — a follow-up reuses them instead of re-querying.
      // Native function-calling rides alongside the line protocol: when
      // the binding returns tool_calls, they dispatch identically.
      for (let round = 0; round < 3; round++) {
        const imageNote = imageTurn && round === 0
          ? "A photograph of the instrument is attached after this message. Transcribe the maker, model and any printed certificate number you can read FROM THE PHOTOGRAPH ITSELF, then emit the TOOL line with those tokens as the query — never invented, and never tokens taken from any register content elsewhere in the context (a register row's holder is not the plate's maker; observed live 2026-10-04)."
          : "";
        const continueNote = round > 0
          ? "The tool results above are in hand. Answer now without a TOOL line, or issue exactly one more TOOL line if one more query is genuinely needed."
          : "";
        const probeMessages: any[] = [...messages.slice(0, -1), { role: "user", content: [TOOL_DECLARATION, imageNote, continueNote, q.query].filter(Boolean).join("\n\n") }];
        if (imageTurn && round === 0) probeMessages.push({ role: "user", content: [{ type: "image_url", image_url: { url: withImage } }] });
        const probe = await (env as any).AI.run(model, {
          messages: probeMessages,
          max_tokens: 700,
          reasoning_effort: imageTurn && round === 0 ? "high" : "low",
        });
        const probeText = typeof probe?.response === "string" ? probe?.response : probe?.choices?.[0]?.message?.content ?? "";
        probeTokensUsed += usageTotal((probe as any)?.usage) ?? 0;
        const nativeCall = Array.isArray((probe as any)?.tool_calls) ? (probe as any).tool_calls[0]?.function : null;
        const call = nativeCall
          ? {
              name: String(nativeCall.name ?? ""),
              args: (() => {
                try { return typeof nativeCall.arguments === "string" ? JSON.parse(nativeCall.arguments) : (nativeCall.arguments ?? {}); } catch { return {}; }
              })(),
            }
          : parseToolCall(probeText);
        if (!call || !call.name) break; // the model chose to answer
        const result = await runTool(env, call);
        if (!result) break;
        mark(`${result.name} — ${result.query}`.slice(0, 140));
        messages.push({ role: "system", content: toolNote(result) });
        pendingTools.push(result);
        console.log("agent-tool:", result.name, JSON.stringify(result.query), "->", result.output.slice(0, 80));
      }
    } catch {
      /* the loop is optional — the answer proceeds without the tool */
    }
  }
  if (withImage) {
    // the user's own image rides on the question message — retrieval stays
    // text-driven; the answer model reads the image as question context.
    // A markings/nameplate/certificate photo gets a TRANSCRIPTION note:
    // read the inscriptions verbatim first, then interpret from the
    // passages (the marking requirements are corpus content) — never
    // invent a marking that cannot be read.
    const wantsMarkings = /\b(mark(ing|ings)?|nameplate|label|inscription|engrav|sticker|plate)\b|certificat/i.test(q.query);
    const last = messages[messages.length - 1];
    const note = wantsMarkings
      ? "\n\n(The user attached a photo with this question. First transcribe every inscription you can actually read in the image — names, model references, accuracy classes, numeric values with their units, certificate or approval numbers — quoting them verbatim. Then answer the question from the numbered passages, citing the requirement each interpretation rests on. If an inscription is unreadable, say so; never invent a marking.)"
      : "\n\n(The user attached an image with this question; interpret it directly when answering.)";

    // the image rides its OWN SHORT TRAILING MESSAGE — never inside the
    // passage-bearing user message. Long text + image parts in ONE message
    // is the documented instability shape (2026-09-09); it was reintroduced
    // here, and the live "blindness" on photo answers (2026-10-03) was this
    // violation, not the model: the probe and extraction calls, which keep
    // the image on its own message, read the same plate every time.
    if (typeof last.content === "string") {
      last.content = last.content + note;
    } else {
      const textPart = last.content.find((p: any) => p.type === "text");
      if (textPart) textPart.text += note;
    }
    messages.push({ role: "user", content: [{ type: "image_url", image_url: { url: withImage } }] });
    console.log("user image attached to generation");
  }
  const queryHash = await sha256Hex(q.query);
  // The bound model node leads the citations (TODO.ai-platform/05): the
  // panel's first citation card IS the model node — its constraint, its
  // provenance — ahead of the prose passages. The register rides first
  // when it owns the answer (the standing citation the aggregate path
  // has always attached).
  const cites = escalateAnswer ? escalationCitation() : [...registerCitation, ...(boundModel ? [modelCitation(boundModel), ...citations(usedHits)] : citations(usedHits))];

  if (live) {
    // the streamed lane gets the same fallback diversity as the JSON
    // lane: when the primary's stream cannot be established after its
    // retry, one attempt on the fallback model (text-only — the image
    // parts are flattened first) before the honest unavailable line
    const stream = (await generateStream(env, model, messages, routeEffort(routed.route)))
      ?? (await generateStream(env, roleModel(env, "fallback"), flattenForTextModel(messages), routeEffort(routed.route)));
    if (stream) {
      const send = (obj: unknown) => live!.send(obj);
          // the agent trace arrives first: every questioning round the
          // assistant ran — the photograph read, the register search, any
          // re-answer — so the user watched what happened, not a spinner
          for (const step of agentSteps) {
            try { send({ type: "agent", step }); } catch { /* never block the answer */ }
          }
          for (const t of pendingTools) {
            try { send({ type: "tool", name: t.name, query: t.query }); } catch { /* never block the answer */ }
          }
          send({ type: "read", read: readAs() });
          const sourceQuality = answerQuality(cites.map((c: any) => c.quality));
          send({ type: "citations", citations: cites, context_applied: ctxApplied, ...(sourceQuality ? { source_quality: sourceQuality, confidence_note: qualityNote(sourceQuality), ...(sourceQuality === "ocr" ? { experimental_sources: experimentalSourceLabels(cites) } : {}) } : {}), ...(liveRecords ? { records: liveRecords } : {}), quota, });
          const stats: { usage?: unknown } = {};
          let full = "";
          let streamRestarts = 0; // the head restart + the blind-answer restart — the streamed manifest reports them
          try {
            // the head buffers until it can rule out the tool-narration
            // leak (the JSON lane's contract retry cannot run here — the
            // tokens are already on the wire): a narrating head sends the
            // retry sentinel — the blind-answer guard's client contract,
            // which clears the buffer — and the fresh answer streams.
            // One bounded restart; a narrating retry ships as-is.
            let headSettled = false;
            for await (const tok of sseTokens(stream, stats)) {
              full += tok;
              if (headSettled) { send({ type: "token", v: tok }); continue; }
              // a head that opens with the pin may be growing a contradictory
              // answer (the pin, then the model's own knowledge): wait for
              // enough of what follows before ruling on it
              const pinFirst = full.trimStart().startsWith(refusalAnswer());
              if (full.length < (pinFirst ? 240 : 80)) continue;
              headSettled = true;
              const headMixed = pinFirst && mixedRefusal(full, 40);
              const headViolation = headMixed ? MIXED_REFUSAL_NOTICE : guardViolation(full);
              if (headViolation) {
                console.log(`${headMixed ? "mixed-refusal" : toolNarration(full) ? "tool-narration" : intentPreamble(full) ? "intent-preamble" : "redirect-offer"}(stream): regenerating once`);
                streamRestarts += 1;
                send({ type: "retry" });
                const regen = await generateStream(env, model, [
                  ...messages,
                  { role: "system", content: headViolation },
                ], routeEffort(routed.route));
                if (regen) {
                  full = "";
                  for await (const tok2 of sseTokens(regen, stats)) {
                    full += tok2;
                    send({ type: "token", v: tok2 });
                  }
                } else {
                  // the restart failed — ship the buffered head rather
                  // than an empty answer
                  send({ type: "token", v: full });
                }
                break;
              }
              send({ type: "token", v: full });
            }
            if (!headSettled) {
              headSettled = true;
              if (!guardViolation(full)) send({ type: "token", v: full });
            }
          } catch {
            // stream ended prematurely — deliver what we have
          }
          const tq = await chargeAnswerTokens(env, bucketId, stats, messageChars(messages!), full.length, probeTokensUsed, keyDayLimit);
          send({ type: "quota", quota: { ...quota, ...tq, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
          // the blind-answer guard ON THE STREAM PATH (the JSON path has
          // had it since 0.2.80): the register note carries rows and the
          // streamed text is the no-information refusal — the model
          // answered around the register (originally the photograph's
          // shape; since 0.2.179 the note rides every register-owned
          // question, and the text-only lane refuses just the same —
          // measured 2026-10-29: 11/14 standing probes with the note in
          // the prompt). One bounded regeneration: the retry sentinel
          // tells the client to clear the buffer, the agent step says
          // why, and the fresh tokens stream as the answer.
          if (register?.rows?.length && full.includes(refusalAnswer())) {
            console.log("blind-answer(stream): regenerating once");
            streamRestarts += 1;
            mark("Re-answering from the register results");
            send({ type: "retry" });
            const regen = await generateStream(env, model, [
              ...messages.slice(0, -1),
              { role: "user", content: "The certificate register note above lists actual matching certificate rows. Present those rows — number, holder, model, status, and every document link — as the answer. Do not claim that nothing was provided." },
              messages[messages.length - 1],
            ], routeEffort(routed.route));
            if (regen) {
              full = "";
              try {
                for await (const tok of sseTokens(regen)) {
                  full += tok;
                  send({ type: "token", v: tok });
                }
              } catch { /* deliver what we have */ }
            }
          }
          // the document lane's twin of the guard above (./docOverview):
          // the question asks what the named document is and that
          // document's own passages were in the prompt — one bounded
          // regeneration; the tokens already sent are replaced through
          // the retry sentinel, and a regeneration that yields nothing
          // leaves the refusal in place rather than a blank answer
          if (!escalateAnswer && docOverviewRefusal({ answer: full, refusal: refusalAnswer(), understanding, used: usedHits })) {
            console.log("blind-answer(doc, stream): the named document's passages were in the prompt but the answer refused — regenerating once");
            streamRestarts += 1;
            mark("Re-answering from the document's passages");
            send({ type: "retry" });
            const regen = await generateStream(env, model, [
              ...messages.slice(0, -1),
              { role: "user", content: docOverviewInstruction(understanding!.docidentifier ?? understanding!.doc_number!) },
              messages[messages.length - 1],
            ], routeEffort(routed.route));
            if (regen) {
              let replaced = false;
              try {
                for await (const tok of sseTokens(regen)) {
                  if (!replaced) {
                    full = "";
                    replaced = true;
                  }
                  full += tok;
                  send({ type: "token", v: tok });
                }
              } catch { /* deliver what we have */ }
            }
          }
          // the misplaced-pin wall rides the streamed path too: a
          // CITED stream is not a refusal
          // the escalation's citation contract (TODO.sota/21): every
          // clause the answer references must exist in the assembled
          // document — an unverifiable escalation IS the honest refusal
          if (escalateAnswer && escalatedDoc && !full.includes(refusalAnswer())) {
            const verdict = verifyAnchors(full, escalatedDoc.clauses);
            if (!verdict.ok) {
              console.log("escalation: unverifiable clause citations", verdict.missing.join(","), "— refusing honestly");
              full = refusalAnswer();
              send({ type: "token", v: refusalAnswer() });
            }
          }
          // a reply that still OPENS with a menu after its one restart is
          // not an answer: the pin replaces the opening offer, and the
          // citation exemption (a cited answer's scope talk is content)
          // does not apply to it — so the pin also survives the excise
          const offerLed = redirectOffer(full);
          const streamedCites = offerLed ? false : answerCites(full);
          let canonical0 = exciseMisplacedPin(canonicalRefusal(full.replace(/^TOOL [a-z_.]+.*$\n?/gm, "").replace(/^\n+/, ""), refusalScope(streamedCites, offerLed)), streamedCites);
          // the head guard rules only on a pin-first mix; a mix that grew
          // behind the head is normalized here — the pin stands, the rest goes
          if (mixedRefusal(canonical0)) {
            console.log("mixed-refusal(stream): content beside the pin — served as the pin");
            canonical0 = pureRefusal(canonical0);
          }
          // answer contract v2: validate [[u:]] refs, resolve typed blocks
          const c2 = canonical0.includes(refusalAnswer())
            ? { text: canonical0, blocks: [], dropped: [] as string[] }
            : await contractV2(env.DB, canonical0, usedHits);
          // the completions ride the streamed lane too (parity: the UI's
          // bubble IS this lane — the table/figure blocks never reached it
          // before): additive D1 reads after the tokens are out, refusal
          // answers carry nothing to complete
          let streamedCompletionBlocks: Awaited<ReturnType<typeof completeTables>> = [];
          // the decision pass's section streams as the answer's tail
          // (the pass ran concurrently with generation — its arrival is
          // instant here), before the completions and the done event.
          // Stand-down law (TODO.decisions/00): where a deterministic
          // engine (verdict, condition, aggregation) answered, its block
          // is authoritative — the checklist never rides beside it.
          let streamedDecisions: { mode: string; gate: number; items: DecisionItem[] } | undefined;
          if (decisionPromise && !canonical0.includes(refusalAnswer()) && !verdictBlock && !conditionBlock && !aggregationBlock) {
            const dp = await decisionPromise;
            if (dp) {
              canonical0 += dp.section;
              send({ type: "token", v: dp.section });
              full += dp.section;
              streamedDecisions = { mode: dp.mode, gate: dp.gate, items: dp.items };
              console.log("decisions: streamed the checklist section (" + dp.items.length + " items, mode " + dp.mode + ")");
            }
            telemetryDecisions(env, ctx, tier, queryHash, streamedDecisions ?? null, Date.now() - tStart);
          }
          if (!canonical0.includes(refusalAnswer())) {
            try {
              streamedCompletionBlocks = await completeTables(env.DB, canonical0, usedHits);
              streamedCompletionBlocks.push(...(await completeFigures(env.DB, canonical0, [...c2.blocks, ...streamedCompletionBlocks], usedHits, q.query, understanding?.docidentifier ?? null)));
              if (streamedCompletionBlocks.length) console.log("streamed completion:", streamedCompletionBlocks.length, "block(s) attached");
            } catch { /* additive — the answer stands without the blocks */ }
          }
          send({ type: "done", model, query_hash: queryHash, follow_ups: refusalShaped(canonical0, refusalScope(answerCites(full))) ? [] : (understanding?.follow_ups ?? []), ...(streamedDecisions ? { decisions: streamedDecisions } : {}), blocks: [...c2.blocks, ...(verdictBlock ? [verdictBlock] : []), ...(conditionBlock ? [conditionBlock] : []), ...(aggregationBlock ? [aggregationBlock] : []), ...streamedCompletionBlocks], context_applied: ctxApplied, read: readAs(),
            // the evidence view's ground truth: the exact passages this
            // answer was built from, compact — cache hits carry none,
            // because the cache stores the answer and never the passages
            passages: usedHits.slice(0, 8).map((h: Hit) => ({ d: h.metadata.docidentifier ?? "", a: h.metadata.clause_anchor ?? "", t: (h.text ?? "").slice(0, (h.metadata as any).block === "table" ? 1400 : 600), b: (h.metadata as any).block === "table" || undefined, ...((h.metadata as any).table_selection ? { s: (h.metadata as any).table_selection } : {}) })) });
          telemetry(env, ctx, tier, "ask", model, true, c2.text.length, queryHash, q.lang, undefined, telemetryMeta());
          const canonical = c2.text;

          // the entailment gate, streaming shape (TODO.new-era/10): the
          // measurement runs AFTER done — the chips, follow-ups and evidence
          // never wait on the grader; a final confidence event refreshes the
          // note when the measurement lands. Budgeted and fail-open like the
          // JSON path's gate.
          let streamedEntailment: { support: string; score: number; ungrounded?: string[] } | null = null;
          let streamedNote = "";
          if (THRESHOLDS.entailmentGate && sourceQuality && usedHits.length && !canonical.includes(refusalAnswer())) {
            const raced = await Promise.race([
              scoreFaithfulness(env.AI, roleModel(env, "grader"), canonical, usedHits.map((h: Hit) => h.text)),
              new Promise<null>((r) => setTimeout(() => r(null), THRESHOLDS.entailmentBudgetMs)),
            ]);
            if (raced) {
              const v = entailmentVerdict(raced!.score, THRESHOLDS.entailmentSupportedFloor, THRESHOLDS.entailmentPartialFloor);
              streamedEntailment = { support: v.support, score: Math.round(raced!.score * 100) / 100, ...(raced!.ungrounded_claims?.length ? { ungrounded: raced!.ungrounded_claims.slice(0, 3) } : {}) };
              streamedNote = v.note;
              if (v.support !== "supported") console.log("entailment(stream):", v.support, raced!.score);
              send({ type: "confidence", source_quality: sourceQuality, confidence_note: streamedNote || qualityNote(sourceQuality), ...(streamedEntailment ? { entailment: streamedEntailment } : {}) });
            }
          }
          // streamed answers can't be regenerated mid-flight; enforcement
          // is that an unverified answer is never served from cache again
          const streamedAnchors = checkQuoteAnchors(canonical, usedHits.map((h: Hit) => h.text));
          const streamedRetyped = tableRetyped(canonical, usedHits.some((h: Hit) => h.metadata.unit_id && h.metadata.block === "table"));
          const streamed = { total: streamedAnchors.total, violations: streamedRetyped ? ["table-retyped"] : streamedAnchors.violations };
          if (streamed.violations.length > 0) {
            console.log("anchors:", streamed.violations.length, "of", streamed.total, "unverified — not caching");
            // the streaming-contract event (TODO.sota/14.5, v1 — the
            // detection half): a mid-stream answer cannot regenerate, so
            // the violations are reported to the client as they are —
            // measured, never hidden — and the unverified answer never
            // enters the cache. The bounded restart still covers the
            // head class (narration, preamble).
            try {
              live!.send({
                type: "contract",
                verified: streamed.total - streamed.violations.length,
                violations: streamed.violations.slice(0, 5),
                note: "the streamed answer carried unverified quote anchors — the json lane enforces this contract by regeneration; treat the quoted spans as unverified",
              });
            } catch { /* the client may have closed; never block the close */ }
          }
          // the streamed lane's manifest (TODO.sota/14.5: the post-answer
          // manifest reconciles what shipped): everything here is already
          // computed — the derivation identity, the retrieval anatomy, the
          // restart count (the restart cost's per-answer record) and the
          // contract state. The per-passage CRAG grades stay the JSON
          // lane's — post-answer dead air never justifies k grader calls
          // on the stream.
          if (body?.manifest === true) {
            try {
              live!.send({ type: "manifest", manifest: {
                index_version: env.INDEX_VERSION,
                corpus_gen: gen,
                model,
                effort: answerEffort(env),
                fresh,
                lane: "stream",
                citations: usedHits.length,
                retrieval: usedHits.map((h: Hit, i: number) => ({
                  rank: i + 1,
                  doc_id: h.metadata.doc_id,
                  clause_anchor: h.metadata.clause_anchor ?? null,
                  score: h.score,
                  rerank_score: h.rerank_score ?? null,
                })),
                stages: stageTiming,
                generate_retries: generateRetries,
                restarts: streamRestarts,
                crag: { retrieval_grade: crag.grade, corrective: crag.corrective, passages: null, note: "per-passage grades ride the json lane's manifest" },
                entailment: streamedEntailment,
                contract: { verified: streamed.total - streamed.violations.length, violations: streamed.violations.slice(0, 5) },
                total_ms: Date.now() - tStart,
              } });
            } catch { /* the client may have closed; never block the close */ }
          }
          if (streamed.violations.length === 0 && canonical.length > 0 && !contextual && !declaredCtx && !registerBypass && cacheableAnswer(canonical, refusalScope(answerCites(canonical))) && !ablate) {
            ctx.waitUntil(
              env.CACHE.put(exactCacheKey(env.INDEX_VERSION, gen, ns, await sha256Hex(cacheKeyMaterial(q.query, q.lang, salt))), JSON.stringify({ answer: canonical, citations: cites, model, query_hash: queryHash, ...(sourceQuality ? { source_quality: sourceQuality, confidence_note: streamedNote || qualityNote(sourceQuality) } : {}), ...(streamedEntailment ? { entailment: streamedEntailment } : {}) }), { expirationTtl: LIMITS.cacheTtlSec }),
            );
          }
          live!.close();
      } else {
        // the streamed lane's generation is unavailable — the line goes
        // out on the already-open SSE; the json lane never enters this block
        live!.send({ type: "token", v: "The generation model is unavailable; please retry." });
        live!.send({ type: "done", model, query_hash: "", context_applied: NO_CONTEXT });
        live!.close();
        return null;
      }
      return null;
    }

  const tGen = Date.now();
  // ── speculative draft-verify (TODO.sota/02 row 2): when the ablation
  // config arms it, the cheap model drafts per diversified subset in
  // parallel and one strong call verifies against the FULL window. The
  // seam replaces only the primary generation call — the contract
  // checks below run on the verifier's output exactly as on any answer —
  // and any failure falls through to the normal single-shot path.
  let answer: string | null = null;
  if (ablate?.speculative) {
    const spec = await speculativeDraftVerify(env, {
      query: q.query, hits: usedHits, lang: q.lang,
      draftModel: roleModel(env, "member"), verifierModel: roleModel(env, "verifier"),
    }).catch((e: unknown) => {
      console.log("speculative: failed, falling through —", String(e).slice(0, 120));
      return null;
    });
    if (spec) {
      answer = spec!.answer;
      stageTiming.speculative = Date.now() - tGen;
      console.log("speculative:", spec!.nDrafts, "drafts,", spec!.chosen, "viable — verified");
    }
  }
  if (!answer) answer = await generateOnce(env, model, messages, routeEffort(routed.route));
  if (answer === null) {
    generateRetries += 1;
    // the fallback is a text-only model: flatten the image parts first
    // (and the figure-attach NOTE with them)
    const flat = flattenForTextModel(messages);
    answer = await generateOnce(env, roleModel(env, "fallback"), flat, routeEffort(routed.route));
  }
  if (answer === null) {
    // both generations failed — the json lane returns the error shape; the
    // streamed lane's equivalent lives inside the streamed block above
    telemetry(env, ctx, tier, "ask", model, false, 0, queryHash, q.lang, undefined, telemetryMeta());
    return err(502, "generation_failed", "The generation model is unavailable; please retry.");
  }
  // the protocol scrub: a TOOL line is the agent loop's wire protocol,
  // never user-facing prose — the answer model occasionally echoes the
  // line it just composed (observed live: 'TOOL db.find …' opened a
  // served answer). Stripped here and on the streamed path.
  const scrubToolLines = (t: string) => t.replace(/^TOOL [a-z_.]+.*$\n?/gm, "").replace(/^\n+/, "");
  if (answer) answer = scrubToolLines(answer!);
  if (answer) answer = canonicalRefusal(answer!, refusalScope(answerCites(answer!)));
  if (answer) answer = scrubToolLines(answer!);
  // the misplaced-pin wall: a CITED answer is not a refusal — excise
  // the pinned sentence if the model dropped it in as a disclaimer
  // (measured on chip-scoped asks: correct cited answers carrying the
  // pin mid-text, read by users and graders as total refusals)
  if (answer) answer = exciseMisplacedPin(answer!, answerCites(answer!));
  // the document lane's blind-answer guard (2026-12-03, ./docOverview):
  // the question asks what the named document is, that document's own
  // passages were in the prompt, and the answer is still the refusal —
  // the refusal habit the register guard further down regenerates. One
  // bounded regeneration here, BEFORE the contract checks, so the new
  // answer passes through them like a first draft. A specific
  // requirement the passages lack is not an overview question: its
  // honest refusal stands. An escalation's refusal is its own verdict.
  if (answer && !escalateAnswer && docOverviewRefusal({ answer: answer!, refusal: refusalAnswer(), understanding, used: usedHits })) {
    console.log("blind-answer(doc): the named document's passages were in the prompt but the answer refused — regenerating once");
    generateRetries += 1;
    const regen = await generateOnce(env, model, [
      ...messages.slice(0, -1),
      { role: "user", content: docOverviewInstruction(understanding!.docidentifier ?? understanding!.doc_number!) },
      messages[messages.length - 1],
    ], routeEffort(routed.route));
    if (regen) {
      const grounded = exciseMisplacedPin(canonicalRefusal(scrubToolLines(regen), refusalScope(answerCites(regen))), answerCites(regen));
      if (!grounded.includes(refusalAnswer())) {
        answer = grounded;
        console.log("blind-answer(doc): regeneration grounded");
      }
    }
  }
  // the tool-narration leak (2026-10-14, the R 134-1 probe): the answer
  // model sometimes NARRATES the agent loop's call in prose — 'The
  // db.find tool returned, for the query "…": {…json…}' — instead of
  // answering. The line scrub cannot catch prose; the contract retry
  // below regenerates with an explicit notice, and the detector also
  // gates the retry's acceptance so a narrating retry cannot ship.
  stageTiming.generate = Date.now() - tGen;

  // ── Deterministic quote-anchor + table-retyping check ──
  // One corrective regeneration when an anchor quotes text absent from
  // the passages or a typed table was retyped as markdown; the retry
  // wins only if it verifies better.
  let used = usedHits;
  if (answer && !answer!.includes(refusalAnswer())) {
    const anchors = checkQuoteAnchors(answer!, used.map((h: Hit) => h.text));
    const hasTableUnit = used.some((h: Hit) => h.metadata.unit_id && h.metadata.block === "table");
    const retyped = tableRetyped(answer!, hasTableUnit);
    // presenting a served table's DATA without its unit reference is the
    // same contract violation as retyping it — the HARD RULE wants the
    // token wherever the table's values carry the answer
    const unreferenced = (() => {
      if (!hasTableUnit || answer!.includes("[[u:")) return false;
      const norm = (s: string) => (s.match(/\d[\d ,.]{1,8}\d/g) ?? []).map((x) => x.replace(/[ ,.]/g, ""));
      const nums = norm(answer!);
      if (nums.length < 2) return false;
      const tableNums = new Set(
        norm(used.filter((h: Hit) => h.metadata.unit_id && h.metadata.block === "table").map((h: Hit) => h.text).join(" ")),
      );
      return nums.filter((n) => tableNums.has(n)).length >= 2;
    })();
    // a draft that OPENS with a menu ("I can answer questions about …
    // instead") has not answered the question, whatever it cites
    const offerLed0 = redirectOffer(answer!);
    // a draft that both refused and answered contradicts itself: the
    // regeneration must choose (exciseMisplacedPin above already resolved
    // the CITED mix in favour of the content; this is the uncited one)
    const mixed0 = mixedRefusal(answer!);
    const guardNote = guardViolation(answer!);
    if (anchors.violations.length > 0 || retyped || unreferenced || guardNote || mixed0) {
      console.log("contract check:", anchors.violations.length, "anchor violations; tableRetyped:", retyped, "; tableDataUnreferenced:", unreferenced, "; toolNarration:", toolNarration(answer!), "; intentPreamble:", intentPreamble(answer!), "; redirectOffer:", offerLed0, "; mixedRefusal:", mixed0, "— regenerating");
      // name the EXACT unit the token must reference — a generic note
      // leaves the model guessing which id to write
      const tableUnitId = unreferenced
        ? used.find((h: Hit) => h.metadata.unit_id && h.metadata.block === "table")?.metadata.unit_id
        : undefined;
      const note = guardNote
        ? guardNote
        : mixed0
        ? MIXED_REFUSAL_NOTICE
        : retyped || unreferenced
        ? `Correction notice: your draft reproduced a table as markdown or presented a served table's data without its reference. Rewrite the answer: describe the table in prose, cite the clause, and write the reference token [[u:${tableUnitId ?? "<unit id>"}]] exactly where the table belongs. Do not render any table as markdown.`
        : ANCHOR_CORRECTION_NOTE;
      generateRetries += 1;
      const corrected = await generateOnce(env, model, [...messages, { role: "system", content: note }], routeEffort(routed.route));
      if (corrected) {
        const correctedAnswer = canonicalRefusal(corrected!, refusalScope(answerCites(corrected!)));
        const retryAnchors = checkQuoteAnchors(correctedAnswer, used.map((h: Hit) => h.text));
        const retryRetyped = tableRetyped(correctedAnswer, hasTableUnit);
        // a still-mixed correction is no resolution: it must not replace
        // the draft on the strength of the other clauses alone
        const resolvesMix = !mixed0 || !mixedRefusal(correctedAnswer);
        if (resolvesMix && (retryAnchors.violations.length < anchors.violations.length || (!retryRetyped && retyped) || (unreferenced && correctedAnswer.includes("[[u:")) || !toolNarration(correctedAnswer) || !intentPreamble(correctedAnswer) || !redirectOffer(correctedAnswer))) {
          answer = correctedAnswer;
        }
      }
    }
    // the regeneration had its chance to answer from the passages; a reply
    // that still opens with the menu is a refusal without its sentence —
    // the pin replaces the opening offer (the wall's cited exemption is
    // for real answers; ask.ts runs the excise above, so the pin stands)
    if (offerLed0 && redirectOffer(answer!)) {
      console.log("redirect-offer: the regeneration still opened with a menu — the pin replaces the opening offer");
      answer = canonicalRefusal(answer!, refusalScope(false, true));
    }
    // contract COMPLETION (the verdict-block philosophy): if the answer
    // presents a served table's data and the model still did not write
    // the reference after the corrected retry, the worker attaches the
    // block itself — the renderer draws from the blocks array, so the
    // table reaches the user exactly from the producer's payload with or
    // without the model's inline token. The contract is mechanical, not
    // a hope: two generation samples failing no longer ships a violation.
    // ALWAYS complete the contract when a table unit was served and the
    // model didn't reference it — the block is additive (the renderer
    // shows it from the producer's payload regardless of the inline
    // token), so there is no reason to condition on number-matching
  }

  // a refusal is the pin plus at most a redirect tail: whatever the
  // regenerations left beside the pin is not served. OUTSIDE the no-pin
  // wrapper — a mixed draft CONTAINS the pin, so a check inside would
  // never see it (0.2.202's placement bug: 2/16 identity draws served a
  // textbook paragraph beside the pin, unnormalized)
  if (answer && mixedRefusal(answer!)) {
    console.log("mixed-refusal: the draft still both refused and answered — served as the pin");
    answer = pureRefusal(answer!);
  }

  // ── Self-RAG reflection loop ──
  // Skipped when the answer drew on an assembled full document or the register
  // lane (their evidence is not in the passage window). Retries forward the
  // full retrieval scope and authoritative notes, and never replace an already-
  // answered turn with a refusal.
  if (answer && !escalateAnswer && !registerOwns && !answer!.includes(refusalAnswer())) {
    const reflection = await reflect(env.AI, roleModel(env, "grader"), q.query, answer!, used.map((h: Hit) => h.text), promptNotes);
    console.log("reflection:", reflection ? (reflection!.grounded ? "grounded" : "ungrounded") : "null");
    if (reflection && !reflection!.grounded && reflection!.missing_info) {
      const retryRetrieve = await retrieve(env, q.query, {
        prev,
        understanding: { ...understanding, standalone_query: `${understanding?.standalone_query || q.query} ${reflection!.missing_info}` } as any,
        federate,
        userDocs,
        sealScope: declaredScoped ? docScope : null,
        datasetScope: narrowed ? corpora : null,
        standardKeys,
        lexicalBoost,
        licensedDocNumbers,
        ...(routeSubset ? { stageSubset: routeSubset ?? undefined } : {}),
      });
      if (retryRetrieve.hits.length > 0) {
        const retryNotes = [...baseNotes, ...(retryRetrieve.notes ?? [])].filter(Boolean).join("\n") || undefined;
        const { messages: retryMessages, usedHits: retryUsed } = buildMessages(q.query, retryRetrieve.hits, q.lang, keptHistory, retryNotes, summary, budget, ablate?.noCompress !== true);
        const retryAnswer = await generateOnce(env, model, retryMessages, routeEffort(routed.route));
        if (retryAnswer) {
          const retryCanonical = exciseMisplacedPin(
            canonicalRefusal(scrubToolLines(retryAnswer!), refusalScope(answerCites(retryAnswer!))),
            answerCites(retryAnswer!),
          );
          if (!retryCanonical.includes(refusalAnswer())) {
            answer = retryCanonical;
            used = retryUsed;
          } else {
            console.log("reflection: retry refused — keeping initial answer");
          }
        }
      }
    }
  }

  if (answer === null) {
    telemetry(env, ctx, tier, "ask", model, false, 0, queryHash, q.lang, undefined, telemetryMeta());
    return err(502, "generation_failed", "The generation model is unavailable; please retry.");
  }
  const finalCites = escalateAnswer ? escalationCitation() : [...registerCitation, ...(boundModel ? [modelCitation(boundModel!), ...citations(used)] : citations(used))];
  // the escalation's citation contract (the JSON lane's half)
  if (escalateAnswer && escalatedDoc && !answer!.includes(refusalAnswer())) {
    const verdict = verifyAnchors(answer!, escalatedDoc.clauses);
    if (!verdict.ok) {
      console.log("escalation: unverifiable clause citations", verdict.missing.join(","), "— refusing honestly");
      answer = canonicalRefusal(refusalAnswer(), refusalScope(false));
    }
  }
  const c2ns = answer!.includes(refusalAnswer())
    ? { text: answer, blocks: [] as Awaited<ReturnType<typeof contractV2>>["blocks"], dropped: [] as string[] }
    : await contractV2(env.DB, answer!, used);
  answer = c2ns.text;
  const finalAnchors = answer!.includes(refusalAnswer())
    ? { total: 0, violations: [] as string[] }
    : checkQuoteAnchors(answer!, used.map((h: Hit) => h.text));
  if (finalAnchors.violations.length > 0) {
    console.log("anchors:", finalAnchors.violations.length, "of", finalAnchors.total, "unverified — not caching");
  }
  // contract completion — POST-c2ns: if the final blocks array carries
  // no table but the answer presents a numeric value from a table in the
  // answer's document family, the worker resolves and attaches it from
  // D1 directly. Running AFTER contractV2 closes the gap where the model
  // wrote [[u:…]] in the retry (completion check saw it, skipped the
  // fallback) but contractV2 then dropped the reference because the unit
  // wasn't in the used passages — leaving no block and no token.
  let completionBlocks: Awaited<ReturnType<typeof completeTables>> = [];
  if (!answer!.includes(refusalAnswer()) && !c2ns.blocks.some((b: any) => b.type === "table")) {
    completionBlocks = await completeTables(env.DB, answer!, used);
    if (completionBlocks.length) console.log("contract completion:", completionBlocks.length, "table block(s) attached server-side");
  }

  // figure completion (#172) — see ./completion for the rationale
  completionBlocks.push(...(await completeFigures(env.DB, answer!, [...c2ns.blocks, ...completionBlocks], used, q.query, understanding?.docidentifier ?? null)));

  // the blind-answer regeneration (2026-10-03, live on the photo case):
  // the multimodal call can answer AROUND an attached image — a 200 whose
  // text claims nothing was provided — while the bridge succeeded and the
  // register note carries actual rows. One bounded regeneration, decided on
  // that exact signature; the retry carries a sterner ground instruction.
  if (register?.rows?.length && answer!.includes(refusalAnswer())) {
    console.log("blind-answer: the register note carried rows but the answer refused — regenerating once");
    mark("Re-answering from the register results");
    const regen = await generateOnce(env, model, [
      ...messages.slice(0, -1),
      { role: "user", content: "The certificate register note above lists actual matching certificate rows. Present those rows — number, holder, model, status, and every document link — as the answer. Do not claim that nothing was provided." },
      messages[messages.length - 1],
    ], effort);
    if (regen && !regen!.includes(refusalAnswer())) {
      answer = canonicalRefusal(regen!, refusalScope(answerCites(regen!)));
      console.log("blind-answer: regeneration grounded");
    }
  }

  const jsonQuality = answerQuality(finalCites.map((c: any) => c.quality));
  // the entailment gate (TODO.new-era/10): the eval battery's faithfulness
  // scorer, promoted onto the serving path — the confidence line states a
  // measurement (claim support in the cited passages), not only the source
  // rung. Budgeted and fail-open: a slow or unparseable check leaves the
  // rung note untouched; refusals and uncited answers have nothing to gate.
  let entailment: { support: string; score: number; ungrounded?: string[] } | null = null;
  let entailmentNote = "";
  if (THRESHOLDS.entailmentGate && jsonQuality && used.length && !answer!.includes(refusalAnswer())) {
    const raced = await Promise.race([
      scoreFaithfulness(env.AI, roleModel(env, "grader"), answer!, (used as Hit[]).map((h: Hit) => h.text)),
      new Promise<null>((r) => setTimeout(() => r(null), THRESHOLDS.entailmentBudgetMs)),
    ]);
    if (raced) {
      const v = entailmentVerdict(raced!.score, THRESHOLDS.entailmentSupportedFloor, THRESHOLDS.entailmentPartialFloor);
      entailment = { support: v.support, score: Math.round(raced!.score * 100) / 100, ...(raced!.ungrounded_claims?.length ? { ungrounded: raced!.ungrounded_claims.slice(0, 3) } : {}) };
      entailmentNote = v.note;
      if (v.support !== "supported") console.log("entailment:", v.support, raced!.score, raced!.ungrounded_claims?.slice(0, 2));
    }
  }
  let decisionsOut: { mode: string; gate: number; items: DecisionItem[] } | undefined;
  if (decisionPromise) {
    const dp = await decisionPromise;
    if (dp && answer && !answer!.includes(refusalAnswer()) && !verdictBlock && !conditionBlock && !aggregationBlock) {
      answer = answer! + dp.section;
      decisionsOut = { mode: dp.mode, gate: dp.gate, items: dp.items };
    }
    telemetryDecisions(env, ctx, tier, queryHash, decisionsOut ?? null, Date.now() - tStart);
  }
  const out = { answer, citations: finalCites, ...(jsonQuality ? { source_quality: jsonQuality!, confidence_note: entailmentNote || qualityNote(jsonQuality!), ...(entailment ? { entailment } : {}), ...(jsonQuality === "ocr" ? { experimental_sources: experimentalSourceLabels(finalCites) } : {}) } : {}), model, query_hash: queryHash, follow_ups: refusalShaped(answer!, refusalScope(answerCites(answer!))) ? [] : (understanding?.follow_ups ?? []), blocks: [...c2ns.blocks, ...(verdictBlock ? [verdictBlock] : []), ...(conditionBlock ? [conditionBlock] : []), ...(aggregationBlock ? [aggregationBlock] : []), ...(registerBlock ? [registerBlock] : []), ...completionBlocks], context_applied: ctxApplied, ...(liveRecords ? { records: liveRecords } : {}), ...(decisionsOut ? { decisions: decisionsOut } : {}), ...(ablate ? { ablate } : {}), route: { route: routed.route, features: routed.features } };
  const cacheable = !contextual && !declaredCtx && !ablate && !registerBypass && cacheableAnswer(answer!, refusalScope(answerCites(answer!))) && finalAnchors.violations.length === 0;
  if (cacheable) {
    const ck = exactCacheKey(env.INDEX_VERSION, gen, ns, await sha256Hex(cacheKeyMaterial(q.query, q.lang, salt)));
    ctx.waitUntil(env.CACHE.put(ck, JSON.stringify(out), { expirationTtl: LIMITS.cacheTtlSec }));
  }
  telemetry(env, ctx, tier, "ask", model, true, answer!.length, queryHash, q.lang, undefined, telemetryMeta());
  // grounding transparency for integrators (and the eval battery): the
  // passages the answer was actually built from — response-only, never
  // stored in the answer cache
  const contextOut = used.map((h: Hit) => ({
    doc_id: h.metadata.doc_id,
    clause_anchor: h.metadata.clause_anchor,
    text: h.text.slice(0, 1200),
    ...((h.metadata as any).table_selection ? { sel: (h.metadata as any).table_selection } : {}),
  }));
  const tq = await chargeAnswerTokens(env, bucketId, undefined, messageChars(messages!), answer!.length, probeTokensUsed, keyDayLimit);
  // the reproducibility manifest (TODO.sota/14.6, v1): an opt-in, one-object
  // derivation record — the served snapshot identity, the answer model, the
  // retrieval anatomy (rank, corpus score, rerank score per used passage),
  // the stage timings, and the enforcement counters. Everything here is
  // already computed; the flag only ASSEMBLES it for the harness and for
  // external auditors. v2 added the CRAG grades: the retrieval grade and
  // corrective-retry outcome (hoisted state) plus the per-passage grades
  // (opt-in calls) and the entailment measurement.
  // the per-passage CRAG grades run ONLY on the manifest path — the
  // harness opted into the derivation, so it pays the k grader calls;
  // the default serving path never waits on them
  let cragPassages: { rank: number; doc_id: string; clause_anchor: string | null; grade: string | null }[] | null = null;
  if (body?.manifest === true && used.length) {
    const grades = await gradePassages(env.AI, roleModel(env, "grader"), q.query, (used as Hit[]).map((h: Hit) => h.text));
    cragPassages = (used as Hit[]).map((h: Hit, i: number) => ({ rank: i + 1, doc_id: h.metadata.doc_id, clause_anchor: h.metadata.clause_anchor ?? null, grade: grades[i] }));
  }
  const manifestOut = body?.manifest === true
    ? { manifest: {
        index_version: env.INDEX_VERSION,
        corpus_gen: gen,
        model,
        effort: answerEffort(env),
        fresh,
        citations: used.length,
        retrieval: used.map((h: Hit, i: number) => ({
          rank: i + 1,
          doc_id: h.metadata.doc_id,
          clause_anchor: h.metadata.clause_anchor ?? null,
          score: h.score,
          rerank_score: h.rerank_score ?? null,
        })),
        stages: stageTiming,
        generate_retries: generateRetries,
        crag: { retrieval_grade: crag.grade, corrective: crag.corrective, passages: cragPassages ?? [] },
        entailment,
        total_ms: Date.now() - tStart,
      } }
    : {};
  return json({ ...out, context: contextOut, read: readAs(), ...manifestOut, quota: { ...quota, ...tq, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } }, 200, { ...corsHeaders(req), "server-timing": serverTiming() });
  }

  // THE DISPATCH: the streamed lane's response went out at the top — the
  // pipeline has been feeding it live. The json lane awaits the pipeline
  // and returns its aggregate.
    if (liveResponse) {
    void pipeline(live!, q).catch(() => { try { live!.close(); } catch { /* the client went away */ } });
    return liveResponse;
  }
  return (await pipeline(null, q))!;
}




/** RAGAS-style metric battery (G13): judge an (question, answer, passages)
 *  triple — faithfulness, answer relevancy, context precision. Driven by
 *  tests/eval-suite.mjs; prompts are data; refuses nothing, judges only. */





// ── Semantic answer cache (G6) ──

// ── the route table (TODO.impl/03) ───────────────────────────────────────

export { handleAsk };
