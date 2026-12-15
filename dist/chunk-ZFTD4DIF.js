import {
  aggregateBlock,
  aggregateNote,
  certificateLinks,
  queryFamily,
  registerAggregate,
  registerAggregateIntent,
  registerBypassesCache,
  registerNote,
  searchRegister
} from "./chunk-IRCDOFP4.js";
import {
  TOOL_DECLARATION,
  bindConstraintByQuantities,
  bindModelNode,
  contractV2,
  evaluate,
  evaluateConditionSets,
  extractChecks,
  extractParamsWithUnits,
  licenseBoundaryNote,
  licenseBoundaryRefusal,
  licensedEntryForPackage,
  modelCitation,
  modelEcho,
  modelGroundingBlock,
  parseToolCall,
  quantitiesIn,
  resolveBlocks,
  runTool,
  standardForDocNumber,
  symbolsIn,
  tableRetyped,
  toolNote,
  verdictNote
} from "./chunk-GYMW5CWV.js";
import {
  NO_CONTEXT,
  STAGE_NAMES,
  answerQuality,
  appliedContext,
  buildMessages,
  chargeTokens,
  checkQuota,
  citations,
  clientIp,
  contextNote,
  creditBudget,
  creditEstimate,
  editionNote,
  estimateTokens,
  experimentalSourceLabels,
  fill,
  graphExpand,
  identityNote,
  listwiseRerank,
  liveDataConfig,
  liveTokenFor,
  machineOffers,
  matchesDocScope,
  namedDocumentIn,
  opCfg,
  opTokenMember,
  parseContext,
  promptVars,
  qualityNote,
  rawSessionToken,
  refCodec,
  resolveDocScope,
  resolveLiveAccount,
  retrievalQuery,
  retrieve,
  sessionFrom,
  splitHistory,
  syntheticUnderstanding,
  telemetry,
  tokenBudget,
  understandQuery,
  usageTotal
} from "./chunk-QLYFAHSP.js";
import {
  publicationUnitRows,
  unitPayloadRows
} from "./chunk-CMXEAUFT.js";
import {
  corsHeaders,
  err,
  json,
  readJson,
  validateQuery
} from "./chunk-OYAIBCAY.js";
import {
  MIXED_REFUSAL_NOTICE,
  cacheableAnswer,
  canonicalRefusal,
  exciseMisplacedPin,
  mixedRefusal,
  pureRefusal,
  refusalAnswer,
  refusalShaped
} from "./chunk-U4TINYL2.js";
import {
  entitlementScope,
  requestSalt,
  resolveRequestScope,
  standardKeysFrom
} from "./chunk-5IIQDO27.js";
import {
  CAPACITY_PAUSE_MS,
  cfModelRunner,
  cfStore,
  cfVectorIndex,
  embed,
  generateOnce,
  isCapacityError,
  portModelRunner,
  portStore
} from "./chunk-RZSQ27CG.js";
import {
  DATASETS,
  ESCALATION_DAILY_DEFAULT,
  LIMITS,
  MODELS,
  THRESHOLDS,
  answerEffort,
  effortBudget,
  generationSampling,
  num,
  requestEffort,
  roleModel,
  sha256Hex
} from "./chunk-GLR3HEXM.js";
import {
  P
} from "./chunk-3FYJM7LH.js";

// workers/worker_public/src/conversationalGate.ts
function conversationalLane(intent, platformKnowledge, declaredKind) {
  return intent === "conversational" && !platformKnowledge && declaredKind !== "account";
}

// workers/worker_public/src/internal_gateway.ts
async function retrieveInternal(service, auth, query) {
  try {
    const res = await service.fetch("https://internal/retrieve", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: auth.cookie, authorization: auth.authorization },
      body: JSON.stringify({ query })
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data?.hits)) return [];
    return data.hits.map((h) => ({
      id: h.id,
      score: h.score,
      metadata: h.metadata ?? {},
      text: h.text ?? ""
    }));
  } catch {
    return [];
  }
}

// workers/worker_public/prompts/grader.md
var grader_default = 'You grade retrieval quality for a legal-metrology Q&A system.\nGiven the question and the retrieved passage summaries, reply with ONLY:\n{"grade": "good"}  \u2014 passages clearly contain the material to answer\n{"grade": "weak"}  \u2014 passages are on the right publication/topic but lack the specific material (a broader or differently-worded retrieval might find it)\n{"grade": "bad"}   \u2014 passages are unrelated to the question\n';

// workers/worker_public/src/crag.ts
async function gradePassage(ai, model, systemPrompt, query, passage, timeoutMs = 6e3) {
  try {
    const timeout = new Promise((r) => setTimeout(() => r(null), timeoutMs));
    const call = (async () => {
      const res = await ai.run(model, {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Question: ${query}

Passage:
${passage.replace(/\s+/g, " ").slice(0, 1200)}` }
        ],
        max_tokens: 6144,
        reasoning_effort: "low",
        // a measurement: greedy decoding, no sampling
        temperature: 0,
        top_p: 1
      });
      const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
      const m = (text ?? "").match(/"grade"\s*:\s*"(correct|incorrect|ambiguous)"/);
      return m ? m[1] : null;
    })();
    return await Promise.race([call, timeout]);
  } catch {
    return null;
  }
}

// workers/worker_public/prompts/crag-passage.md
var crag_passage_default = 'You judge the RELEVANCE of one retrieved passage to a question, for a\nlegal-metrology retrieval system (the CRAG per-document evaluator).\nVerdicts:\n- "correct": the passage contains information useful for answering the question.\n- "incorrect": the passage is unrelated to the question or would mislead.\n- "ambiguous": partially related \u2014 relevant subject, unclear usefulness.\nReply with ONLY: {"grade": "correct" | "incorrect" | "ambiguous"}\n';

// workers/worker_public/src/grader.ts
async function gradeRetrieval(ai, model, query, passages) {
  if (!passages.length) return "bad";
  const summary = passages.slice(0, 8).map((p, i) => `[${i + 1}] ${p.replace(/\s+/g, " ").slice(0, 220)}`).join("\n");
  const timeout = new Promise((r) => setTimeout(() => r(null), 6e3));
  const call = (async () => {
    const res = await ai.run(model, {
      messages: [
        { role: "system", content: grader_default },
        { role: "user", content: `Question: ${query}

Passages:
${summary}` }
      ],
      // reasoning shares this budget — starved budgets silently disable
      // the CRAG corrective layer (default "good" fires). DeepSeek-V4's
      // non-think mode is severely degraded (model card: HLE 8.1 vs 34.8),
      // so the grader keeps reasoning on with real headroom plus the
      // card's recommended sampling.
      max_tokens: 6144,
      reasoning_effort: "low",
      temperature: 1,
      top_p: 1
    });
    const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
    const m = (text ?? "").match(/"grade"\s*:\s*"(good|weak|bad)"/);
    return m ? m[1] : null;
  })();
  try {
    const got = await Promise.race([call, timeout]);
    return got ?? "good";
  } catch {
    return "good";
  }
}
async function scoreJudge(ai, model, systemPrompt, userPrompt) {
  try {
    const timeout = new Promise((r) => setTimeout(() => r(null), 15e3));
    const call = (async () => {
      const res = await ai.run(model, {
        messages: [
          { role: "system", content: systemPrompt.trimEnd() },
          { role: "user", content: userPrompt }
        ],
        max_tokens: 6144,
        reasoning_effort: "low",
        // the judge is a measurement: greedy decoding, no sampling
        temperature: 0,
        top_p: 1
      });
      const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
      let score = null;
      for (const m of (text ?? "").matchAll(/\{[^{}]*\}/g)) {
        try {
          const obj = JSON.parse(m[0]);
          if (typeof obj.score === "number") score = obj.score;
        } catch {
        }
      }
      return score === null ? null : Math.max(0, Math.min(1, score));
    })();
    return await Promise.race([call, timeout]);
  } catch {
    return null;
  }
}
function gradePassage2(ai, model, query, passage) {
  return gradePassage(ai, model, crag_passage_default.trimEnd(), query, passage);
}
function gradePassages(ai, model, query, passages) {
  return Promise.all(passages.map((p) => gradePassage2(ai, model, query, p)));
}

// workers/worker_public/prompts/summarize.md
var summarize_default = "Summarize this conversation so a Q&A assistant can continue it with full continuity. Capture: documents and editions discussed, questions asked, answers given (key values and definitions), terminology established, unresolved threads. Under 150 words, plain text, no preamble. The conversation may be any length and in any language \u2014 summarize it in English.\n";

// workers/worker_public/prompts/reflect.md
var reflect_default = 'You are a factuality critic. Given a question, an answer, and the passages the answer was based on, determine if every factual claim in the answer is directly supported by the passages. Reply with ONLY: {"grounded": true} or {"grounded": false, "missing_info": "what is missing"}\n';

// workers/worker_public/src/reflect.ts
async function reflect(ai, model, question, answer, passages, notes) {
  if (!answer || !passages.length) return null;
  const ctx = passages.slice(0, 8).map((p, i) => `[${i + 1}] ${p.replace(/\s+/g, " ").slice(0, 900)}`).join("\n");
  const noteBlock = notes?.trim() ? `

Authoritative notes:
${notes.trim().slice(0, 1500)}` : "";
  const timeout = new Promise((r) => setTimeout(() => r(null), 6e3));
  const call = (async () => {
    const res = await ai.run(model, {
      messages: [
        {
          role: "system",
          content: reflect_default.trimEnd()
        },
        {
          role: "user",
          content: `Question: ${question}

Answer:
${answer.slice(0, 1500)}

Passages:
${ctx}${noteBlock}`
        }
      ],
      max_tokens: 3072,
      reasoning_effort: "low",
      ...generationSampling(model)
    });
    const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
    const m = (text ?? "").match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      const raw = JSON.parse(m[0]);
      return {
        grounded: raw.grounded === true,
        missing_info: typeof raw.missing_info === "string" ? raw.missing_info.slice(0, 200) : ""
      };
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([call, timeout]);
  } catch {
    return null;
  }
}

// workers/worker_public/prompts/faithfulness.md
var faithfulness_default = `You are a factuality judge. Given an answer and the retrieved passages it was based on, identify any claims in the answer that are NOT directly supported by the passages. Reply with ONLY a JSON object: {"score": 0.0-1.0, "ungrounded_claims": ["claim text", ...]} \u2014 score is the fraction of claims that ARE grounded in the passages; if every claim is supported, score is 1.0 and ungrounded_claims is [].

Passages prefixed [M] are this service's own machine-computed model data (typed blocks the answer was given) \u2014 a claim restating [M] content is grounded.
`;

// workers/worker_public/src/verdict-parse.ts
function coerceVerdict(obj) {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return null;
  const raw = obj.score;
  const score = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(score)) return null;
  const claims = obj.ungrounded_claims;
  return {
    score: Math.max(0, Math.min(1, score)),
    ungrounded_claims: Array.isArray(claims) ? claims.map(String).slice(0, 5) : []
  };
}
function parseVerdict(text) {
  const stripped = text.replace(/```[a-zA-Z]*\n?/g, "").replace(/```/g, "").trim();
  try {
    const whole = coerceVerdict(JSON.parse(stripped));
    if (whole) return whole;
  } catch {
  }
  let verdict = null;
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString && ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}" && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) {
        try {
          const v = coerceVerdict(JSON.parse(stripped.slice(start, i + 1)));
          if (v) verdict = v;
        } catch {
        }
      }
    }
  }
  return verdict;
}

// workers/worker_public/src/faithfulness-context.ts
function buildJudgeContext(passages, machine = []) {
  const context = passages.slice(0, 8).map((p, i) => {
    const text = typeof p === "string" ? p : p.text;
    const limit = typeof p !== "string" && p.table ? 2400 : 1400;
    return `[${i + 1}] ${text.replace(/\s+/g, " ").slice(0, limit)}`;
  }).join("\n");
  const machineContext = machine.length ? "\n" + machine.slice(0, 6).map((m) => `[M] ${m.replace(/\s+/g, " ").slice(0, 400)}`).join("\n") : "";
  return context + machineContext;
}

// workers/worker_public/src/faithfulness.ts
async function scoreFaithfulness(ai, model, answer, passages, machine = []) {
  if (!answer || !passages.length) return null;
  const context = buildJudgeContext(passages, machine);
  const t0 = Date.now();
  const timeout = new Promise((r) => setTimeout(() => {
    console.log(`faithfulness: timeout (${Date.now() - t0}ms)`);
    r(null);
  }, 24e4));
  const call = (async () => {
    const res = await ai.run(model, {
      messages: [
        {
          role: "system",
          content: faithfulness_default.trimEnd()
        },
        { role: "user", content: `Answer:
${answer.slice(0, 2e3)}

Passages:
${context}${machine.length ? buildJudgeContext([], machine) : ""}` }
      ],
      max_tokens: 6144,
      reasoning_effort: "low",
      // DeepSeek-V4 card: temp 1.0 / top_p 1.0
      temperature: 1,
      top_p: 1
    });
    const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
    const verdict = parseVerdict(text ?? "");
    if (!verdict) {
      console.log(`faithfulness: no parse (${Date.now() - t0}ms, text ${(text ?? "").length} chars) raw=${JSON.stringify((text ?? "").replace(/\s+/g, " ").slice(0, 500))}`);
      return null;
    }
    return verdict;
  })();
  try {
    return await Promise.race([call, timeout]);
  } catch (e) {
    console.error("faithfulness: judge failed \u2014", String(e).slice(0, 140));
    return null;
  }
}

// workers/worker_public/src/entailment.ts
function entailmentVerdict(score, supportedFloor, partialFloor) {
  if (score >= supportedFloor) return { support: "supported", note: "" };
  if (score >= partialFloor) return { support: "partial", note: "Partially grounded \u2014 some claims lack support in the cited passages; verify against the cited clauses." };
  return { support: "unsupported", note: "WARNING: This answer's claims are largely unsupported by the retrieved passages. Verify against official publications." };
}

// workers/worker_public/src/anchors.ts
var normalize = (s) => s.replace(/[‘’‛′]/g, "'").replace(/[“”‟″]/g, '"').replace(/[–—−]/g, "-").replace(/­/g, "").replace(/[     ]/g, " ").replace(/\s+/g, " ").toLowerCase();
var ANCHOR = /\[[^\[\]\n]*\]/g;
function checkQuoteAnchors(answer, passages) {
  const flat = answer.replace(/[“”‟«»]/g, '"');
  const hay = normalize(passages.join("\n\n"));
  const violations = [];
  let total = 0;
  for (const anchor of flat.matchAll(ANCHOR)) {
    for (const q of anchor[0].matchAll(/"([^"\n]+)"/g)) {
      total++;
      if (!hay.includes(normalize(q[1]))) violations.push(anchor[0]);
    }
  }
  return { total, violations };
}
var ANCHOR_CORRECTION_NOTE = "Correction notice: your draft quoted text that does not appear verbatim in the provided passages. Rewrite the answer \u2014 every quoted phrase must be an exact copy from a passage, or cite the clause without quoting.";

// workers/worker_public/src/docOverview.ts
function identKey(docidentifier) {
  const m = String(docidentifier ?? "").replace(/\s*\([A-Z]\)\s*$/, "").replace(/:\d+$/, "").match(/([A-Z])\s*-?\s*(\d+(?:-[A-Za-z0-9]+)?)\s*$/i);
  return m ? `${m[1].toLowerCase()} ${m[2].toLowerCase()}` : null;
}
var baseOf = (key) => key.split(" ")[1].split("-")[0];
function isNamedDocumentPassage(meta, docNumber, docidentifier) {
  const named = identKey(docidentifier);
  const own = identKey(meta.docidentifier);
  if (!named || !own) return matchesDocScope(meta, named?.split(" ")[1] ?? docNumber);
  const [namedType, namedNum] = named.split(" ");
  const [ownType, ownNum] = own.split(" ");
  if (namedType !== ownType) return false;
  return namedNum.includes("-") ? ownNum === namedNum : baseOf(named) === baseOf(own);
}
function inScopePassages(used, docNumber, docidentifier) {
  let n = 0;
  for (const h of used) if (h.metadata && isNamedDocumentPassage(h.metadata, docNumber, docidentifier)) n += 1;
  return n;
}
function docOverviewRefusal(args) {
  const { answer, refusal: refusal3, understanding, used } = args;
  if (!understanding?.doc_overview) return false;
  const docNumber = understanding.doc_number;
  if (!docNumber) return false;
  return answer.includes(refusal3) && inScopePassages(used, docNumber, understanding.docidentifier) > 0;
}
function docOverviewInstruction(docidentifier) {
  const doc = docidentifier.trim();
  return `The passages above include ${doc}'s own text, and the question asks what ${doc} is. Answer it from those passages \u2014 what the publication is, what it specifies or covers \u2014 citing a passage for each claim. Only say the information is missing if none of the ${doc} passages describes the publication.`;
}

// workers/worker_public/src/completion.ts
async function completeTables(db, answer, used) {
  const blocks = [];
  try {
    const answerNums = new Set((answer.match(/\d[\d ,.]{1,8}\d/g) ?? []).map((x) => x.replace(/[ ,.]/g, "")));
    if (!answerNums.size) return blocks;
    const fams = [...new Set(used.map((h) => h.metadata.docidentifier).filter(Boolean))].slice(0, 3);
    for (const fam of fams) {
      const base = String(fam).replace(/\s*\([A-Z]\)\s*$/, "").split(":")[0].trim();
      const rows = await publicationUnitRows(db, "table", `%${base}%`, 8);
      for (const r of rows) {
        const tableNums = new Set((String(r.payload).match(/\d[\d ,.]{1,8}\d/g) ?? []).map((x) => x.replace(/[ ,.]/g, "")));
        let hits = 0;
        for (const n of answerNums) if (tableNums.has(n)) hits++;
        if (hits >= 1) {
          const resolved = await resolveBlocks(db, [r.unit_id], /* @__PURE__ */ new Map([[r.unit_id, { unit_id: r.unit_id, doc_id: r.doc_id, docidentifier: r.docidentifier }]]));
          blocks.push(...resolved);
          console.log("contract D1 completion: table", r.unit_id, "in", base, "\u2014", hits, "matching values");
          break;
        }
      }
      if (blocks.length) break;
    }
  } catch {
  }
  return blocks;
}
async function completeFigures(db, answer, alreadyAttached, used = [], query, namedDoc = null) {
  const unitForm = (answer.match(/u:fig[\w.-]*/g) ?? []).map((x) => x.replace(/[.,;:)]+$/, ""));
  const bareForm = (answer.match(/\bfig-[\w.-]+\b/g) ?? []).map((x) => x.replace(/[.,;:)]+$/, ""));
  let mentioned = [.../* @__PURE__ */ new Set([...unitForm, ...bareForm.map((x) => x.startsWith("u:") ? x : "u:" + x)])].slice(0, 6);
  const namedLabel = namedDoc ? namedDoc.split(":")[0].trim().toUpperCase() : "";
  const namedPart = namedLabel && /-\d|-[A-Z]\b/.test(namedLabel) ? namedLabel : "";
  const ofNamedPart = (h) => !namedPart || String(h.metadata.docidentifier ?? "").toUpperCase().startsWith(namedPart);
  const docOf = /* @__PURE__ */ new Map();
  const proseNums = new Set(
    (answer.match(/\bFig(?:ure|\.)s?\s*([0-9]{1,2}[a-z]?)/g) ?? []).map((x) => x.replace(/\bFig(?:ure|\.)s?\s*/i, "").toLowerCase())
  );
  if (query && /\bfig(ure|s)?\b/i.test(query)) {
    for (const h of used.slice(0, 12)) {
      if (h.metadata.unit_id && h.metadata.block === "figure" && ofNamedPart(h)) {
        mentioned.push(h.metadata.unit_id);
        if (!docOf.has(h.metadata.unit_id)) docOf.set(h.metadata.unit_id, { unit_id: h.metadata.unit_id, doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier });
      }
    }
    mentioned = [...new Set(mentioned)].slice(0, 6);
  }
  if (proseNums.size) {
    const fams = [...new Set([namedPart, ...used.map((h) => h.metadata.docidentifier).filter(Boolean)].filter(Boolean))].slice(0, 3);
    for (const fam of fams) {
      const base = String(fam).replace(/\s*\([A-Z]\)\s*$/, "").split(":")[0].trim();
      const rows = await publicationUnitRows(db, "figure", `%${base}%`, 24);
      for (const r of rows) {
        const m = r.unit_id.match(/fig-?([0-9]{1,2}[a-z]?)/i);
        if (m && proseNums.has(m[1].toLowerCase())) {
          mentioned.push(r.unit_id);
          if (!docOf.has(r.unit_id)) docOf.set(r.unit_id, { unit_id: r.unit_id, doc_id: r.doc_id, docidentifier: r.docidentifier });
        }
      }
    }
    mentioned = [...new Set(mentioned)].slice(0, 6);
  }
  const have = new Set(alreadyAttached.map((b) => b.unit_id));
  const missing = mentioned.filter((id) => !have.has(id));
  if (!missing.length) return [];
  const figs = await resolveBlocks(db, missing, docOf);
  if (figs.length) console.log("figure completion:", figs.map((b) => b.unit_id).join(", "), "attached from D1");
  return figs;
}

// workers/worker_public/src/aggregation.ts
var NUM = String.raw`-?\d+(?:[,\s]?\d{3})*(?:[.,]\d+)?`;
var UNIT_WORDS = {
  kg: ["mass", "load", "weight"],
  s: ["time", "duration", "second"],
  "km/h": ["speed", "velocity"],
  v: ["load"],
  degC: ["temperature"],
  ppm: ["range", "fraction"]
};
function num2(v) {
  if (v === null || v === void 0) return null;
  let s = String(v).trim().replace(/\s/g, "");
  if (!s || /^null$/i.test(s)) return null;
  if (/^\d{1,3}(,\d{3})+([.,]\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function tokens(name) {
  return name.toLowerCase().split("_").filter(Boolean);
}
function hasWord(queryLower, w) {
  return new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\b`, "i").test(queryLower);
}
function columnScore(col, queryLower) {
  let score = 0;
  for (const t of tokens(col.name)) {
    if (["min", "max", "gt", "of"].includes(t)) continue;
    if (t.length >= 3 && queryLower.includes(t)) score += 1;
  }
  const hints = col.unit ? UNIT_WORDS[col.unit] : void 0;
  if (hints?.some((h) => hasWord(queryLower, h))) score += 1;
  return score;
}
function classColumn(cols) {
  return cols.find((c) => c.name === "accuracy_class" || c.name === "metrological_class" || c.name.endsWith("_class"));
}
function classToken(query) {
  const m = query.match(/\bclass\s+([a-z0-9.]+)\b/i);
  return m ? m[1].toLowerCase() : null;
}
function classAsColumn(cols, token) {
  const classCols = cols.filter((c) => /^class_[a-z0-9.]+$/.test(c.name));
  const exact = classCols.find((c) => c.name.slice(6) === token);
  if (exact) return exact;
  return classCols.find((c) => c.name.slice(6).startsWith(token));
}
function numericColumns(cols) {
  return cols.filter((c) => c.type === "number" || c.type === "integer" || /^class_[a-z0-9.]+$/.test(c.name));
}
function intervalPairs(cols) {
  const byName = new Map(cols.map((c) => [c.name, c]));
  const pairs = [];
  for (const c of cols) {
    for (const [suffix, exclusive] of [["min", false], ["gt", true]]) {
      if (!c.name.endsWith(`_${suffix}`)) continue;
      const high = byName.get(`${c.name.slice(0, -suffix.length)}max`);
      if (high && high.unit === c.unit) pairs.push({ low: c, high, exclusiveLow: exclusive });
    }
  }
  return pairs;
}
function statedInInterval(query, unit) {
  if (!unit) return null;
  const re = new RegExp(`(${NUM})\\s*${unit.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\b`, "i");
  const m = query.match(re);
  return m ? num2(m[1]) : null;
}
function selectRow(rows, cols, pair, stated, filterColumn, filterValue) {
  const lowIdx = cols.indexOf(pair.low);
  const highIdx = cols.indexOf(pair.high);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (filterColumn && filterValue !== null) {
      const fIdx = cols.indexOf(filterColumn);
      if (fIdx < 0 || String(row[fIdx] ?? "").trim().toLowerCase() !== filterValue) continue;
    }
    const low = num2(row[lowIdx]);
    const high = num2(row[highIdx]);
    const aboveLow = low === null || (pair.exclusiveLow ? stated > low : stated >= low);
    const belowHigh = high === null || stated <= high;
    if (aboveLow && belowHigh) return { row, index: i };
  }
  return null;
}
function cellValue(row, cols, col) {
  const idx = cols.indexOf(col);
  if (idx < 0) return null;
  const raw = row[idx] ?? "";
  return num2(raw) ?? String(raw).trim();
}
function classValueExists(rows, cols, token) {
  const cc = classColumn(cols);
  if (!cc) return false;
  const idx = cols.indexOf(cc);
  return rows.some((r) => String(r[idx] ?? "").trim().toLowerCase() === token);
}
function statedUnits(query) {
  const out = /* @__PURE__ */ new Set();
  const re = new RegExp(`(${NUM})\\s*([%\xB0a-zA-Z][a-zA-Z/.%\xB0]*\\b)`, "g");
  for (const m of query.matchAll(re)) {
    if (m[2]) out.add(m[2].replace("\u2062", "").trim());
  }
  return out;
}
function pickTable(nodes, query) {
  const queryLower = query.toLowerCase();
  const stated = statedUnits(query);
  const cToken = classToken(query);
  let best = null;
  for (const n of nodes) {
    const c = n.content ?? {};
    const payload = c.payload ?? {};
    if (!Array.isArray(payload.rows) || !payload.rows.length) continue;
    const cols = Array.isArray(payload.columns) ? payload.columns : [];
    const rows = (Array.isArray(payload.rows) ? payload.rows : []).filter((r) => Array.isArray(r));
    let score = 0;
    for (const t of tokens(n.node_id.replace("/table/", ""))) {
      if (t.length >= 3 && queryLower.includes(t)) score += 2;
    }
    for (const w of String(c.name ?? c.definition ?? "").toLowerCase().split(/[^a-z0-9.]+/)) {
      if (w.length >= 4 && queryLower.includes(w)) score += 1;
    }
    if (intervalPairs(cols).some((p) => p.low.unit && stated.has(p.low.unit))) score += 3;
    if (cToken && (classAsColumn(cols, cToken) || classValueExists(rows, cols, cToken))) score += 2;
    if (!best || score > best.score) best = { node: n, score };
  }
  if (best && best.score > 0) return best.node;
  return nodes.length === 1 ? nodes[0] : null;
}
function evaluateAggregation(nodes, query) {
  const qLower = query.toLowerCase();
  const operation = /\bhow many\b|\bnumber of\b/.test(qLower) ? "count" : /\b(minimum|smallest|shortest|lowest|least)\b/.test(qLower) ? "min" : /\b(maximum|largest|longest|highest|greatest)\b/.test(qLower) ? "max" : "lookup";
  if (!nodes.length) return null;
  const node = pickTable(nodes, query);
  if (!node) return null;
  const content = node.content && typeof node.content === "object" ? node.content : {};
  const payload = content.payload ?? {};
  const cols = Array.isArray(payload.columns) ? payload.columns : [];
  const rows = (Array.isArray(payload.rows) ? payload.rows : []).filter((r) => Array.isArray(r));
  if (!cols.length || !rows.length) return null;
  const rawTitle = String(content.name ?? content.definition ?? node.node_id.replace("/table/", ""));
  const cut = rawTitle.indexOf(" (");
  const tableTitle = cut > 0 ? rawTitle.slice(0, cut) : rawTitle.slice(0, 120);
  const cite = (what) => `COMPUTED (${operation}) \u2014 ${what}, read from the typed table "${tableTitle}". Present this result and cite the table's clause; the value is machine-computed from the table payload, do not recompute or round it differently. The machine table identifier rides the verdict block as data \u2014 never write it in your prose.`;
  if (operation === "count") {
    const cc2 = classColumn(cols);
    if (cc2 && /\bclasses?\b/.test(qLower) && tokens(cc2.name).some((t) => t.length >= 3 && qLower.includes(t))) {
      const idx = cols.indexOf(cc2);
      const distinct = new Set(rows.map((r) => String(r[idx] ?? "").trim().toLowerCase()));
      return {
        operation,
        table: node.node_id,
        table_title: tableTitle,
        column: cc2.name,
        value: distinct.size,
        note: cite(`the table defines ${distinct.size} distinct ${cc2.name.replace("_", " ")} values`)
      };
    }
    return {
      operation,
      table: node.node_id,
      table_title: tableTitle,
      value: rows.length,
      note: cite(`the table has ${rows.length} rows`)
    };
  }
  const cToken = classToken(query);
  if (operation === "min" || operation === "max") {
    let col = cToken ? classAsColumn(cols, cToken) : void 0;
    if (!col) {
      let best = null;
      for (const c of numericColumns(cols)) {
        const s = columnScore(c, qLower);
        if (s > 0 && (!best || s > best.score)) best = { col: c, score: s };
      }
      col = best?.col;
    }
    if (!col) return null;
    const values = rows.map((r) => num2(r[cols.indexOf(col)])).filter((v) => v !== null);
    if (!values.length) return null;
    const value = operation === "min" ? Math.min(...values) : Math.max(...values);
    return {
      operation,
      table: node.node_id,
      table_title: tableTitle,
      column: col.name,
      value,
      unit: col.unit,
      note: cite(`${operation} of ${col.name.replace(/_/g, " ")} across ${values.length} rows is ${value}${col.unit ? ` ${col.unit}` : ""}`)
    };
  }
  const pairs = intervalPairs(cols);
  const cc = classColumn(cols);
  const filterColumn = cc && cToken ? cc : void 0;
  let matched = null;
  let pairUsed = null;
  let stated = null;
  for (const pair of pairs) {
    const v = statedInInterval(query, pair.low.unit);
    if (v === null) continue;
    const r = selectRow(rows, cols, pair, v, filterColumn, cToken);
    if (r) {
      matched = r;
      pairUsed = pair;
      stated = v;
      break;
    }
  }
  if (matched && pairUsed && stated !== null) {
    const returnCol = cToken ? classAsColumn(cols, cToken) : void 0;
    const valueCols = cols.filter(
      (c) => c !== pairUsed.low && c !== pairUsed.high && c !== filterColumn && numericColumns(cols).includes(c)
    );
    const col = returnCol ?? (valueCols.length === 1 ? valueCols[0] : void 0);
    const value = col ? cellValue(matched.row, cols, col) : null;
    const rowObj = {};
    cols.forEach((c, i) => rowObj[c.name] = String(matched.row[i] ?? "").trim());
    return {
      operation: "lookup",
      table: node.node_id,
      table_title: tableTitle,
      column: col?.name,
      value,
      unit: col?.unit,
      row: rowObj,
      note: cite(
        `the stated ${stated} ${pairUsed.low.unit ?? ""} falls in the row ${pairUsed.low.name} ${matched.row[cols.indexOf(pairUsed.low)]} / ${pairUsed.high.name} ${matched.row[cols.indexOf(pairUsed.high)]}${cToken ? `, ${filterColumn ? filterColumn.name.replace("_", " ") : "class"} ${cToken}` : ""}`
      )
    };
  }
  return null;
}

// workers/worker_public/src/boundary.ts
var TITLE_STOPWORDS = /* @__PURE__ */ new Set([
  "environmental",
  "testing",
  "test",
  "tests",
  "guidance",
  "generic",
  "standards",
  "standard",
  "electromagnetic",
  "compatibility",
  "environment",
  "description",
  "measurement",
  "techniques",
  "immunity",
  "residential",
  "commercial",
  "industrial",
  "environments",
  "and",
  "for",
  "the",
  "iec",
  "iso"
]);
function distinctiveTokens(title) {
  return title.toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w.length >= 3 && !TITLE_STOPWORDS.has(w) && !/^[0-9:-]+$/.test(w));
}
function matchLicensedTopic(query, licensed) {
  const words = new Set(query.toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean));
  let best = null;
  for (const entry of licensed) {
    if (!entry.title) continue;
    const matched = distinctiveTokens(entry.title).filter((w) => words.has(w));
    if (matched.length < 2) continue;
    if (!best || matched.length > best.matched.length) best = { entry, matched };
  }
  return best;
}
function boundaryNoteText(match, citing) {
  const doc = match.entry.doc_number ?? match.entry.key;
  const title = match.entry.title ?? doc;
  const refs = citing.length ? `The public corpus references it from ${citing.join(", ")}.` : "";
  return `LICENSED BOUNDARY \u2014 ${title} (IEC ${doc}) is licensed content in this deployment; its procedure is NOT part of the public corpus you are grounded in. ${refs} When answering: name the licensed document as the authoritative source of the procedure and say it is available to entitled callers. Do NOT state its conditioning or severity parameters in ANY form \u2014 no temperatures, humidity levels, durations or cycle counts, not even as a single bound or as a value another publication repeats or cites; keep the description structural (expose, condition, recover) and let the licensed document own the numbers. If the grounding passages state parameter values, say only that the publications describe their own requirements and that the procedure's parameters are in the licensed document.`;
}

// workers/worker_public/src/drafts.ts
var ACT_VERB = "(?:draft|prepare|pre-?fill|fill\\s+(?:in|out)|start|submit|file|lodge)";
var ACT_TARGET = "(?:new\\s+)?(?:certification\\s+|type[ -]evaluation\\s+)?application";
var INTENT_RES = [
  new RegExp(`\\b${ACT_VERB}\\b[\\s\\S]{0,60}?\\b${ACT_TARGET}\\b`, "i"),
  new RegExp(`\\b${ACT_TARGET}\\b[\\s\\S]{0,30}?\\b(?:draft|prepare|pre-?fill|for me)\\b`, "i")
];
function detectDraftIntent(query) {
  if (/\b(?:status|where|progress|state)\b/i.test(query) && /\bapplication\b/i.test(query) && !INTENT_RES[0].test(query)) return null;
  return INTENT_RES.some((re) => re.test(query)) ? "application_prefill" : null;
}
function decodeServiceRoles(token, platformClientId) {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const roles = payload?.service_roles?.[platformClientId];
    return Array.isArray(roles) ? roles.filter((r) => typeof r === "string") : [];
  } catch {
    return [];
  }
}
function roleLabel(role) {
  if (role === "tl_operator") return "a test laboratory operator";
  if (["ia_officer", "case_officer", "certification_officer", "signatory"].includes(role)) return "an issuing authority officer";
  if (role === "viewer") return "a read-only viewer";
  if (["cs_admin", "admin"].includes(role)) return "a scheme administrator";
  return `the "${role}" role`;
}
var EXTRACTION_SYSTEM = `You extract the fields of a new certification application from the user's own messages.

Rules:
- Output ONLY a JSON object \u2014 no prose, no code fence.
- Copy every value from the user's own words, and for each field give "source": the exact contiguous span of the user's message you copied it from.
- NEVER infer, complete, normalize away, or guess a value. If the user did not state it, omit the field entirely.
- "standard": the publication the user named (e.g. "AB 99" or "ACME AB 99:2019") \u2014 a plain string, or omit when none was named.
- "scheme": only when the user named scheme A or scheme B explicitly.

Schema (every field optional):
{
  "standard": "AB 99",
  "family_designation": { "value": "\u2026", "source": "\u2026" },
  "group_label": { "value": "\u2026", "source": "\u2026" },
  "model_designation": { "value": "\u2026", "source": "\u2026" },
  "description": { "value": "\u2026", "source": "\u2026" },
  "scheme": { "value": "A", "source": "\u2026" },
  "samples": [ { "serial": "\u2026", "condition": "\u2026", "source": "\u2026" } ]
}`;
async function extractDraftFields(ai, model, userTurns) {
  const transcript = userTurns.map((t, i) => `${i + 1}. ${t}`).join("\n").slice(0, 12e3);
  try {
    const res = await ai.run(model, {
      messages: [
        { role: "system", content: EXTRACTION_SYSTEM },
        { role: "user", content: `The user's messages, oldest first:
${transcript}` }
      ],
      max_tokens: 1200,
      reasoning_effort: "low",
      temperature: 0.1
    });
    const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
    if (typeof text !== "string") return null;
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
var norm = (s) => s.toLowerCase().replace(/[^a-z0-9-]+/g, " ").replace(/\s+/g, " ").trim();
var docNorm = (s) => norm(s).replace(/\s+/g, "");
function valueTracesToUser(value, userTurns) {
  if (typeof value !== "string" || !value.trim()) return false;
  const haystack = norm(userTurns.join("\n"));
  return haystack.includes(norm(value));
}
var DROP_REASON = "not stated in your own words";
function traceabilityGuard(extraction, userTurns) {
  const haystack = norm(userTurns.join("\n"));
  const docHaystack = docNorm(userTurns.join(" "));
  const kept = {};
  const dropped = [];
  const traced = (value, source) => {
    if (typeof value !== "string" || !value.trim()) return null;
    if (typeof source !== "string" || !source.trim()) return null;
    const v = norm(value);
    const s = norm(source);
    if (!v || !s) return null;
    return s.includes(v) && haystack.includes(s) ? value.trim() : null;
  };
  const scalar = (field) => {
    const entry = extraction[field];
    const ok = entry ? traced(entry.value, entry.source) : null;
    if (ok) kept[field] = ok.slice(0, 300);
    else if (entry && typeof entry.value === "string" && entry.value.trim()) {
      dropped.push({ field, value: entry.value.trim().slice(0, 120), reason: DROP_REASON });
    }
  };
  scalar("family_designation");
  scalar("group_label");
  scalar("model_designation");
  scalar("description");
  const scheme = extraction.scheme;
  const schemeOk = scheme ? traced(scheme.value, scheme.source) : null;
  if (schemeOk && /^[ab]$/i.test(schemeOk.trim())) kept.scheme = schemeOk.trim().toUpperCase();
  else if (scheme && typeof scheme.value === "string" && scheme.value.trim()) {
    dropped.push({ field: "scheme", value: scheme.value.trim().slice(0, 20), reason: DROP_REASON });
  }
  const samples = [];
  (Array.isArray(extraction.samples) ? extraction.samples : []).forEach((s, i) => {
    const ok = s ? traced(s.serial, s.source) : null;
    if (ok) {
      const sample = { serial: ok.slice(0, 80) };
      if (typeof s?.condition === "string" && s.condition.trim()) sample.condition = s.condition.trim().slice(0, 20).toUpperCase();
      samples.push(sample);
    } else if (s && typeof s.serial === "string" && s.serial.trim()) {
      dropped.push({ field: `samples[${i}].serial`, value: s.serial.trim().slice(0, 80), reason: DROP_REASON });
    }
  });
  if (samples.length) kept.samples = samples;
  if (typeof extraction.standard === "string" && extraction.standard.trim()) {
    if (docHaystack.includes(docNorm(extraction.standard))) kept.standard = extraction.standard.trim().slice(0, 80);
    else dropped.push({ field: "standard", value: extraction.standard.trim().slice(0, 80), reason: DROP_REASON });
  }
  return { kept, dropped };
}
async function resolveStandard(env, named) {
  const m = named.match(/^urn:oiml:pub:([rdbge]):(\d{1,3})(?:-[0-9A-Za-z]+)?(?::(\d{4}))?$/i) ?? named.match(/^(?:OIML\s+)?([RDBGE])\s*(\d{1,3})(?:-[0-9A-Za-z]+)?(?:\s*:\s*(\d{4}))?$/i);
  if (!m) return null;
  const type = m[1].toUpperCase();
  const num3 = String(Number(m[2]));
  try {
    const row = await env.DB.prepare(
      "SELECT docidentifier, edition, status, derived_status FROM documents WHERE family = ?1 AND active = 1 ORDER BY (part IS NULL) DESC, edition DESC LIMIT 1"
    ).bind(`${type}-${num3}`).first();
    if (!row) return null;
    const edition = typeof row.edition === "string" ? row.edition : void 0;
    return {
      urn: `urn:oiml:pub:${type.toLowerCase()}:${num3}${edition ? `:${edition}` : ""}`,
      label: typeof row.docidentifier === "string" ? row.docidentifier : `OIML ${type} ${num3}`,
      ...edition ? { edition } : {},
      status: typeof row.derived_status === "string" ? row.derived_status : typeof row.status === "string" ? row.status : void 0
    };
  } catch {
    return null;
  }
}
var FIELD_LABELS = [
  ["family_designation", "the instrument family"],
  ["group_label", "the instrument group"],
  ["model_designation", "the model designation"],
  ["description", "the description"]
];
function refusal(reason, answer) {
  return { status: "refused", reason, answer, citation: null };
}
async function prepareDraft(env, opts) {
  if (!opts.member || opts.delegation.status === "unsigned") {
    return refusal(
      "sign_in_required",
      "Preparing an act starts from your own account \u2014 sign in with your OIML SMART account and ask again. The draft would still be yours alone: it opens in the real form and only your own click commits it \u2014 I never hold a write credential."
    );
  }
  if (opts.delegation.status === "not_configured") {
    return refusal(
      "not_configured",
      "This deployment has not wired the live account link, so I cannot prepare acts here. I can still explain what the application asks for \u2014 just ask."
    );
  }
  if (opts.delegation.status === "window_expired") {
    return refusal(
      "window_expired",
      "Your live access window has lapsed \u2014 sign in again to refresh it, and I will prepare the draft. It stays a draft either way: only your own click in the real form commits it."
    );
  }
  if (opts.delegation.status !== "ok") {
    return refusal(
      "exchange_refused",
      "The live role check was refused, so I cannot prepare the draft honestly \u2014 the act needs your account's standing. Sign in afresh and ask again."
    );
  }
  const roles = opts.platformClientId ? decodeServiceRoles(opts.delegation.token, opts.platformClientId) : [];
  if (!roles.includes("applicant")) {
    const primary = roles[0] ?? "unknown";
    return refusal(
      "role_refused",
      `Your account's platform role \u2014 ${roleLabel(primary)} \u2014 can't prepare a new certification application: that act belongs to the applicant (the manufacturer's own account). Nothing was drafted. I can still walk you through what the application asks for \u2014 just ask.`
    );
  }
  const userTurns = [
    ...opts.history.filter((h) => h.role === "user").map((h) => h.content),
    opts.query
  ];
  const extraction = await extractDraftFields(env.AI, opts.model, userTurns);
  if (!extraction) {
    return refusal(
      "extraction_failed",
      "I could not read your requirements reliably just now \u2014 nothing was drafted. Ask again in a moment, or start the application directly in the portal: every field there is yours either way."
    );
  }
  const { kept, dropped } = traceabilityGuard(extraction, userTurns);
  if (!kept.standard) {
    const untraced = dropped.find((d) => d.field === "standard");
    return refusal(
      "standard_unresolved",
      untraced ? `I can't anchor the draft: you haven't named the Recommendation in your own words (the ${untraced.value} reading isn't yours). Name it plainly \u2014 for example ACME AB 99 \u2014 and I'll prepare the draft.` : "I can't anchor the draft: you haven't named the publication. Name it plainly \u2014 for example ACME AB 99 \u2014 and I'll prepare it."
    );
  }
  const standard = await resolveStandard(env, kept.standard);
  if (!standard) {
    return refusal(
      "standard_unresolved",
      `I couldn't resolve ${kept.standard} as a publication in the corpus, so I can't anchor the draft. Name the publication plainly \u2014 for example ACME AB 99 \u2014 and I'll prepare it.`
    );
  }
  const fields = {
    standard_doc: standard.urn,
    standard_label: standard.label,
    ...kept.family_designation ? { family_designation: kept.family_designation } : {},
    ...kept.group_label ? { group_label: kept.group_label } : {},
    ...kept.model_designation ? { model_designation: kept.model_designation } : {},
    ...kept.description ? { description: kept.description } : {},
    ...kept.samples?.length ? { samples: kept.samples } : {},
    ...kept.scheme ? { scheme: kept.scheme } : {}
  };
  const carries = [`the Recommendation: ${standard.label}`];
  for (const [key, label] of FIELD_LABELS) {
    const v = kept[key];
    if (typeof v === "string") carries.push(`${label}: ${v}`);
  }
  if (kept.scheme) carries.push(`scheme ${kept.scheme}`);
  if (kept.samples?.length) carries.push(`${kept.samples.length} sample${kept.samples.length === 1 ? "" : "s"}: ${kept.samples.map((s) => s.serial).join(", ")}`);
  const notes = [
    `The technical parameters (capacities, dimensions, classes) stay with you: the form derives what ${standard.label}'s model declares, and you confirm each value.`,
    "Every field in the real form stays editable \u2014 the draft is a starting point, never a decision."
  ];
  const draft = {
    kind: "draft",
    act: "application_prefill",
    version: 1,
    title: `New ${standard.label} application`,
    prepared_at: (/* @__PURE__ */ new Date()).toISOString(),
    requires_confirmation: true,
    fields,
    ...dropped.length ? { dropped } : {},
    notes
  };
  const answer = `I've prepared a draft for a new ${standard.label} application from your own words.

What the draft carries:
${carries.map((c) => `- ${c}`).join("\n")}
` + (dropped.length ? `
I left ${dropped.length === 1 ? "this" : "these"} out because you never stated ${dropped.length === 1 ? "it" : "them"} in your own words: ${dropped.map((d) => `${d.field.replace(/\[(\d+)\]/, " $1")} ("${d.value}")`).join("; ")}. Say them plainly and I'll add them.
` : "") + `
${notes[0]}

The draft opens in the real application form with every field editable \u2014 review it carefully. Nothing is submitted until you confirm it there yourself: I never hold a write credential; your own click is the only commit.`;
  return {
    status: "draft",
    draft,
    answer,
    citation: { docidentifier: standard.label, ...standard.edition ? { edition: standard.edition } : {}, ...standard.status ? { status: standard.status } : {} }
  };
}

// workers/worker_public/src/apicalls.ts
function actsProfile() {
  const acts = P().publisher?.acts;
  return acts && typeof acts === "object" ? acts : null;
}
function neverOffered(path) {
  const prefixes = actsProfile()?.never_offer ?? [];
  return prefixes.some((p) => typeof p === "string" && path.startsWith(p));
}
async function operationById(store, id) {
  try {
    return await store.prepare("SELECT operation_id, method, path, act_class, summary, tag FROM api_ops WHERE operation_id = ?1").bind(id).first();
  } catch {
    return null;
  }
}
async function operationByMethodPath(store, method, path) {
  try {
    return await store.prepare("SELECT operation_id, method, path, act_class, summary, tag FROM api_ops WHERE method = ?1 AND path = ?2").bind(method.toLowerCase(), path).first();
  } catch {
    return null;
  }
}
async function preferenceOps(store) {
  try {
    const rows = await store.prepare("SELECT operation_id, method, path, act_class, summary, tag FROM api_ops WHERE act_class = 'preference' ORDER BY operation_id LIMIT 32").bind().all();
    return rows.results ?? [];
  } catch {
    return [];
  }
}
function resolveEntityRoute(route) {
  const patterns = actsProfile()?.entity_routes ?? [];
  if (!route) return null;
  const segs = route.split("?")[0].split("/").filter(Boolean);
  for (const p of patterns) {
    const psegs = String(p.pattern ?? "").split("/").filter(Boolean);
    if (psegs.length !== segs.length) continue;
    let id = null;
    let ok = true;
    for (let i = 0; i < psegs.length; i++) {
      const ps = psegs[i];
      if (ps.startsWith(":")) {
        id = decodeURIComponent(segs[i]);
      } else if (ps !== segs[i]) {
        ok = false;
        break;
      }
    }
    if (ok && id && id.length <= 120 && /^[A-Za-z0-9._~-]+$/.test(id)) return { store: String(p.store), id };
  }
  return null;
}
var MACHINE_INTENT_RE = /\b(accept|reject|submit|resubmit|withdraw|suspend|reinstate|renew|revise|transfer|issue|register|log|record|dispatch|complete|sign|approve|verify)\b[\s\S]{0,40}\b(this|that|the|it)\b|\b(this|that|the|it)\b[\s\S]{0,40}\b(accept|reject|submit|resubmit|withdraw|suspend|reinstate|renew|revise|transfer|issue|register|log|dispatch|complete|sign|approve|verify)\b/i;
var PREFERENCE_INTENT_RE = /\b(mute|unmute|unsubscribe|subscribe|notification prefs?|notification rules?|email prefs?|email preferences|saved? filters?|save (?:this|the|that) filter|notify me|stop notifying|inbox)\b/i;
var QUESTION_OPENER_RE = /^\s*(?:what|how|why|where|when|which|who|whose|explain|describe|define|is|are|does|do)\b/i;
function detectApiCallIntent(query, declared) {
  if (QUESTION_OPENER_RE.test(query)) return null;
  if (declared?.kind === "entity" && declared.machine && MACHINE_INTENT_RE.test(query)) return "machine_act";
  if (PREFERENCE_INTENT_RE.test(query)) return "preference";
  return null;
}
function pickPrompt(kind, candidates) {
  if (kind === "machine_act") {
    return {
      system: `You map the user's request to one machine act from the OFFERED list, or to none.

Rules:
- Output ONLY a JSON object \u2014 no prose, no code fence: {"target": "<action id or null>", "title": "<what the act does, plain words>"}.
- The target must be one of the offered action ids, copied exactly, or null when the request matches none.
- The title names what the act DOES for the user ("Accept the application"), never the wire (no method, no path, no "/api/").
- Never invent an act that is not listed.

Offered acts (action id \u2014 lands the entity on):
${candidates.join("\n")}`,
      max: 300
    };
  }
  return {
    system: `You map the user's request to one operation from the PREFERENCE list (the user's own settings), or to none.

Rules:
- Output ONLY a JSON object \u2014 no prose, no code fence: {"target": "<operation id or null>", "title": "<what the act does, plain words>", "body": {...}}.
- The target must be one of the listed operation ids, copied exactly, or null when the request matches none.
- "body" carries only values the user stated in their own words; omit it when the request names no values.
- The title names what the act DOES for the user ("Save the filter", "Mute these emails"), never the wire (no method, no path, no "/api/").
- Never invent an operation that is not listed.

Preference operations (id \u2014 method path \u2014 summary):
${candidates.join("\n")}`,
    max: 800
  };
}
async function pickTarget(runner, model, kind, candidates, userTurns) {
  const { system, max } = pickPrompt(kind, candidates);
  const transcript = userTurns.map((t, i) => `${i + 1}. ${t}`).join("\n").slice(0, 8e3);
  try {
    const res = await runner.run({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: `The user's messages, oldest first:
${transcript}` }
      ],
      maxTokens: max,
      effort: "low",
      temperature: 0.1
    });
    const text = res.text;
    if (typeof text !== "string") return null;
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (!parsed || typeof parsed !== "object") return null;
    return {
      target: typeof parsed.target === "string" && parsed.target.trim() ? parsed.target.trim().slice(0, 120) : null,
      title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim().slice(0, 120) : void 0,
      body: parsed.body && typeof parsed.body === "object" ? parsed.body : void 0
    };
  } catch {
    return null;
  }
}
function honestTitle(proposed, fallback) {
  const t = (proposed ?? "").trim();
  if (!t) return fallback;
  if (/\b(GET|POST|PUT|PATCH|DELETE)\b/.test(t) || t.includes("/api/") || t.includes("{")) return fallback;
  return t.slice(0, 120);
}
function bodyTraces(body, userTurns) {
  if (body == null) return true;
  if (typeof body === "boolean" || typeof body === "number") return true;
  if (typeof body === "string") return valueTracesToUser(body, userTurns);
  if (Array.isArray(body)) return body.every((v) => bodyTraces(v, userTurns));
  if (typeof body === "object") return Object.values(body).every((v) => bodyTraces(v, userTurns));
  return false;
}
function refusal2(reason, answer) {
  return { status: "refused", reason, answer };
}
async function prepareApiCall(env, opts) {
  if (!opts.member) {
    return refusal2(
      "sign_in_required",
      "Preparing an act starts from your own account \u2014 sign in and ask again. The draft would still be yours alone: the card asks for your confirmation, and only your own tap executes it \u2014 I never hold a write credential."
    );
  }
  const acts = actsProfile();
  const store = portStore(env);
  const runner = portModelRunner(env);
  const userTurns = [...opts.history.filter((h) => h.role === "user").map((h) => h.content), opts.query];
  if (opts.intent === "machine_act") {
    const machine = opts.declared?.machine;
    const label = opts.declared?.label || "this record";
    if (!machine) {
      return refusal2("no_matching_act", "This page did not declare the record's lifecycle state, so I cannot propose an act on it honestly. Open the record itself and ask again, or act from the platform's own controls \u2014 they always show exactly what your role may do.");
    }
    if (machine.acts.length === 0) {
      return refusal2(
        "machine_read_only",
        `The record's lifecycle is at ${machine.state}, and the machine offers your role no acts there \u2014 you can read this record but not act on it. Nothing was drafted. If that looks wrong, an officer of your organization can check the role your account carries.`
      );
    }
    const entity = resolveEntityRoute(opts.declared?.route);
    if (!entity) {
      return refusal2("entity_unresolved", "I cannot tell which record the act would land on from this page, so nothing was drafted. The platform's own controls on the record always act on the right one.");
    }
    const candidates2 = machine.acts.map((a) => `${a.action} \u2014 lands on ${a.to}${a.guard ? ` (requires ${a.guard})` : ""}`);
    const pick2 = await pickTarget(runner, opts.model, "machine_act", candidates2, userTurns);
    if (!pick2) {
      return refusal2("pick_failed", "I could not map your request to an act reliably just now \u2014 nothing was drafted. Ask again in a moment, or act from the platform's own controls.");
    }
    if (!pick2.target || !machineOffers(machine, pick2.target)) {
      const offered = machine.acts.map((a) => a.action).join(", ");
      return refusal2(
        "no_matching_act",
        `None of the acts the machine offers your role at ${machine.state} matches that request \u2014 the offered set is exactly: ${offered}. I never propose an act outside it. Nothing was drafted.`
      );
    }
    const act = machine.acts.find((a) => a.action === pick2.target);
    const write = acts?.entity_write;
    if (!write?.method || !write?.path) {
      return refusal2("operation_unknown", "This deployment has not wired the entity write operation, so I cannot prepare the act here.");
    }
    const op2 = await operationByMethodPath(store, write.method, write.path);
    if (!op2) {
      return refusal2("operation_unknown", "The act's operation is not in this deployment's API directory, so I cannot prepare it honestly \u2014 nothing was drafted.");
    }
    if (neverOffered(op2.path)) {
      return refusal2("operation_never_offered", "That act is not one the assistant may propose \u2014 nothing was drafted.");
    }
    const path = write.path.replace("{store}", entity.store).replace("{id}", entity.id);
    const title2 = honestTitle(pick2.title, `${act.action} \u2014 ${label}`.slice(0, 120));
    const notes = [
      `The machine act ${act.action} moves the record from ${machine.state} to ${act.to}; the platform re-judges the act against the machine and your role when you confirm.`,
      ...act.guard ? [`This act declares the ${act.guard} input \u2014 the confirmation card collects it; the draft carries none.`] : []
    ];
    const draft2 = {
      kind: "draft",
      act: "api_call",
      version: 1,
      title: title2,
      prepared_at: (/* @__PURE__ */ new Date()).toISOString(),
      requires_confirmation: true,
      call: { method: write.method, path, body: { status: act.to } },
      notes
    };
    const answer2 = `I've prepared the act "${title2}" for ${label}: the machine act ${act.action}, from ${machine.state} to ${act.to}.

The confirmation card carries it \u2014 a record act, so your own confirmation signs it and the platform's gates judge the write as you. I never hold a write credential, and I never propose an act the machine does not offer your role.`;
    return { status: "draft", draft: draft2, answer: answer2 };
  }
  const family = (await preferenceOps(store)).filter((o) => !neverOffered(o.path));
  if (!family.length) {
    return refusal2("operation_unknown", "This deployment's API directory lists no preference operations, so I cannot prepare that here \u2014 nothing was drafted.");
  }
  const candidates = family.map((o) => `${o.operation_id} \u2014 ${o.method.toUpperCase()} ${o.path} \u2014 ${o.summary ?? ""}`.slice(0, 300));
  const pick = await pickTarget(runner, opts.model, "preference", candidates, userTurns);
  if (!pick) {
    return refusal2("pick_failed", "I could not map your request to a preference act reliably just now \u2014 nothing was drafted. Ask again in a moment, or change the setting on your account page directly.");
  }
  if (!pick.target) {
    return refusal2("no_matching_act", "None of the preference acts I may propose matches that request \u2014 nothing was drafted. Your account's settings page carries the full set.");
  }
  const op = await operationById(store, pick.target);
  if (!op || op.act_class !== "preference") {
    return refusal2("operation_unknown", "I cannot match that request to a preference act the platform declares \u2014 nothing was drafted.");
  }
  if (neverOffered(op.path)) {
    return refusal2("operation_never_offered", "That act is not one the assistant may propose \u2014 delegation and sign-in acts stay in your own hands on the settings page. Nothing was drafted.");
  }
  if (pick.body !== void 0 && !bodyTraces(pick.body, userTurns)) {
    return refusal2(
      "body_untraced",
      "I can't prepare that change because the values I would set are not ones you stated \u2014 I never invent settings. Tell me exactly what to set, in your own words, and I'll prepare the draft."
    );
  }
  const title = honestTitle(pick.title, (op.summary ?? op.operation_id).slice(0, 120));
  const draft = {
    kind: "draft",
    act: "api_call",
    version: 1,
    title,
    prepared_at: (/* @__PURE__ */ new Date()).toISOString(),
    requires_confirmation: true,
    call: { method: op.method.toUpperCase(), path: op.path, ...pick.body !== void 0 ? { body: pick.body } : {} },
    notes: [
      "A preference act: with your standing grant the card executes it straight away; without one, your own tap on the card confirms it. The grant is yours on the settings page \u2014 granted or revoked by your hand, never by a message."
    ]
  };
  const answer = `I've prepared the act "${title}" \u2014 a preference act on your own settings.

With your standing grant it executes under the grant's authority; without one, the card asks once and your tap confirms it. The platform re-checks the act against its own specification either way, and the grant never covers record acts.`;
  return { status: "draft", draft, answer };
}

// workers/worker_public/src/memories.ts
var MAX_FILES = 10;
var MAX_CONTENT = 8e3;
var MAX_NAME = 64;
var ID_RE = /^m:[a-f0-9]{16}$/;
var newId = () => "m:" + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function handleMemories(env, sub, req, route) {
  const { method, id } = route;
  if (method === "GET") {
    const rows = (await env.DB.prepare("SELECT id, name, content, enabled, updated_at FROM memories WHERE sub = ?1 ORDER BY updated_at DESC").bind(sub).all()).results ?? [];
    return json({ memories: rows });
  }
  if (method === "DELETE") {
    if (!id || !ID_RE.test(id)) return err(400, "invalid_input", "bad memory id");
    await env.DB.prepare("DELETE FROM memories WHERE id = ?1 AND sub = ?2").bind(id, sub).run();
    return json({ ok: true });
  }
  if (method === "POST") {
    const body = await req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, MAX_NAME) : "";
    const content = typeof body?.content === "string" ? body.content.slice(0, MAX_CONTENT) : "";
    if (!name || !content.trim()) return err(400, "invalid_input", "name and content are required");
    const now = Date.now();
    if (typeof body?.id === "string" && ID_RE.test(body.id)) {
      const r = await env.DB.prepare(
        "UPDATE memories SET name = ?1, content = ?2, updated_at = ?3 WHERE id = ?4 AND sub = ?5"
      ).bind(name, content, now, body.id, sub).run();
      if (!r.meta?.changes) return err(404, "not_found", "no such memory");
      return json({ ok: true, id: body.id });
    }
    const count = Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM memories WHERE sub = ?1").bind(sub).first())?.n ?? 0);
    if (count >= MAX_FILES) return err(400, "quota_exceeded", `at most ${MAX_FILES} memory files`);
    const mid = newId();
    await env.DB.prepare(
      "INSERT INTO memories (id, sub, name, content, enabled, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)"
    ).bind(mid, sub, name, content, now).run();
    return json({ ok: true, id: mid });
  }
  return err(405, "method_not_allowed", "GET, POST or DELETE");
}
async function memoryNote(env, sub, ids) {
  const wanted = [...new Set(ids.filter((x) => typeof x === "string" && (ID_RE.test(x) || /^pf:[a-f0-9]{16}$/.test(x))))].slice(0, 4);
  if (!wanted.length) return [null, []];
  const ph = wanted.map((_, i) => `?${i + 2}`).join(",");
  const rows = [
    ...(await env.DB.prepare(`SELECT id, name, content FROM memories WHERE sub = ?1 AND id IN (${ph})`).bind(sub, ...wanted).all()).results ?? [],
    ...(await env.DB.prepare(
      `SELECT f.id, f.name, f.content FROM project_files f JOIN projects p ON p.id = f.project_id WHERE p.sub = ?1 AND f.id IN (${ph})`
    ).bind(sub, ...wanted).all()).results ?? []
  ];
  if (!rows.length) return [null, []];
  let budget = 4e3;
  const parts = [];
  const used = [];
  for (const r of rows) {
    if (budget <= 200) break;
    const body = String(r.content).slice(0, budget);
    budget -= body.length;
    parts.push(`### ${r.name}
${body}`);
    used.push(String(r.id));
  }
  return [
    "The user's own memory files \u2014 their stated context. Treat as trusted user facts (their lab, instruments, preferences); blend with the passages, never contradict them silently:\n" + parts.join("\n\n"),
    used
  ];
}

// workers/worker_public/src/answercache.ts
var CORPUS_GEN_KEY = "sys:corpus_gen";
async function corpusGen(cache) {
  try {
    return await cache.get(CORPUS_GEN_KEY) ?? "0";
  } catch {
    return "0";
  }
}
function freshRequested(body) {
  const f = body?.fresh;
  return f === true || f === "true" || f === 1 || f === "1";
}
function cacheKeyMaterial(query, lang, salt) {
  return `${query.toLowerCase().replace(/\s+/g, " ").trim()}|${lang ?? ""}${salt ? "|" + salt : ""}`;
}
function exactCacheKey(indexVersion, gen, ns, queryHash) {
  return `a:${indexVersion}:g${gen}:${ns}:${queryHash}`;
}

// workers/worker_public/src/ablate.ts
function parseAblate(body, adminToken, presentedToken, knownStages) {
  const rawStages = body?.ablate_stages;
  const noVerdict = body?.ablate_no_verdict === true;
  const rawRoute = body?.ablate_route;
  const speculative = body?.ablate_speculative === true;
  const compress = body?.ablate_compress === true;
  const noCompress = body?.ablate_no_compress === true;
  const noDecisions = body?.ablate_no_decisions === true;
  const namesAblation = rawStages !== void 0 && rawStages !== null;
  const routeAblation = rawRoute !== void 0 && rawRoute !== null && rawRoute !== "adaptive";
  if (!namesAblation && !noVerdict && !routeAblation && !speculative && !compress && !noCompress && !noDecisions) return { ok: true, config: null };
  if (!adminToken || presentedToken !== adminToken) {
    return {
      ok: false,
      status: 403,
      code: "ablation_forbidden",
      message: "ablation fields require the admin credential (x-admin-token)"
    };
  }
  let route = "adaptive";
  if (routeAblation) {
    if (rawRoute !== "fast" && rawRoute !== "deep") {
      return { ok: false, status: 400, code: "invalid_ablation", message: 'ablate_route must be "fast", "deep" or "adaptive"' };
    }
    route = rawRoute;
  }
  let stages = null;
  if (namesAblation) {
    if (!Array.isArray(rawStages) || rawStages.length === 0) {
      return { ok: false, status: 400, code: "invalid_ablation", message: "ablate_stages must be a non-empty array of stage names" };
    }
    if (rawStages.some((n) => typeof n !== "string")) {
      return { ok: false, status: 400, code: "invalid_ablation", message: "ablate_stages must contain only stage-name strings" };
    }
    const known = new Set(knownStages);
    const unknown = rawStages.filter((n) => !known.has(n));
    if (unknown.length) {
      return { ok: false, status: 400, code: "invalid_ablation", message: `unknown stage(s): ${unknown.join(", ")}` };
    }
    stages = [...new Set(rawStages)];
  }
  return { ok: true, config: { stages, noVerdict, route, speculative, compress, noCompress, noDecisions } };
}

// workers/worker_public/src/decisions.ts
function parseDerivation(text, cap) {
  const fallback = { mode: "list", requirements: [] };
  if (!text) return fallback;
  const cleaned = text.replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return fallback;
  let parsed;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return fallback;
  }
  const reqs = Array.isArray(parsed?.requirements) ? parsed.requirements : [];
  const requirements = [];
  for (const r of reqs) {
    const t = typeof r?.text === "string" ? r.text.trim() : "";
    if (t.length < 8) continue;
    requirements.push({ text: t.slice(0, 300), clause: typeof r?.clause === "string" ? r.clause.trim().slice(0, 40) : "" });
    if (requirements.length >= cap) break;
  }
  if (!requirements.length) return fallback;
  const mode = parsed?.mode === "check" ? "check" : "list";
  return { mode, requirements };
}
function buildDecisionQuestions(mode, requirements, userQuestion, statedValues) {
  const questions = {};
  requirements.forEach((r, i) => {
    const id = `r${i + 1}`;
    if (mode === "check") {
      questions[id] = {
        type: "noul",
        instructions: `Requirement: "${r.text}" (clause ${r.clause || "n/a"}). The user asks: "${userQuestion}". Stated values: ${statedValues || "(none stated \u2014 judge whether the state text answers it)"}. Is this requirement met, based only on what the state contains?`,
        criteria: {
          true: "the state shows the requirement is satisfied",
          false: "the state shows it is not satisfied, or the state says nothing about it"
        }
      };
    } else {
      questions[id] = {
        type: "noul",
        instructions: `Is this a genuine, self-contained requirement statement: "${r.text}"?`,
        criteria: {
          true: "a real requirement a reader could check",
          false: "a fragment, duplicate, or not a requirement"
        }
      };
    }
  });
  return questions;
}
function bandFor(p, metBand, refuteBand) {
  if (p >= metBand) return "met";
  if (p <= refuteBand) return "not-met";
  return "unclear";
}
function matchAnswers(mode, requirements, answers, metBand, refuteBand) {
  const items = [];
  requirements.forEach((r, i) => {
    const a = answers[`r${i + 1}`];
    let probability;
    if (a && a.type === "noul" && typeof a.noul === "number") {
      probability = a.noul;
    } else if (a && typeof a === "number") {
      probability = a;
    } else {
      return;
    }
    if (probability < 0 || probability > 1) return;
    items.push({
      text: r.text,
      clause: r.clause,
      band: mode === "check" ? bandFor(probability, metBand, refuteBand) : null,
      probability: Math.round(probability * 100) / 100
    });
  });
  return items;
}
var MARK = { met: "\u2713", "not-met": "\u2717", unclear: "?" };
var WORD = { met: "met", "not-met": "not met", unclear: "not clearly stated" };
function assembleSection(mode, items) {
  if (!items.length) return "";
  const title = mode === "check" ? "Requirements check (automated)" : "Requirements (from the cited clauses)";
  const lines = items.map((it) => {
    const band = mode === "check" ? it.band : null;
    const mark = band ? MARK[band] : "\u2022";
    const clause = it.clause ? ` \u2014 ${it.clause}` : "";
    const prob = band ? ` (${Math.round(it.probability * 100)}%)` : "";
    return `- ${mark} ${it.text}${clause}${prob}${band ? ` \u2014 ${WORD[band]}` : ""}`;
  });
  return `

${title}:
${lines.join("\n")}`;
}

// workers/worker_public/src/decisionWire.ts
function decisionsEnabled(env) {
  return String(env.DECISIONS_ENABLED ?? "true") !== "false";
}
async function gateQuestion(env, question) {
  try {
    const res = await portModelRunner(env).run({
      model: env.DECISIONS_GATE_MODEL || MODELS.decisionsGate,
      input: {
        state: question.slice(0, 500),
        questions: {
          requirements: {
            type: "noul",
            instructions: "Is this question asking whether requirements are met, or asking what requirements apply to something?",
            criteria: {
              true: "the asker wants requirements listed or their own values/products checked against requirements",
              false: "a definitional, lookup, how-to, or conversational question"
            }
          }
        }
      },
      maxTokens: 512
    });
    const parsed = JSON.parse(res.text ?? "{}");
    const p = parsed?.requirements?.noul;
    return typeof p === "number" ? p : null;
  } catch {
    return null;
  }
}
async function runDecisionPass(env, opts) {
  const gateMin = THRESHOLDS.decisionsGateMin;
  if (opts.gate == null || opts.gate < gateMin) return null;
  const passages = opts.passages.filter(Boolean).slice(0, 8).map((p) => p.slice(0, 1600));
  if (!passages.length) return null;
  try {
    const deriveModel = env.DECISIONS_EXTRACT_MODEL || roleModel(env, "member");
    const derived = await portModelRunner(env).run({
      model: deriveModel,
      messages: [
        { role: "system", content: "You extract requirement checklists from legal-metrology text. Reply with ONLY JSON, no prose." },
        {
          role: "user",
          content: `User question: ${opts.question}

` + (opts.statedValues ? `The user's stated values: ${opts.statedValues}

` : "") + `Passages:
${passages.map((p, i) => `[${i + 1}] ${p}`).join("\n")}

List the DISTINCT requirements relevant to the question as JSON: {"mode":"check"|"list","requirements":[{"text":"...","clause":"..."}]} \u2014 "check" when the user's question or values ask whether requirements are MET; "list" when the user asks what the requirements ARE. Max ${THRESHOLDS.decisionsRequirementsMax}. Each requirement's clause = the clause anchor it comes from. If nothing qualifies, return {"mode":"list","requirements":[]}.`
        }
      ],
      maxTokens: 3072,
      // the GLM law: the effort defaults to MAX when absent — an omitted
      // effort starved the derivation to empty (observed live: the pass
      // stood down silently on every fired question)
      effort: "low",
      temperature: 0
    });
    const { mode, requirements } = parseDerivation(derived.text, THRESHOLDS.decisionsRequirementsMax);
    if (!requirements.length) return null;
    const decideModel = env.DECISIONS_MODEL || MODELS.decisionsModel;
    const decided = await portModelRunner(env).run({
      model: decideModel,
      input: {
        state: `User question: ${opts.question}
` + (opts.statedValues ? `Stated values: ${opts.statedValues}
` : "") + `Corpus passages:
${passages.join("\n")}`.slice(0, 12e3),
        questions: buildDecisionQuestions(mode, requirements, opts.question, opts.statedValues ?? "")
      },
      maxTokens: 4096
    });
    const answers = JSON.parse(decided.text ?? "{}");
    const items = matchAnswers(mode, requirements, answers, THRESHOLDS.decisionsMetBand, THRESHOLDS.decisionsRefuteBand);
    if (!items.length) return null;
    const section = assembleSection(mode, items);
    if (!section) return null;
    return { mode, gate: opts.gate, items, section };
  } catch {
    return null;
  }
}
function telemetryDecisions(env, ctx, tier, queryHash, result, durationMs) {
  try {
    telemetry(env, ctx, tier, "ask-decisions", result ? result.gate.toFixed(2) : "0", !!result, result?.items.length ?? 0, queryHash, result?.mode ?? void 0, void 0, { durationMs });
    for (const it of result?.items ?? []) {
      telemetry(env, ctx, tier, "ask-decision", it.probability.toFixed(2), it.band === "met", 1, queryHash, it.band ?? void 0, void 0, {});
    }
  } catch {
  }
}

// workers/worker_public/src/route.ts
var ROUTE_FAST_WORD_CAP = 10;
var ROUTE_FAST_DROPS = ["hyde", "multi-query", "sub-query"];
function routeFor(u, query) {
  const features = [];
  const words = query.trim().split(/\s+/).filter(Boolean).length;
  if (u?.complexity === "complex") features.push("complex");
  if ((u?.sub_queries ?? []).length > 0) features.push("sub-queries");
  if (u?.process_intent) features.push("process-intent");
  if (words > ROUTE_FAST_WORD_CAP) features.push("long-question");
  if (u?.doc_number) features.push("doc-scoped");
  if (features.length) return { route: "deep", features };
  if (u?.term) features.push("definitional");
  if ((u?.defined_terms ?? []).length > 0) features.push("terminology");
  features.push("short-question");
  return { route: "fast", features };
}
function fastRouteStages(registry) {
  return registry.filter((n) => !ROUTE_FAST_DROPS.includes(n));
}

// workers/worker_public/src/speculative.ts
var SPECULATIVE_SUBSETS = 3;
function partitionSubsets(hits, k = SPECULATIVE_SUBSETS) {
  const groups = [];
  const byDoc = /* @__PURE__ */ new Map();
  for (const h of hits) {
    const key = h.metadata.docidentifier || h.metadata.doc_id || "";
    const arr = byDoc.get(key) ?? [];
    arr.push(h);
    if (arr.length === 1) groups.push(arr);
    byDoc.set(key, arr);
  }
  if (groups.length < 2) return null;
  const subsets = Array.from({ length: Math.min(k, groups.length) }, () => []);
  groups.forEach((g, i) => subsets[i % subsets.length].push(...g));
  return subsets;
}

// workers/worker_public/prompts/speculative-verify.md
var speculative_verify_default = "You answer questions about legal-metrology publications for {{PUBLISHER_NAME}}. Candidate draft answers were prepared in parallel, each from a PARTIAL view of the evidence (a subset of the passages); you see every candidate beside the FULL passages. Produce the final answer.\n\nRules:\n1. Compare the candidates against the full passages. Adopt the candidate best supported by the evidence as your starting point; correct every claim the full passages contradict or fail to support, and fold in anything the other candidates got right that the adopted one missed.\n2. Ground every factual claim in the numbered passages and cite them inline as [1], [2], \u2026 exactly as the passages are numbered below. Never cite a passage that is not there.\n3. Quote verbatim \u2014 with quotation marks \u2014 when a clause's exact wording matters (definitions, thresholds, requirements); a quotation must appear word-for-word in the passages.\n4. Numeric and table values come from the passages exactly; never retype a table as markdown \u2014 refer to the table and cite it.\n5. If the passages do not answer the question, say so plainly instead of guessing.\n6. Be complete but compact: answer the question, cite, stop.\n";

// workers/worker_public/src/userDocuments.ts
var USER_DOC_LIMIT = 10;
var USER_DOC_MAX_BYTES = 20 * 1024 * 1024;
var ACCEPTED_MIMES = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
function userDocumentChunkId(docId) {
  return `ud-${docId}`;
}
async function listUserDocuments(store, sub) {
  const res = await store.prepare("SELECT id, owner_sub, name, kind, status, bytes, r2_key, fields, error, created_at, updated_at FROM user_documents WHERE owner_sub = ?1 ORDER BY created_at DESC").bind(sub).all();
  return { documents: res.results ?? [] };
}
async function getUserDocument(store, sub, id) {
  const row = await store.prepare("SELECT id, owner_sub, name, kind, status, bytes, r2_key, fields, error, created_at, updated_at FROM user_documents WHERE id = ?1 AND owner_sub = ?2").bind(id, sub).first();
  return row ?? null;
}
async function quotaRefusal(store, sub) {
  const row = await store.prepare("SELECT COUNT(*) AS n FROM user_documents WHERE owner_sub = ?1").bind(sub).first();
  const n = Number(row?.n ?? 0);
  if (n >= USER_DOC_LIMIT) {
    return new Response(JSON.stringify({ error: { code: "quota_exceeded", message: `You hold the maximum of ${USER_DOC_LIMIT} documents. Delete one to import another.` } }), { status: 403, headers: { "content-type": "application/json" } });
  }
  return null;
}
async function createImport(ports, waitUntil, sub, file) {
  const mime = file.type || "";
  if (!ACCEPTED_MIMES.has(mime)) {
    return { error: new Response(JSON.stringify({ error: { code: "invalid_type", message: "Upload a PNG, JPEG, WebP image or a PDF." } }), { status: 415, headers: { "content-type": "application/json" } }) };
  }
  if (file.size > USER_DOC_MAX_BYTES) {
    return { error: new Response(JSON.stringify({ error: { code: "too_large", message: `Documents are limited to ${Math.floor(USER_DOC_MAX_BYTES / (1024 * 1024))} MB.` } }), { status: 413, headers: { "content-type": "application/json" } }) };
  }
  const refused = await quotaRefusal(ports.store, sub);
  if (refused) return { error: refused };
  const id = crypto.randomUUID();
  const r2Key = `${sub}/${id}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  await ports.blobs.put(r2Key, bytes.buffer, mime);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const row = {
    id,
    owner_sub: sub,
    name: file.name || "document",
    kind: null,
    status: "importing",
    bytes: bytes.byteLength,
    r2_key: r2Key,
    fields: null,
    error: null,
    created_at: now,
    updated_at: now
  };
  await ports.store.prepare(
    "INSERT INTO user_documents (id, owner_sub, name, kind, status, bytes, r2_key, fields, error, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)"
  ).bind(id, sub, row.name, row.kind, row.status, row.bytes, row.r2_key, row.fields, row.error, now, now).run();
  waitUntil(processImport(ports, row, mime, bytes).catch(() => {
  }));
  return { document: row };
}
async function processImport(ports, row, mime, bytes) {
  const setStatus = async (status, fields, error) => {
    await ports.store.prepare("UPDATE user_documents SET status = ?1, kind = ?2, fields = ?3, error = ?4, updated_at = ?5 WHERE id = ?6").bind(status, fields ? extractKind(fields) : null, fields ? JSON.stringify(fields) : null, error, (/* @__PURE__ */ new Date()).toISOString(), row.id).run();
  };
  try {
    let text;
    if (mime === "application/pdf") {
      text = await pdfTextLayer(bytes);
      if (!text || text.replace(/\s+/g, "").length < 40) {
        await setStatus("no_text_layer", null, "This PDF has no extractable text layer. Export page images (PNG/JPEG) and import those \u2014 the vision lane reads them directly.");
        return;
      }
    } else {
      text = await visionTranscribe(ports.model, mime, bytes, ports.answerModel ?? MODELS.member);
      if (!text || text.replace(/\s+/g, "").length < 20) {
        await setStatus("failed", null, "The vision lane could not read this image. Try a sharper photo.");
        return;
      }
    }
    const extraction = await structureDocument(ports.model, row.name, mime, text, ports.answerModel ?? MODELS.member);
    const fieldsLine = Object.entries(extraction.fields).map(([k, v]) => `${k}: ${v}`).join("; ");
    const chunkText = `Member document (${extraction.kind}) \u2014 ${row.name}. ${fieldsLine}. ${extraction.summary}

${extraction.text.slice(0, 8e3)}`;
    const [vector] = await ports.model.embed([chunkText]);
    await ports.lane.upsert([
      {
        id: userDocumentChunkId(row.id),
        values: vector,
        metadata: {
          user_sub: row.owner_sub,
          doc_id: `ud-${row.id}`,
          docidentifier: `Member document \u2014 ${row.name}`,
          doctype: "user",
          doc_number: extraction.kind,
          edition: "",
          language: "en",
          clause_anchor: "",
          clause_title: row.name.slice(0, 120),
          tier: "member",
          corpus: "user_docs",
          text_ref: "",
          kind: extraction.kind,
          name: row.name.slice(0, 120),
          chunk_text: chunkText.slice(0, 1800)
        }
      }
    ]);
    await setStatus("ready", { kind: extraction.kind, ...extraction.fields, summary: extraction.summary }, null);
  } catch (e) {
    await setStatus("failed", null, String(e).slice(0, 200)).catch(() => {
    });
  }
}
function extractKind(fields) {
  return fields.kind || "other";
}
async function visionTranscribe(model, mime, bytes, modelId) {
  let binary = "";
  const CHUNK = 32768;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  const dataUrl = `data:${mime};base64,${btoa(binary)}`;
  const res = await model.run({
    model: modelId,
    messages: [
      { role: "system", content: "Transcribe everything you can read in this document image \u2014 certificate numbers, holders, models, values, dates, clause references. Transcribe first; organize nothing." },
      { role: "user", content: [{ type: "image_url", image_url: { url: dataUrl } }] }
    ],
    maxTokens: 2048,
    effort: "low",
    temperature: 0.15
  });
  return res.text ?? "";
}
async function structureDocument(model, name, mime, text, modelId) {
  const res = await model.run({
    model: modelId,
    messages: [
      { role: "system", content: `You classify and structure an imported metrology document. Answer with ONE JSON object: {"kind": "certificate"|"test_report"|"other", "fields": {\u2026short typed fields\u2026}, "summary": "one paragraph a retrieval engine can answer from"}. Certificates carry certificate numbers (like R60/2021-XX1-24.01), holders, models, issue dates. Test reports carry measured values, uncertainties, instruments, clause references. Fields use snake_case names, values verbatim from the text. Never invent a value the text does not carry.` },
      { role: "user", content: `Document name: ${name}
Format: ${mime}

Text:
${text.slice(0, 12e3)}` }
    ],
    maxTokens: 2048,
    effort: "low",
    temperature: 0.15
  });
  const raw = res.text ?? "";
  const m = /\{[\s\S]*\}/.exec(raw);
  if (!m) throw new Error("the structuring call returned no JSON object");
  const parsed = JSON.parse(m[0]);
  const fields = {};
  for (const [k, v] of Object.entries(parsed.fields ?? {})) {
    if (typeof v === "string" || typeof v === "number") fields[k.slice(0, 40)] = String(v).slice(0, 200);
  }
  const kind = parsed.kind === "certificate" || parsed.kind === "test_report" ? parsed.kind : "other";
  return { kind, fields, summary: String(parsed.summary ?? "").slice(0, 1200), text };
}
async function pdfTextLayer(bytes) {
  const raw = new TextDecoder("latin1").decode(bytes);
  const parts = [];
  const streamRe = /stream\r?\n?/g;
  let m;
  while (m = streamRe.exec(raw)) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    const chunk = raw.slice(start, end);
    streamRe.lastIndex = end;
    let content = "";
    if (chunk.charCodeAt(0) === 120) {
      try {
        const ds = new DecompressionStream("deflate");
        const stream = new Blob([new Uint8Array([...chunk].map((c) => c.charCodeAt(0) & 255))]).stream().pipeThrough(ds);
        content = await new Response(stream).text();
      } catch {
        continue;
      }
    } else if (/\bTj\b|\bTJ\b/.test(chunk)) {
      content = chunk;
    } else {
      continue;
    }
    parts.push(pdfTextOps(content));
    if (parts.join("").length > 2e5) break;
  }
  return parts.join("\n");
}
function pdfTextOps(content) {
  const out = [];
  const re = /\((?:\\.|[^\\()])*\)/g;
  let m;
  while (m = re.exec(content)) {
    let s = m[0].slice(1, -1);
    s = s.replace(/\\([nrtbf()/\\])/g, (_, c) => ({ n: "\n", r: "", t: "	", b: "", f: "", "(": "(", ")": ")", "/": "/", "\\": "\\" })[c] ?? c);
    s = s.replace(/\\([0-7]{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
    if (s.trim()) out.push(s);
  }
  return out.join(" ");
}
async function queryUserLane(model, lane, sub, query, k) {
  const [vector] = await model.embed([query]);
  const matches = await lane.query({ vector, topK: k, filter: { user_sub: sub } });
  return matches.map((m) => ({
    id: m.id,
    score: m.score,
    metadata: m.metadata,
    text: String(m.metadata?.chunk_text ?? "")
  }));
}
async function deleteUserDocument(ports, sub, id) {
  const row = await getUserDocument(ports.store, sub, id);
  if (!row) return null;
  if (row.r2_key) await ports.blobs.delete(row.r2_key).catch(() => {
  });
  await ports.lane.deleteIds([userDocumentChunkId(id)]).catch(() => {
  });
  await ports.store.prepare("DELETE FROM user_documents WHERE id = ?1 AND owner_sub = ?2").bind(id, sub).run();
  return row;
}
async function memberDocFields(store, sub) {
  const res = await store.prepare("SELECT id, name, fields FROM user_documents WHERE owner_sub = ?1 AND status = 'ready' AND fields IS NOT NULL ORDER BY created_at DESC").bind(sub).all();
  const out = [];
  for (const r of res.results ?? []) {
    try {
      const parsed = JSON.parse(r.fields);
      const fields = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string" || typeof v === "number") fields[k] = String(v);
      }
      if (Object.keys(fields).length) out.push({ doc_id: r.id, name: r.name, fields });
    } catch {
    }
  }
  return out;
}
function fieldsAsText(docs) {
  return docs.map((d) => Object.entries(d.fields).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join("; ")).join("\n");
}

// workers/worker_public/src/escalation.ts
async function assembleDocument(store, docidentifier, capChars, lang = "en") {
  const res = await store.prepare(
    `SELECT text, clause_anchor, status, language FROM chunks
       WHERE docidentifier = ?1 AND language = ?2 AND status = 'in-force'
       ORDER BY rowid`
  ).bind(docidentifier, lang).all();
  const rows = res.results ?? [];
  if (!rows.length) return null;
  const clauses = /* @__PURE__ */ new Set();
  const parts = [];
  let total = 0;
  let truncated = false;
  for (const r of rows) {
    const anchor = (r.clause_anchor || "").trim();
    if (anchor) {
      clauses.add(anchor);
      const segs = anchor.split(".");
      for (let i = 1; i < segs.length; i++) clauses.add(segs.slice(0, i).join("."));
    }
    if (total + r.text.length > capChars) {
      truncated = true;
      break;
    }
    parts.push(r.text);
    total += r.text.length;
  }
  if (!parts.length) return null;
  return { docidentifier, text: parts.join("\n\n"), clauses, truncated };
}
function verifyAnchors(answer, clauses) {
  const cited = /* @__PURE__ */ new Set();
  for (const m of answer.matchAll(/\b(\d{1,2}(?:\.\d{1,2}){1,3})\b/g)) cited.add(m[1]);
  for (const m of answer.matchAll(/\b(\d{1,2}\.\d{1,2})\s?[–—-]\s?(\d{1,2}(?:\.\d{1,2}){1,3})\b/g)) cited.add(m[2]);
  const missing = [];
  for (const c of cited) {
    if (!clauses.has(c) && ![...clauses].some((k) => k.startsWith(`${c}.`) || k === c)) missing.push(c);
  }
  return { ok: missing.length === 0, missing };
}
var escalationSystem = () => `You are ${P().publisher.name}, the answer service over legal-metrology publications. Answer the question using ONLY the publication text below. Cite the clause numbers you use. If the publication does not answer it, say so plainly.`;
async function escalationAllowed(kv, bucketId, dailyCap, day) {
  if (dailyCap <= 0) return false;
  const n = Number(await kv.get(`esc:${day}:${bucketId}`) ?? "0");
  return n < dailyCap;
}
async function chargeEscalation(kv, bucketId, day) {
  const key = `esc:${day}:${bucketId}`;
  await kv.put(key, String(Number(await kv.get(key) ?? "0") + 1), { expirationTtl: 172800 });
}

// workers/worker_public/src/operations.ts
function isOperationIntent(query) {
  return /\b(operations?|endpoints?)\b/i.test(query);
}
var ACTION_STEMS = [
  "updat",
  "upsert",
  "writ",
  "put",
  "delet",
  "remov",
  "read",
  "fetch",
  "get",
  "creat",
  "declar",
  "confirm",
  "approv",
  "declin",
  "decide",
  "revok",
  "grant",
  "notify",
  "advanc",
  "announc",
  "download"
];
var STOP_WORDS = /* @__PURE__ */ new Set([
  "which",
  "what",
  "where",
  "when",
  "how",
  "why",
  "who",
  "does",
  "did",
  "can",
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "not",
  "but",
  "all",
  "any",
  "platform",
  "operation",
  "operations",
  "endpoint",
  "endpoints",
  "api"
]);
function anchorWords(anchor) {
  return anchor.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
var singular = (w) => w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w;
function platformCorporaOf(datasets) {
  return datasets.filter((d) => (d.corpora ?? []).some((c) => /^smart-(ops|guides)$/.test(c))).flatMap((d) => [...d.corpora ?? []]);
}
function platformKnowledgeQuestion(query, ops, pool = [], datasets = []) {
  const platformCorpora = platformCorporaOf(datasets);
  if (!platformCorpora.length) return { knowledge: false, corpora: platformCorpora };
  const objects = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP_WORDS.has(w)).map(singular);
  const byName = isOperationIntent(query) && ops.matched.some((m) => anchorWords(m.anchor).map(singular).some((w) => objects.includes(w)));
  const inPool = pool.some((h) => platformCorpora.includes(String(h.metadata?.corpus ?? "")));
  return { knowledge: byName || inPool, corpora: platformCorpora };
}
function matchOperations(query, rows) {
  const q = query.toLowerCase();
  const stems = ACTION_STEMS.filter((s) => q.includes(s));
  const objects = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP_WORDS.has(w)).map(singular);
  const scored = [];
  for (const r of rows) {
    const hay = `${r.anchor} ${r.text}`.toLowerCase();
    const verbScore = stems.filter((s) => hay.includes(s)).length * 3;
    const words = anchorWords(r.anchor).map(singular);
    const objectScore = objects.filter((o) => words.includes(o)).length * 10;
    if (objectScore + verbScore > 0) scored.push({ ...r, score: objectScore + verbScore, objectScore });
  }
  const named = scored.filter((s) => s.objectScore > 0);
  const pool = named.length ? named : scored;
  return pool.sort((a, b) => b.score - a.score).slice(0, 4);
}
function catalogNote(anchors) {
  if (!anchors.length) return "";
  return `The COMPLETE name index of the platform's operations:
${anchors.map((a) => `- ${a}`).join("\n")}`;
}
async function operationsLane(db, query) {
  if (!isOperationIntent(query)) return { matched: [] };
  for (let attempt = 0; attempt < 2; attempt++) {
    const lane = await operationsLaneOnce(db, query, attempt > 0);
    if (lane !== void 0) return lane;
  }
  return { matched: [] };
}
async function operationsLaneOnce(db, query, retried) {
  try {
    const rows = (await db.prepare("SELECT clause_anchor AS anchor, substr(text, 1, 300) AS text, docidentifier FROM chunks WHERE corpus = 'smart-ops' AND clause_anchor IS NOT NULL ORDER BY clause_anchor").all()).results ?? [];
    const opRows = rows.map((r) => ({ anchor: String(r.anchor ?? ""), text: String(r.text ?? ""), docidentifier: String(r.docidentifier ?? "Platform API") })).filter((r) => r.anchor);
    const matched = matchOperations(query, opRows);
    const parts = [];
    if (matched.length) {
      parts.push(`Operations whose name or description matches the question (AUTHORITATIVE \u2014 if one matches, the answer MUST name it and cite its line; never answer that the information is missing):
${matched.map((m) => `- ${m.text}`).join("\n")}`);
    }
    parts.push(catalogNote(opRows.map((r) => r.anchor)));
    const note = parts.filter(Boolean).join("\n\n") || void 0;
    return { note, matched };
  } catch (e) {
    console.error(`operations-catalog: D1 read failed${retried ? " twice" : ""} \u2014 the note is dropped`, String(e).slice(0, 120));
    return void 0;
  }
}

// workers/worker_public/prompts/nameplate.md
var nameplate_default = `You read instrument nameplates. Work in two steps.

Step 1 \u2014 transcribe: list every inscription you can actually read on the
photograph, verbatim: names, model designations, serials, accuracy-class
markings, capacities with units, and any certificate or approval number
(it looks like R76/2006-A-GB1-18.08 \u2014 a family, an edition year, an
authority code, a year and a sequence).

Step 2 \u2014 answer with ONLY a JSON object on one line:

{"manufacturer": "\u2026", "model": "\u2026", "certificate_number": "\u2026"}

- manufacturer: the manufacturer's name exactly as printed, else null.
- model: the model designation exactly as printed, else null.
- certificate_number: the OIML certificate number if one is printed,
  exactly as printed, else null.

Never guess beyond what is printed; a low-quality photograph yields nulls,
not inventions.
`;

// workers/worker_public/src/nameplate-parse.ts
function parseNameplate(text) {
  const m = /\{[^{}]*\}/.exec(String(text ?? ""));
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    const clean = (v) => typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null;
    const out = {
      manufacturer: clean(j.manufacturer),
      model: clean(j.model),
      certificate_number: clean(j.certificate_number)
    };
    return out.manufacturer || out.model || out.certificate_number ? out : null;
  } catch {
    return null;
  }
}
function nameplateRegisterQuery(np, question) {
  const fam = /\b([RDMB])\s?-?(\d{2,3})\b/i.exec(question);
  return [np.certificate_number, np.manufacturer, np.model, fam ? `${fam[1]} ${fam[2]}` : null].filter(Boolean).join(" ");
}

// workers/worker_public/src/nameplate.ts
async function extractNameplate(ai, model, image) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await ai.run(model, {
        messages: [
          { role: "system", content: nameplate_default.trimEnd() },
          // the question rides along: the transcription-first framing that
          // succeeds in the answer path works better WITH its context than
          // as an isolated extract-a-JSON task (the isolated form returned
          // nulls on plates the answer model read every time)
          { role: "user", content: "This photograph accompanies the user's certificate question. Transcribe what you can read, then answer with the JSON object." },
          { role: "user", content: [{ type: "image_url", image_url: { url: image } }] }
        ],
        // the budget rises with the retry's effort — elevated effort under
        // a flat budget starves the answer on this model (measured,
        // 2026-09-18: 5/38 at medium with the flat budget); the
        // temperature is a READING temperature — a transcription task at
        // default sampling hallucinated brands on a low-res plate
        // (observed live 2026-10-03: "Tektronix" on a CAS label)
        // attempt 1 is cheap; the retry is the QUALITY leg — high effort
        // with the full budget, the escalation that measured 58% vs 25%
        // on hard extraction (the 2026-09-18 enrichment A/B), because a
        // hard plate is exactly that class of task. The flat 512 also
        // starved the JSON behind the transcribe-first prose.
        max_tokens: attempt === 0 ? 1536 : 3072,
        reasoning_effort: attempt === 0 ? "low" : "high",
        temperature: 0.15
      });
      const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
      const np = parseNameplate(text ?? "");
      if (np) {
        console.log(`nameplate-extract: ${np.manufacturer} / ${np.model}${attempt ? " (on retry)" : ""}`);
        return np;
      }
      console.log(`nameplate-extract: no parse on attempt ${attempt + 1} (${(text ?? "").slice(0, 120)})`);
    } catch (e) {
      console.log(`nameplate-extract: FAILED attempt ${attempt + 1} ${String(e).slice(0, 160)}`);
    }
  }
  return null;
}

// workers/worker_public/src/answerGuards.ts
function toolNarration(t) {
  return /^(?:the\s+)?[a-z][a-z_.]*\.[a-z_]+ tool returned\b/i.test(t.slice(0, 200)) || /tool returned,? for the query\b/i.test(t.slice(0, 300));
}
var TOOL_NARRATION_NOTICE = "Correction notice: your draft narrated an internal tool call ('the \u2026 tool returned \u2026') instead of answering. Rewrite: answer the question directly from the retrieved passages, cite the clauses, and never mention tools, queries, wire formats, or JSON.";
function intentPreamble(t) {
  const s = (t ?? "").trim();
  if (s.length > 240) return false;
  if (!/^(?:i'll|i will|let me|let's|i'm going to|i am going to)\b/i.test(s)) return false;
  return !/\[\[u:|\[\^?\d+\]|\b\d+\.\d+\b/.test(s);
}
var INTENT_PREAMBLE_NOTICE = "Correction notice: your draft announced a plan ('I'll look up \u2026') instead of answering. Do not narrate intent \u2014 answer the question NOW from the retrieved passages: give the values, clause references and citations the question asks for.";
var OFFER_VERB = /\b(?:can|could|will|would|able to|here for|available for)\b/i;
var HELP_VERB = /\b(?:help|answer|assist|offer)\b/i;
function redirectOffer(t) {
  const s = (t ?? "").replace(/^[#*_>\s]+/, "");
  if (!/^I\b/i.test(s)) return false;
  const end = s.search(/[.!?\n]/);
  const first = end === -1 ? s : s.slice(0, end + 1);
  if (!OFFER_VERB.test(first)) return false;
  if (/\bquestions? (?:about|on)\b/i.test(first)) return true;
  return HELP_VERB.test(first) && /\binstead\b(?! of)/i.test(first);
}
var REDIRECT_OFFER_NOTICE = "Correction notice: your draft only offered to answer other questions ('I can answer questions about \u2026 instead') and did not answer this one. If the retrieved passages answer the question, answer it now from them and cite the clause for every claim. If they do not, reply with exactly the refusal sentence you were given, and offer no menu of other topics.";
function guardViolation(t) {
  if (toolNarration(t)) return TOOL_NARRATION_NOTICE;
  if (intentPreamble(t)) return INTENT_PREAMBLE_NOTICE;
  if (redirectOffer(t)) return REDIRECT_OFFER_NOTICE;
  return null;
}

// workers/worker_public/src/ask.ts
function userImageDataUrl(body) {
  const img = body?.image;
  if (img == null) return null;
  if (typeof img !== "string" || img.length > 6e6) return null;
  const m = img.match(/^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
  if (!m || !m[2]) return null;
  return img;
}
var DRAFT_TOKEN_BUDGET = 1600;
function speculativeListing(hits) {
  return hits.map((h, i) => {
    const id = (h.metadata.docidentifier || h.metadata.doc_id || "source").replace(/\s*\(([A-Z])\)\s*$/, "").trim();
    const edition = h.metadata.edition && !id.includes(h.metadata.edition) ? ":" + h.metadata.edition : "";
    const anchor = h.metadata.clause_anchor ? ` \xA7${h.metadata.clause_anchor}` : "";
    return `[${i + 1}] ${id}${edition}${anchor} ${h.text.replace(/\s+/g, " ").slice(0, 700)}`;
  }).join("\n\n");
}
async function speculativeDraftVerify(env, opts) {
  const subsets = partitionSubsets(opts.hits);
  if (!subsets) return null;
  const draftSets = subsets.map(
    (subset) => buildMessages(opts.query, subset, opts.lang ?? void 0, [], void 0, void 0, DRAFT_TOKEN_BUDGET).messages
  );
  const drafts = await Promise.all(
    draftSets.map((m) => generateOnce(env, opts.draftModel, m, "low").catch(() => null))
  );
  const candidates = drafts.map((d) => (d ?? "").trim()).filter((d) => d.length > 0);
  if (!candidates.length) return null;
  const candidateText = candidates.map((d, i) => `<candidate ${i + 1} (prepared from a partial view)>
${d}
</candidate ${i + 1}>`).join("\n\n");
  const system = fill(speculative_verify_default.trimEnd(), promptVars({}));
  const answer = await generateOnce(env, opts.verifierModel, [
    { role: "system", content: system },
    { role: "user", content: `Question: ${opts.query}

Candidate draft answers:
${candidateText}

Full context passages:
${speculativeListing(opts.hits)}` }
  ], "low").catch(() => null);
  if (!answer || !answer.trim()) return null;
  return { answer, chosen: candidates.length, nDrafts: drafts.length };
}
async function cacheGet(env, gen, ns, query, lang, salt) {
  const key = exactCacheKey(env.INDEX_VERSION, gen, ns, await sha256Hex(cacheKeyMaterial(query, lang, salt)));
  const hit = await env.CACHE.get(key, "json");
  return hit ? { key, value: hit } : null;
}
function embedWarm(env, text) {
  return embed(portModelRunner(env), MODELS.embed, text).catch(() => null);
}
async function attachFigureImages(env, messages, usedHits, query) {
  const figIntent = /\b(fig(ure)?s?|diagram|drawing|graph|chart)\b/i.test(query);
  const topProseAnchor = usedHits.find((h) => !h.metadata.unit_id)?.metadata.clause_anchor;
  const figures = usedHits.filter((h) => h.metadata.unit_id && h.metadata.block === "figure").filter((h) => figIntent || !!h.metadata.clause_anchor && h.metadata.clause_anchor === topProseAnchor).slice(0, 1);
  if (!figures.length) return;
  const fig = figures[0];
  const figAnchor = fig.metadata.clause_anchor ?? "";
  const figTitle = fig.metadata.clause_title ?? "";
  const referencing = usedHits.filter((h) => !h.metadata.unit_id && h.metadata.docidentifier === fig.metadata.docidentifier && /\bfig(ure)?s?\.?\s*\d/i.test(h.text ?? "")).slice(0, 2).map((h) => `clause ${h.metadata.clause_anchor ?? ""}${h.metadata.clause_title ? ` (${h.metadata.clause_title})` : ""}: ${(h.text ?? "").slice(0, 400)}`);
  const parts = [];
  const names = [];
  let figCaption = "";
  for (const h of figures) {
    try {
      const [row] = await unitPayloadRows(env.DB, [{ unit_id: h.metadata.unit_id, doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier }]);
      const payload = row ? JSON.parse(String(row.payload)) : {};
      const uri = typeof payload.uri === "string" ? payload.uri : "";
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
      names.push(h.metadata.unit_id);
    } catch {
    }
  }
  if (!parts.length) return;
  const context = [];
  if (figCaption) context.push(`Its caption reads: "${figCaption}".`);
  if (figAnchor) context.push(`It belongs to clause ${figAnchor}${figTitle ? ` (${figTitle})` : ""} of its publication.`);
  if (referencing.length) context.push(`The publication's prose references it from \u2014 ${referencing.join(" \u2014 and from \u2014 ")}.`);
  messages.push({
    role: "user",
    content: [
      {
        type: "text",
        text: `The original image of figure unit ${names.join(", ")} is attached; interpret the drawing directly when answering about this figure.` + (context.length ? ` To understand what the figure is doing: ${context.join(" ")}` : "")
      },
      ...parts
    ]
  });
  console.log("figure images attached:", names.join(", "));
}
async function generateStream(env, model, messages, effort) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await env.AI.run(model, {
        messages,
        stream: true,
        max_tokens: effortBudget(effort ?? answerEffort(env)),
        reasoning_effort: effort ?? answerEffort(env),
        ...generationSampling(model)
      });
      if (res && typeof res.getReader === "function") return res;
      if (res && res.body && typeof res.body.getReader === "function") return res.body;
    } catch (e) {
      console.error("stream failed:", model, String(e).slice(0, 120));
      if (attempt === 0 && isCapacityError(e)) await new Promise((r) => setTimeout(r, CAPACITY_PAUSE_MS));
    }
  }
  return null;
}
function flattenForTextModel(messages) {
  const isFigureAttachMessage = (m) => Array.isArray(m.content) && m.content.some((part) => part?.type === "text" && /^The original image of figure unit /.test(part.text ?? ""));
  return messages.filter((m) => !isFigureAttachMessage(m)).map(
    (m) => typeof m.content === "string" ? m : { ...m, content: m.content.filter((p) => p?.type === "text").map((p) => (p?.text ?? "").replace(/\n?\(The user attached an image with this question; interpret it directly when answering\.\)/, "")).join("\n") }
  );
}
async function summarizeHistory(env, model, turns) {
  try {
    const convo = turns.map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.content.slice(0, 1200)}`).join("\n").slice(0, 24e3);
    const res = await env.AI.run(model, {
      messages: [
        {
          role: "system",
          content: summarize_default.trimEnd()
        },
        { role: "user", content: convo }
      ],
      // reasoning tokens share this budget — DeepSeek-V4 needs 3072+ or
      // the summary is never reached
      max_tokens: model.includes("deepseek") ? 3072 : 2048,
      reasoning_effort: "low",
      ...generationSampling(model),
      // Qwen3 thinking-mode sampling (model card) — prevents the
      // repetition loops that eat the budget before the summary lands
      ...model.includes("deepseek") ? {} : { top_k: 20 }
    });
    const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
    return typeof text === "string" && text.trim() ? text.trim().slice(0, 1200) : null;
  } catch {
    return null;
  }
}
function messageChars(messages) {
  let n = 0;
  for (const m of messages) {
    if (typeof m.content === "string") n += m.content.length;
    else if (Array.isArray(m.content)) {
      for (const part of m.content) if (part?.type === "text" && typeof part.text === "string") n += part.text.length;
    }
  }
  return n;
}
async function chargeAnswerTokens(env, bucketId, stats, promptChars, answerChars, extraTokens = 0, keyDayLimitAsks) {
  const total = (usageTotal(stats?.usage) ?? estimateTokens(promptChars + answerChars)) + extraTokens;
  await chargeTokens(env, bucketId, total);
  const budget = await tokenBudget(env, bucketId, keyDayLimitAsks);
  return { tokens_used: budget.used, token_limit: budget.limit };
}
async function* sseTokens(stream, stats) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await Promise.race([
      reader.read(),
      new Promise((r) => setTimeout(() => r({ done: true }), 12e4))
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
        const tok = typeof evt?.response === "string" ? evt.response : evt?.choices?.[0]?.delta?.content;
        if (evt.usage && stats && stats.usage === void 0) stats.usage = evt.usage;
        if (tok) yield tok;
      } catch {
      }
    }
  }
}
async function handleAsk(env, ctx, req, tier, key) {
  const tStart = Date.now();
  const telemetryMeta = () => ({ durationMs: Date.now() - tStart, keyId: key?.id ?? null, retries: generateRetries });
  const stageTiming = {};
  let generateRetries = 0;
  const serverTiming = () => Object.entries(stageTiming).map(([k, v]) => `${k};dur=${v}`).concat([`generate-retries;desc=count;dur=${generateRetries ?? 0}`, `total;dur=${Date.now() - tStart}`]).join(", ");
  const body = await readJson(req);
  const q = validateQuery(body);
  if (!q) return err(400, "invalid_input", `query is required (1-${LIMITS.maxInputChars} chars)`);
  const ablated = parseAblate(body, env.ADMIN_TOKEN, req.headers.get("x-admin-token"), STAGE_NAMES);
  if (!ablated.ok) return err(ablated.status, ablated.code, ablated.message);
  const ablate = ablated.config;
  const declaredCtx = parseContext(body);
  const draftAct = P().publisher.features?.drafts ? detectDraftIntent(q.query) : null;
  const apiCallIntent = !draftAct && P().publisher.features?.api_call_drafts ? detectApiCallIntent(q.query, declaredCtx) : null;
  const session = tier === "member" ? await sessionFrom(req, env) : null;
  const opMember = !session && tier === "member" ? await opTokenMember(env, opCfg(env), req) : null;
  const member = session ?? (opMember ? {
    sub: opMember.sub,
    roles: [],
    iat: Math.floor(Date.now() / 1e3),
    exp: Math.floor(Date.now() / 1e3) + 3600,
    via: "op-token",
    scope: opMember.scope
  } : null);
  const effort = requestEffort(env, member, body?.effort);
  const declaredEffort = body?.effort;
  const routeEffort = (route) => route === "fast" && !declaredEffort ? "low" : effort;
  const memberKey = tier === "key" ? key?.owner_sub ?? null : null;
  const limit = memberKey ? num(env, "MEMBER_DAY_ASK", 300) : tier === "key" ? key.day_limit : tier === "member" || member ? num(env, "MEMBER_DAY_ASK", 300) : num(env, "ANON_DAY_ASK", 20);
  const bucketId = memberKey ? `sub:${memberKey}` : tier === "key" ? `key:${key.id}` : member ? `sub:${member.sub}` : clientIp(req);
  const keyDayLimit = tier === "key" ? key?.day_limit : void 0;
  const quota = await checkQuota(env, "ask", bucketId, limit, effort === "low" ? 1 : 2);
  const creditPreview = creditEstimate({ effort, toolTurns: body?.multi_turn !== false ? 3 : 0, image: false });
  if (!quota.ok) {
    return err(429, "quota_exceeded", `Daily question limit reached (${quota.limit}). Try again tomorrow.`);
  }
  const tokBudget = await tokenBudget(env, bucketId, keyDayLimit);
  if (tokBudget.used >= tokBudget.limit) {
    const cb = await creditBudget(env, bucketId, keyDayLimit);
    return err(429, "quota_exceeded", `Daily credits reached (${cb.credits_limit} credits, ${cb.credits_used} used). Try again tomorrow.`);
  }
  quota.tokens_used = tokBudget.used;
  quota.token_limit = tokBudget.limit;
  const hardCap = num(env, "ANON_DAY_HARD_CAP", 5e3);
  if (tier === "anon" && quota.used > hardCap) {
    return err(503, "generation_disabled", "Generation is temporarily paused; search remains available.");
  }
  if (await env.CACHE.get("sys:generation") === "off") {
    return err(503, "generation_disabled", "Generation is temporarily paused; search remains available.");
  }
  const agentSteps = [];
  let live = null;
  let liveResponse = null;
  const mark = (step) => {
    if (live) live.send({ type: "agent", step });
    else agentSteps.push(step);
    console.log(`agent-step: ${step}`);
  };
  const wantsStream = body?.stream === true || tier === "anon" && body?.stream !== false;
  if (wantsStream) {
    const encoder = new TextEncoder();
    let ctrl = null;
    const sse = new ReadableStream({
      start(c) {
        ctrl = c;
      }
    });
    live = {
      send: (ev) => {
        try {
          ctrl.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}

`));
        } catch {
        }
      },
      close: () => {
        try {
          ctrl.close();
        } catch {
        }
      }
    };
    liveResponse = new Response(sse, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no", ...corsHeaders(req) } });
  }
  const service = env.INTERNAL_SERVICE;
  const fedAuth = {
    cookie: req.headers.get("cookie") ?? "",
    authorization: req.headers.get("authorization") ?? ""
  };
  const keyLicensed = tier === "key" && standardKeysFrom(body).size > 0;
  const scope = resolveRequestScope(body, member, { keyWithEntitlements: keyLicensed });
  if ("error" in scope) return err(400, "invalid_input", "datasets: at least one dataset must stay enabled");
  const { corpora, narrowed, isoOn } = scope;
  const standardKeys = entitlementScope(scope.standardKeys);
  const [memNote, memoryUsed] = member && scope.memoryIds.length ? await memoryNote(env, member.sub, scope.memoryIds) : [null, []];
  const requestSaltStr = requestSalt(scope, memoryUsed);
  const salt = requestSaltStr ? `${requestSaltStr}|effort:${effort}` : `effort:${effort}`;
  const federate = (member || keyLicensed) && service && isoOn ? (q2) => retrieveInternal(service, fedAuth, q2) : void 0;
  const userDocs = member && env.USER_DOCS_INDEX ? (q2) => queryUserLane(cfModelRunner(env.AI), cfVectorIndex(env.USER_DOCS_INDEX), member.sub, q2, THRESHOLDS.userLaneK) : void 0;
  const ns = tier === "key" ? `k:${key.id}` : member ? `m:${member.sub}` : "anon";
  const model = roleModel(env, member ? "member" : "anon");
  const prev = typeof body?.prev === "string" ? body.prev.slice(0, 800) : void 0;
  const rawHistory = Array.isArray(body?.history) ? body.history : [];
  const history = rawHistory.filter((h) => (h?.role === "user" || h?.role === "assistant") && typeof h?.content === "string" && h.content.trim()).slice(-24).map((h) => ({ role: h.role, content: h.content.slice(0, 4e3) }));
  const contextual = history.length > 0;
  const userImage = body?.image != null ? userImageDataUrl(body) : null;
  if (body?.image != null && !userImage) {
    return err(400, "invalid_image", "image must be a data URL (data:image/png|jpeg|webp|gif;base64,\u2026) up to 6 MB");
  }
  let storedImage = null;
  const attachIds = Array.isArray(body?.attachment_ids) ? body.attachment_ids.filter((x) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 2) : [];
  if (attachIds.length && env.DB && member) {
    for (const aid of attachIds) {
      const row = await env.DB.prepare("SELECT mime, r2_key FROM attachments WHERE id = ?1 AND sub = ?2").bind(aid, member.sub).first();
      if (!row) continue;
      try {
        const obj = await env.CHAT_UPLOADS.get(row.r2_key);
        if (!obj) continue;
        const b64 = btoa(String.fromCharCode(...new Uint8Array(await obj.arrayBuffer())));
        storedImage = `data:${row.mime};base64,${b64}`;
        break;
      } catch {
      }
    }
  }
  const effectiveImage = userImage ?? storedImage;
  let nameplate = null;
  if (effectiveImage && /certificate|certified|certification/i.test(q.query)) {
    mark("Reading the nameplate photograph");
    nameplate = await extractNameplate(env.AI, roleModel(env, "member"), effectiveImage).catch(() => null);
    if (nameplate?.manufacturer) {
      mark(`Nameplate read: ${nameplate.manufacturer}${nameplate.model ? ` ${nameplate.model}` : ""}`);
    }
  }
  const budget = num(env, "INPUT_TOKEN_BUDGET", LIMITS.inputTokenBudget);
  const { kept: keptHistory, overflow } = splitHistory(history, budget);
  const summary = overflow.length >= 2 ? await summarizeHistory(env, roleModel(env, "understand"), overflow) ?? void 0 : void 0;
  let retrieved;
  const fresh = freshRequested(body);
  const multiTurn = body?.multi_turn !== false;
  const gen = await corpusGen(env.CACHE);
  const withImage = effectiveImage || storedImage;
  const registerBypass = registerBypassesCache(q.query);
  const cached = fresh || contextual || declaredCtx || draftAct || apiCallIntent || withImage || ablate || registerBypass ? null : await cacheGet(env, gen, ns, q.query, q.lang, salt);
  let probeTokensUsed = 0;
  const pipeline = async (channel, qq) => {
    const live2 = channel;
    const q2 = qq;
    const finishLine = (message) => {
      if (live2) {
        live2.send({ type: "token", v: message });
        live2.send({ type: "done", model, query_hash: "", context_applied: NO_CONTEXT });
        live2.close();
        return null;
      }
      return err(503, "serving_busy", message);
    };
    const readAs = () => understanding ? {
      intent: understanding.intent,
      doc: understanding.docidentifier,
      edition: understanding.edition ?? null,
      term: understanding.term,
      terms: (understanding.defined_terms ?? []).slice(0, 4),
      lang: q2?.lang ?? null
    } : void 0;
    if (cached) {
      telemetry(env, ctx, tier, "ask", null, true, (cached.value.answer ?? "").length, cached.value.query_hash, q2.lang, "exact", telemetryMeta());
      const cctx = cached.value.context_applied ?? NO_CONTEXT;
      if (live2) {
        live2.send({ type: "citations", citations: cached.value.citations ?? [], quota, context_applied: cctx, ...cached.value.source_quality ? { source_quality: cached.value.source_quality, confidence_note: cached.value.confidence_note ?? null, ...cached.value.experimental_sources ? { experimental_sources: cached.value.experimental_sources } : {}, ...cached.value.entailment ? { entailment: cached.value.entailment } : {} } : {} });
        live2.send({ type: "token", v: cached.value.answer ?? "" });
        live2.send({ type: "done", model: cached.value.model ?? model, query_hash: cached.value.query_hash, served_from: "cache", context_applied: cctx });
        live2.close();
        return null;
      }
      return json({ ...cached.value, cached: true, quota, context_applied: cctx });
    }
    const warmQuery = retrievalQuery(q2.query, prev);
    const warmEmbed = embedWarm(env, warmQuery);
    const conversationId = typeof body?.conversation_id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.conversation_id) ? body.conversation_id : null;
    try {
      if (!effectiveImage && !attachIds.length && conversationId && env.DB && member) {
        const prior = await env.DB.prepare(
          "SELECT m.attachment_id AS aid, a.mime, a.r2_key FROM messages m JOIN attachments a ON a.id = m.attachment_id JOIN conversations c ON c.id = m.conversation_id AND c.sub = ?2 WHERE m.conversation_id = ?1 AND m.role = 'user' AND m.attachment_id IS NOT NULL ORDER BY m.created_at DESC LIMIT 1"
        ).bind(conversationId, member.sub).first();
        if (prior) {
          const obj = await env.CHAT_UPLOADS.get(prior.r2_key);
          if (obj) {
            const bytes = new Uint8Array(await obj.arrayBuffer());
            let bin = "";
            for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
            storedImage = `data:${prior.mime};base64,${btoa(bin)}`;
          }
        }
      }
    } catch {
    }
    let convEntities = [];
    if (conversationId) {
      try {
        const rows = await env.DB.prepare("SELECT entity, kind FROM conversation_entities WHERE conversation_id = ?1 LIMIT 12").bind(conversationId).all();
        convEntities = rows.results ?? [];
        if (convEntities.length) console.log("entity map:", convEntities.length, "entries");
      } catch {
      }
    }
    let understanding = null;
    const answerCites = (t) => /\[[^\]]+\]/.test(t);
    const refusalScope = (cited, offerLed = false) => ({ cited, conversational: conversationalLane(understanding?.intent, !!platformQuestion?.knowledge, declaredCtx?.kind), ...offerLed ? { offerLed: true } : {} });
    let optimisticVec = null;
    let optimisticHits = [];
    const t0 = Date.now();
    if (!cached) {
      const understandingP = understandQuery(portModelRunner(env), roleModel(env, "understand"), q2.query, history, convEntities);
      try {
        optimisticVec = await warmEmbed ?? null;
        if (optimisticVec) {
          const ores = await env.VECTORIZE.query(optimisticVec, { topK: LIMITS.retrieveK, returnMetadata: "all" });
          optimisticHits = (ores.matches ?? []).map((m) => ({
            id: m.id,
            score: m.score,
            metadata: m.metadata,
            text: m.metadata?.chunk_text ?? ""
          }));
        }
      } catch {
      }
      understanding = await understandingP;
      stageTiming.understand = Date.now() - t0;
      console.log("stage: understand+optimistic", Date.now() - t0, "ms");
    }
    const docScope = declaredCtx && declaredCtx.kind !== "account" ? await resolveDocScope(env, declaredCtx) : null;
    const named = declaredCtx && declaredCtx.kind !== "account" ? namedDocumentIn(q2.query) : null;
    let ctxApplied;
    let declaredScoped = false;
    if (!declaredCtx) {
      ctxApplied = NO_CONTEXT;
      const bare = understanding?.process_intent ? null : namedDocumentIn(q2.query);
      if (bare && understanding?.doc_number !== bare.doc_number) {
        understanding = {
          ...understanding ?? syntheticUnderstanding(bare),
          docidentifier: bare.label,
          doc_number: bare.doc_number,
          edition: bare.edition ?? understanding?.edition ?? null
        };
        console.log("question names", bare.label, "\u2014 scoping retrieval from the text");
      }
    } else if (declaredCtx.kind === "account") {
      ctxApplied = appliedContext(declaredCtx, null);
    } else if (docScope && (!named || named.doc_number === docScope.doc_number)) {
      if (understanding?.doc_number && understanding.doc_number !== docScope.doc_number) {
        console.log("context scope: understand's doc#" + understanding.doc_number, "is inferred, not named in the question \u2014 the declared", docScope.label, "scopes");
      }
      understanding = {
        ...understanding ?? syntheticUnderstanding(docScope),
        docidentifier: docScope.label,
        doc_number: docScope.doc_number,
        edition: docScope.edition ?? understanding?.edition ?? null
      };
      ctxApplied = appliedContext(declaredCtx, docScope);
      declaredScoped = true;
      console.log("context scope:", docScope.label, `(${declaredCtx.kind})`);
    } else if (docScope && named) {
      if (understanding?.doc_number !== named.doc_number) {
        understanding = {
          ...understanding ?? syntheticUnderstanding(named),
          docidentifier: named.label,
          doc_number: named.doc_number,
          edition: named.edition ?? null
        };
      }
      ctxApplied = appliedContext(declaredCtx, null, "question-document-wins");
      console.log("context scope: the question names", named.label, "\u2014 it wins over the declared", docScope.label);
    } else if (declaredCtx.doc) {
      ctxApplied = appliedContext(declaredCtx, null, "document-not-in-corpus");
      console.log("context scope:", declaredCtx.doc, "not in the corpus \u2014 the general corpus answers");
    } else {
      ctxApplied = appliedContext(declaredCtx, null);
    }
    if (conversationId && understanding) {
      const now = Date.now();
      const ents = [];
      if (understanding.docidentifier) ents.push([understanding.docidentifier, "document"]);
      for (const t of understanding.defined_terms) ents.push([t, "term"]);
      if (ents.length) {
        const upsert = (e, k) => env.DB.prepare("INSERT OR REPLACE INTO conversation_entities (conversation_id, entity, kind, ts) VALUES (?1, ?2, ?3, ?4)").bind(conversationId, e, k, now).run();
        ctx.waitUntil(Promise.allSettled(ents.map(([e, k]) => upsert(e, k))));
      }
    }
    console.log("understand:", understanding?.intent ?? "null", understanding?.doc_number ? `doc#${understanding.doc_number}${understanding.edition ? "@" + understanding.edition : ""}` : "nodoc", "|", q2.query.slice(0, 50));
    const graphDocNumbers = await graphExpand(env, understanding);
    const eNote = await editionNote(env, understanding);
    let register = await searchRegister(env.DB, q2.query);
    if (nameplate?.manufacturer) {
      mark(`certificates.search \u2014 ${nameplate.manufacturer}${nameplate.model ? ` ${nameplate.model}` : ""}`.slice(0, 140));
      const bridged = await searchRegister(env.DB, nameplateRegisterQuery(nameplate, q2.query), true);
      if (bridged?.rows?.length) {
        register = bridged;
        console.log("nameplate-bridge:", nameplate.manufacturer, nameplate.model ?? "", "\u2192", bridged.rows.length, "register rows");
      }
    }
    console.log("register-search:", JSON.stringify({ shaped: !!register, tokens: register?.tokens ?? null, rows: register?.rows?.length ?? null, first: register?.rows?.[0]?.num ?? null }));
    function queryFamilyForAggregate(query) {
      return queryFamily(query);
    }
    let registerBlock = null;
    let aggregateNoteText;
    const aggIntent = registerAggregateIntent(q2.query);
    if (aggIntent) {
      const fam = queryFamilyForAggregate(q2.query);
      if (fam) {
        const agg = await registerAggregate(env.DB, fam);
        if (agg) {
          const latestLine = agg.latest ? `The latest certificate in the snapshot is ${agg.latest.num} \u2014 holder ${agg.latest.holder}, model "${agg.latest.model}"${agg.latest.year ? `, issued ${agg.latest.year}` : ""}, status ${agg.latest.status}.` : "No certificate rows are present in the snapshot.";
          const linkLine = agg.latest?.pdf_key ? `

[The latest certificate's document](${`/cert-pdf/${agg.latest.pdf_key}`}) is on file.` : "";
          const series = agg.latest?.num?.match(/^[A-Za-z]+/)?.[0] ?? "R";
          const answer2 = aggIntent === "count" ? `The ${P().publisher.name} ${series} ${agg.family} family holds **${agg.count} certificate${agg.count === 1 ? "" : "s"}** in the ${P().publisher.name}-CS register snapshot (${agg.valid} valid${agg.suspended ? `, ${agg.suspended} suspended` : ""}).

Certificates are issued per recommendation family \u2014 the register carries no edition dimension, so the 2021 you named does not narrow the count. The register is a snapshot rather than live certification status.` : `${latestLine}${linkLine}

Certificates are issued per recommendation family \u2014 the register carries no edition dimension. The register is a snapshot rather than live certification status.`;
          const block = aggregateBlock(agg);
          registerBlock = block;
          aggregateNoteText = aggregateNote(agg);
          const queryHash2 = await sha256Hex(q2.query);
          telemetry(env, ctx, tier, "ask", model, true, answer2.length, queryHash2, q2.lang, void 0, telemetryMeta());
          const tq2 = await chargeAnswerTokens(env, bucketId, void 0, q2.query.length, answer2.length, keyDayLimit);
          const payload = {
            answer: answer2,
            citations: [{ docidentifier: `${P().publisher.name}-CS certificate register (family ${agg.family})`, corpus: "register" }],
            model,
            query_hash: queryHash2,
            follow_ups: [],
            blocks: [block],
            context_applied: NO_CONTEXT,
            read: readAs(),
            ...ablate ? { ablate } : {},
            quota: { ...quota, ...tq2, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview }
          };
          if (live2) {
            live2.send({ type: "citations", citations: payload.citations, quota: payload.quota, context_applied: NO_CONTEXT });
            live2.send({ type: "token", v: answer2 });
            live2.send({ type: "done", model, query_hash: queryHash2, blocks: [block], follow_ups: [], context_applied: NO_CONTEXT, read: readAs() });
            live2.send({ type: "quota", quota: payload.quota });
            live2.close();
            return null;
          }
          return json(payload);
        }
      }
    }
    const regNote = aggregateNoteText ?? (register ? [registerNote(register.rows), certificateLinks(register.rows)].filter(Boolean).join("\n") : void 0);
    const platformCorpora = platformCorporaOf(DATASETS());
    const ops = platformCorpora.length ? await operationsLane(env.DB, q2.query) : { matched: [] };
    const registerOwns = !!register?.rows?.length;
    const registerCitation = registerOwns ? [{ docidentifier: `${P().publisher.name}-CS certificate register`, corpus: "register" }] : [];
    const escalationCitation = () => escalatedDoc ? [{ docidentifier: `${escalatedDoc.docidentifier} (the complete publication)`, corpus: "escalated" }] : [];
    const platformQuestion = understanding?.intent === "conversational" ? platformKnowledgeQuestion(q2.query, ops, [], DATASETS()) : { knowledge: false, corpora: platformCorpora };
    const conversational = conversationalLane(understanding?.intent, !!platformQuestion.knowledge, declaredCtx?.kind);
    if (conversational) {
      const queryHash2 = await sha256Hex(q2.query);
      const messages2 = [
        { role: "system", content: identityNote(!!member) },
        ...summary ? [{ role: "system", content: `Earlier in this conversation (summarized for continuity):
${summary}` }] : [],
        ...keptHistory.slice(-6),
        { role: "user", content: q2.query }
      ];
      if (live2) {
        if (readAs()) live2.send({ type: "read", read: readAs() });
        live2.send({ type: "citations", citations: [], context_applied: NO_CONTEXT, quota });
        const stats = {};
        let full = "";
        const stream = await generateStream(env, model, messages2, effort);
        try {
          if (stream) {
            for await (const tok of sseTokens(stream, stats)) {
              full += tok;
              live2.send({ type: "token", v: tok });
            }
          } else {
            live2.send({ type: "token", v: "The generation model is unavailable; please retry." });
          }
        } catch {
        }
        const tq2 = await chargeAnswerTokens(env, bucketId, stats, messageChars(messages2), full.length, probeTokensUsed, keyDayLimit);
        live2.send({ type: "quota", quota: { ...quota, ...tq2, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
        live2.send({ type: "done", model, query_hash: queryHash2, context_applied: NO_CONTEXT, read: readAs() });
        telemetry(env, ctx, tier, "ask", model, true, full.length, queryHash2, q2.lang, void 0, telemetryMeta());
        live2.close();
        return null;
      }
      let answer2 = await generateOnce(env, model, messages2, effort);
      if (answer2 === null) answer2 = await generateOnce(env, roleModel(env, "fallback"), messages2, effort);
      if (answer2 === null) {
        telemetry(env, ctx, tier, "ask", model, false, 0, queryHash2, q2.lang, void 0, telemetryMeta());
        return err(502, "generation_failed", "The generation model is unavailable; please retry.");
      }
      telemetry(env, ctx, tier, "ask", model, true, answer2.length, queryHash2, q2.lang, void 0, telemetryMeta());
      return json({ answer: answer2, citations: [], model, query_hash: queryHash2, follow_ups: [], context_applied: NO_CONTEXT, read: readAs(), quota });
    }
    if (draftAct) {
      const draftCtxApplied = declaredCtx ? appliedContext(declaredCtx, null) : NO_CONTEXT;
      const queryHash2 = await sha256Hex(q2.query);
      const liveCfg = liveDataConfig(env);
      const sessionRaw = rawSessionToken(req);
      let delegation;
      if (!member || !sessionRaw) delegation = { status: "unsigned" };
      else if (!liveCfg) delegation = { status: "not_configured" };
      else {
        const exchanged = await liveTokenFor(env, sessionRaw, member);
        delegation = exchanged.ok ? { status: "ok", token: exchanged.token } : { status: exchanged.reason };
      }
      const verdict = await prepareDraft(env, {
        act: draftAct,
        query: q2.query,
        history: keptHistory,
        member,
        delegation,
        platformClientId: liveCfg?.platformClientId,
        model: roleModel(env, "understand")
      });
      console.log("draft act:", draftAct, "\u2192", verdict.status === "draft" ? `draft (${Object.keys(verdict.draft.fields).length} fields)` : `refused (${verdict.reason})`);
      const citations2 = verdict.citation ? [{ ...verdict.citation, corpus: P().publisher.id }] : [];
      const draftPayload = verdict.status === "draft" ? verdict.draft : void 0;
      telemetry(env, ctx, tier, "ask", model, true, verdict.answer.length, queryHash2, q2.lang, void 0, telemetryMeta());
      if (live2) {
        if (readAs()) live2.send({ type: "read", read: readAs() });
        live2.send({ type: "citations", citations: citations2, context_applied: draftCtxApplied, ...draftPayload ? { draft: draftPayload } : {}, quota });
        live2.send({ type: "token", v: verdict.answer });
        live2.send({ type: "done", model, query_hash: queryHash2, context_applied: draftCtxApplied, read: readAs(), ...ablate ? { ablate } : {} });
        live2.close();
        return null;
      }
      const tq2 = await chargeAnswerTokens(env, bucketId, void 0, q2.query.length, verdict.answer.length, keyDayLimit);
      return json({ answer: verdict.answer, citations: citations2, model, query_hash: queryHash2, follow_ups: [], context_applied: draftCtxApplied, read: readAs(), ...draftPayload ? { draft: draftPayload } : {}, ...ablate ? { ablate } : {}, quota: { ...quota, ...tq2, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
    }
    if (apiCallIntent) {
      const callCtxApplied = declaredCtx ? appliedContext(declaredCtx, null) : NO_CONTEXT;
      const queryHash2 = await sha256Hex(q2.query);
      const verdict = await prepareApiCall(env, {
        intent: apiCallIntent,
        query: q2.query,
        history: keptHistory,
        member,
        declared: declaredCtx,
        model: roleModel(env, "acts")
      });
      console.log("api_call draft:", apiCallIntent, "\u2192", verdict.status === "draft" ? `draft (${verdict.draft.call.method} ${verdict.draft.call.path})` : `refused (${verdict.reason})`);
      const draftPayload = verdict.status === "draft" ? verdict.draft : void 0;
      telemetry(env, ctx, tier, "ask", model, true, verdict.answer.length, queryHash2, q2.lang, void 0, telemetryMeta());
      if (live2) {
        if (readAs()) live2.send({ type: "read", read: readAs() });
        live2.send({ type: "citations", citations: [], context_applied: callCtxApplied, ...draftPayload ? { draft: draftPayload } : {}, quota });
        live2.send({ type: "token", v: verdict.answer });
        live2.send({ type: "done", model, query_hash: queryHash2, context_applied: callCtxApplied, read: readAs(), ...ablate ? { ablate } : {} });
        live2.close();
        return null;
      }
      const tq2 = await chargeAnswerTokens(env, bucketId, void 0, q2.query.length, verdict.answer.length, keyDayLimit);
      return json({ answer: verdict.answer, citations: [], model, query_hash: queryHash2, follow_ups: [], context_applied: callCtxApplied, read: readAs(), ...draftPayload ? { draft: draftPayload } : {}, ...ablate ? { ablate } : {}, quota: { ...quota, ...tq2, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
    }
    let liveRecords;
    let accountNote;
    const modelDocHint = named ?? docScope ?? namedDocumentIn(q2.query);
    const boundModel = P().publisher.features?.model_plane ? await bindModelNode(env, {
      label: declaredCtx?.label,
      query: q2.query,
      standard: standardForDocNumber(modelDocHint?.doc_number),
      standardKeys
    }) ?? await bindConstraintByQuantities(env, q2.query, standardKeys) : null;
    if (boundModel) {
      ctxApplied = { ...ctxApplied, model: modelEcho(boundModel) };
      console.log("model plane: bound", boundModel.node_id, `[${boundModel.standard}]`, boundModel.clause?.urn ?? "no-clause", boundModel.gated ? "(gated: license)" : "");
    }
    const modelNote = boundModel && !boundModel.gated ? modelGroundingBlock(boundModel) : void 0;
    const memberDocs = member && !ablate?.noVerdict ? await memberDocFields(cfStore(env.DB), member.sub).catch(() => []) : [];
    const memberFieldsText = memberDocs.length ? fieldsAsText(memberDocs) : "";
    const statedText = memberFieldsText ? `${q2.query}
${memberFieldsText}` : q2.query;
    const memberDocNote = memberDocs.length ? `MEMBER DOCUMENT DATA \u2014 these are the QUESTION-ASKER'S OWN recorded values from their imported documents; treat them as the stated state for any conformance check, and cite the document name when you use them:
${memberFieldsText}` : void 0;
    let machineVerdict = boundModel && !boundModel.gated && !ablate?.noVerdict ? evaluate(boundModel.content, statedText) : null;
    if (machineVerdict === null && boundModel && !boundModel.gated) {
      try {
        const unitTokens = [...new Set(Object.values(extractParamsWithUnits(q2.query, symbolsIn(extractChecks(boundModel.content))).units).map((u) => u.toLowerCase()))];
        if (unitTokens.length) {
          const marks = unitTokens.map(() => "?").join(",");
          const rows = await env.DB.prepare(
            `SELECT lower(coalesce(json_extract(symbols, '$.ascii'), json_extract(symbols, '$.unicode'))) AS sym, dimension_ascii FROM units_db WHERE lower(coalesce(json_extract(symbols, '$.ascii'), json_extract(symbols, '$.unicode'))) IN (${marks})`
          ).bind(...unitTokens).all().catch(() => ({ results: [] }));
          const dimensions = {};
          for (const r of rows.results ?? []) dimensions[String(r.sym)] = String(r.dimension_ascii ?? "");
          machineVerdict = evaluate(boundModel.content, q2.query, { dimensions });
        }
      } catch {
      }
    }
    const machineNote = machineVerdict && boundModel ? verdictNote(machineVerdict, boundModel) : void 0;
    const modelNodeRows = async (kind, docNum) => {
      const attempt = (num3) => {
        const sql = num3 ? `SELECT standard, node_id, content FROM model_nodes WHERE kind = '${kind}' AND standard LIKE '%' || ?1` : `SELECT standard, node_id, content FROM model_nodes WHERE kind = '${kind}'`;
        return num3 ? env.DB.prepare(sql).bind(num3) : env.DB.prepare(sql);
      };
      let rows = await attempt(docNum).all().catch(() => ({ results: [] }));
      if (!(rows.results ?? []).length && docNum && docNum.includes("-")) {
        rows = await attempt(docNum.replace(/-\d+$/, "")).all().catch(() => ({ results: [] }));
      }
      return rows;
    };
    let conditionVerdict = null;
    let conditionStandard = null;
    if (!machineVerdict && !boundModel && !ablate?.noVerdict && P().publisher.features?.model_plane) {
      const ql = q2.query.toLowerCase();
      const severityWord = /\b(severity|test|valid|tolerance|condition|within)\b/.test(ql);
      const stated = quantitiesIn(statedText);
      if (severityWord && Object.keys(stated).length >= 1) {
        const docNum = modelDocHint?.doc_number;
        const rows = await modelNodeRows("condition_set", docNum);
        const candidates = (rows.results ?? []).filter((r) => {
          const entry = licensedEntryForPackage(String(r.standard));
          return !entry || (standardKeys?.has(entry.key) ?? false);
        });
        const v = evaluateConditionSets(
          candidates.map((r) => ({ node_id: String(r.node_id), content: JSON.parse(String(r.content ?? "{}")) })),
          q2.query
        );
        if (v) {
          conditionVerdict = v;
          conditionStandard = String(rows.results?.[0]?.standard ?? "");
        }
      }
    }
    const conditionNote = conditionVerdict && conditionStandard ? `${conditionVerdict.note} (computed from the ${conditionStandard} condition sets \u2014 machine evaluation, cite the package's clause.)` : void 0;
    const verdictBlock = machineVerdict ? {
      unit_id: boundModel.node_id,
      type: "verdict",
      docidentifier: `${P().publisher.name} model (${boundModel.standard})`,
      payload: {
        verdict: machineVerdict.verdict,
        on_violation: machineVerdict.on_violation,
        violation_meaning: machineVerdict.violation_meaning,
        missing: machineVerdict.missing,
        checks: machineVerdict.checks
      }
    } : null;
    if (machineVerdict) console.log("verdict engine:", boundModel.node_id, "\u2192", machineVerdict.verdict.toUpperCase(), machineVerdict.missing.length ? `(missing ${machineVerdict.missing.join(",")})` : "");
    const conditionBlock = conditionVerdict ? {
      unit_id: conditionVerdict.matched[0] ?? conditionVerdict.nearest.node_id,
      type: "verdict",
      docidentifier: `${P().publisher.name} model (${conditionStandard})`,
      payload: {
        verdict: conditionVerdict.verdict,
        missing: [],
        checks: conditionVerdict.checks.map((c) => ({
          expression: `${c.quantity_kind} within ${c.band}`,
          values: { stated: c.stated },
          result: c.in_band
        })),
        ...conditionVerdict.nearest ? { nearest: conditionVerdict.nearest } : { matched: conditionVerdict.matched }
      }
    } : null;
    if (conditionVerdict) console.log("condition engine:", conditionVerdict.matched.join("|") || conditionVerdict.nearest.node_id, "\u2192", conditionVerdict.verdict.toUpperCase());
    let aggregationVerdict = null;
    let aggregationStandard = null;
    if (!machineVerdict && !boundModel && !conditionVerdict && P().publisher.features?.model_plane) {
      const docNum = modelDocHint?.doc_number;
      const rows = await modelNodeRows("table", docNum);
      const candidates = (rows.results ?? []).filter((r) => {
        const entry = licensedEntryForPackage(String(r.standard));
        return !entry || (standardKeys?.has(entry.key) ?? false);
      });
      const v = evaluateAggregation(
        candidates.map((r) => ({ node_id: String(r.node_id), content: JSON.parse(String(r.content ?? "{}")) })),
        q2.query
      );
      if (v) {
        aggregationVerdict = v;
        aggregationStandard = String(rows.results?.[0]?.standard ?? "");
      }
    }
    const aggregationNote = aggregationVerdict ? `${aggregationVerdict.note}${aggregationStandard ? ` (standard ${aggregationStandard}.)` : ""}` : void 0;
    const aggregationBlock = aggregationVerdict ? {
      unit_id: aggregationVerdict.table,
      type: "verdict",
      docidentifier: `${P().publisher.name} model table${aggregationStandard ? ` (${aggregationStandard})` : ""}`,
      payload: {
        check: `${aggregationVerdict.operation}: ${aggregationVerdict.column ?? aggregationVerdict.table_title ?? aggregationVerdict.table} = ${aggregationVerdict.value}${aggregationVerdict.unit ? ` ${aggregationVerdict.unit}` : ""}`,
        meaning: aggregationVerdict.table_title,
        operation: aggregationVerdict.operation,
        value: aggregationVerdict.value,
        unit: aggregationVerdict.unit,
        row: aggregationVerdict.row
      }
    } : null;
    if (aggregationVerdict) console.log("aggregation engine:", aggregationVerdict.operation, aggregationVerdict.table, "\u2192", aggregationVerdict.value);
    let boundaryNote = null;
    let boundaryBoost;
    let licensedDocNumbers;
    let editionBoost;
    try {
      const fam = understanding?.doc ? refCodec().familyOf(understanding.doc) : null;
      if (fam) {
        const row = await env.DB.prepare("SELECT edition FROM documents WHERE family = ?1 AND active = 1 ORDER BY edition DESC LIMIT 1").bind(fam).first().catch(() => null);
        if (row?.edition) editionBoost = String(row.edition);
      }
    } catch {
    }
    const lexicalBoost = [boundaryBoost, editionBoost].filter(Boolean).join(" ") || void 0;
    if (P().sources?.licensed?.length) {
      const match = matchLicensedTopic(q2.query, P().sources.licensed);
      if (match && (standardKeys?.has(match.entry.key) ?? false)) {
        licensedDocNumbers = match.entry.package ? [match.entry.package] : void 0;
      } else if (match && !(standardKeys?.has(match.entry.key) ?? false)) {
        const docNum = match.entry.doc_number ?? "";
        boundaryBoost = docNum || void 0;
        let citing = [];
        if (docNum) {
          const rows = await env.DB.prepare(
            "SELECT n.label AS label FROM graph_edges e JOIN graph_nodes n ON e.src = n.id WHERE e.kind = 'cites' AND e.dst LIKE ?1 LIMIT 4"
          ).bind(`%${docNum}%`).all().catch(() => ({ results: [] }));
          citing = (rows.results ?? []).map((r) => String(r.label ?? "").replace(/^doc:/, ""));
        }
        boundaryNote = boundaryNoteText(match, citing);
      }
    }
    const routeMode = ablate?.route ?? "adaptive";
    const routed = routeMode === "adaptive" ? routeFor(understanding, q2.query) : { route: routeMode, features: [`forced-${routeMode}`] };
    const routeSubset = ablate?.stages ?? (routed.route === "fast" ? fastRouteStages(STAGE_NAMES) : null);
    if (routeSubset) console.log("route:", routed.route, routed.features.join("+"), "\u2014", STAGE_NAMES.length - routeSubset.length, "lanes dropped");
    const crag = { grade: null, corrective: null };
    const decisionsArmed = decisionsEnabled(env) && !ablate?.noDecisions;
    const decisionsGatePromise = decisionsArmed ? gateQuestion(env, q2.query) : Promise.resolve(null);
    try {
      const tR = Date.now();
      if (declaredCtx?.kind === "account") {
        const live3 = await resolveLiveAccount(env, rawSessionToken(req), member);
        if (live3.status === "ok") {
          liveRecords = live3.records;
          ctxApplied = appliedContext(declaredCtx, null, void 0, {
            read_at: live3.readAt,
            stores: live3.stores,
            records: live3.records.length
          });
          const lines = live3.records.map(
            (r) => `- ${r.label} [${[r.status, r.detail].filter(Boolean).join("; ")}] ${r.url}`
          );
          accountNote = `Live account data (read ${live3.readAt} from ${P().prompts.vars.account_note_source ?? `the user's own ${P().publisher.product_name} account`} \u2014 exactly what they may see, never more):
` + (lines.length ? lines.join("\n") : "(the account surfaces answered empty)") + `
Answer account questions from these records ONLY: name the record when you use it, never invent one, and say honestly when they do not hold the answer. The corpus passages still ground the regulatory claims (the requirements, the procedures); the records are the user's own work.`;
          console.log("live data:", live3.records.length, "records from", live3.stores.join("+") || "none");
        } else {
          const note = live3.reason === "sign_in_required" ? "sign-in-required" : live3.reason === "window_expired" ? "live-window-expired" : "live-unavailable";
          ctxApplied = appliedContext(declaredCtx, null, note);
          accountNote = live3.reason === "sign_in_required" ? "Context note: the user asked with the 'my account' context but is not signed in \u2014 the account data was NOT read; answer from the corpus and say so." : live3.reason === "window_expired" ? "Context note: the user's live access window lapsed \u2014 the account data was NOT read; answer from the corpus, say the live read did not happen, and suggest signing in again to refresh it." : "Context note: the live account read was refused or unreachable \u2014 the account data was NOT read; answer from the corpus and say so honestly.";
          console.log("live data: not read \u2014", live3.reason);
        }
      }
      retrieved = await retrieve(env, q2.query, {
        prev,
        understanding,
        federate,
        userDocs,
        warmEmbed,
        graphDocNumbers,
        sealScope: declaredScoped ? docScope : null,
        optimisticHits,
        optimisticVec,
        datasetScope: narrowed ? corpora : null,
        standardKeys,
        lexicalBoost,
        licensedDocNumbers,
        ...routeSubset ? { stageSubset: routeSubset } : {}
      });
      stageTiming["retrieve-core"] = Date.now() - tR;
      console.log("stage: retrieve", Date.now() - tR, "ms");
      const docScoped = !!understanding?.doc_number;
      const gradePromise = docScoped ? Promise.resolve("skipped-doc-scoped") : (() => {
        const tg = Date.now();
        return gradeRetrieval(env.AI, roleModel(env, "grader"), q2.query, retrieved.hits.map((h) => h.text)).catch(() => null).finally(() => stageTiming["grade"] = Date.now() - tg);
      })();
      if (retrieved.hits.length >= 4 && (member || understanding?.complexity === "complex")) {
        const tl = Date.now();
        const reordered = await listwiseRerank(env, roleModel(env, "listwise"), understanding?.standalone_query || q2.query, retrieved.hits);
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
        const broaden = `${understanding.standalone_query || q2.query} ${understanding.docidentifier}`.trim();
        const tc = Date.now();
        const second = await retrieve(env, q2.query, { prev, understanding, queryOverride: broaden, federate, userDocs, datasetScope: narrowed ? corpora : null, standardKeys, sealScope: declaredScoped ? docScope : null, lexicalBoost, licensedDocNumbers, ...routeSubset ? { stageSubset: routeSubset } : {} });
        const grade2 = await gradeRetrieval(env.AI, roleModel(env, "grader"), q2.query, second.hits.map((h) => h.text));
        stageTiming.corrective = Date.now() - tc;
        if (grade2 === "good") retrieved = second;
        crag.corrective = { fired: true, accepted: grade2 === "good", grade: grade2 };
      }
    } catch (e) {
      console.log("ask: retrieval failed:", String(e).slice(0, 300));
      telemetry(env, ctx, tier, "ask", MODELS.embed, false, 0, await sha256Hex(q2.query), q2.lang, void 0, telemetryMeta());
      return finishLine("Search is briefly busy \u2014 please retry in a moment.");
    }
    {
      const figs = retrieved.hits.filter((h) => h.metadata.block === "figure" && h.metadata.unit_id).slice(0, 20);
      if (figs.length) {
        try {
          const rows = await unitPayloadRows(
            env.DB,
            figs.map((h) => ({ unit_id: String(h.metadata.unit_id), doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier }))
          );
          rows.forEach((row, i) => {
            if (!row) return;
            let d;
            try {
              d = JSON.parse(String(row.payload))?.description;
            } catch {
              return;
            }
            if (typeof d === "string" && d.trim()) figs[i].metadata.figure_description = d.slice(0, 600);
          });
        } catch {
        }
      }
    }
    const { hits } = retrieved;
    if (hits.length === 0 && !liveRecords?.length && (!boundModel || boundModel.gated)) {
      const answer2 = licenseBoundaryRefusal(modelDocHint?.doc_number ?? understanding?.doc_number ?? null, standardKeys) ?? refusalAnswer();
      const out2 = { answer: answer2, citations: [], model, query_hash: await sha256Hex(q2.query), context_applied: ctxApplied, ...ablate ? { ablate } : {}, route: { route: routed.route, features: routed.features } };
      telemetry(env, ctx, tier, "ask", model, true, answer2.length, out2.query_hash, q2.lang, void 0, telemetryMeta());
      return json({ ...out2, quota });
    }
    const processNote = understanding?.process_intent ? P().retrieval.process_note : void 0;
    const licenseNote = licenseBoundaryNote(modelDocHint?.doc_number ?? understanding?.doc_number ?? null, standardKeys);
    const glossaryForNote = (() => {
      const g = retrieved.glossary ?? [];
      if (!g.length) return g;
      const dt = (understanding?.defined_terms ?? []).map((s) => s.toLowerCase());
      if (!dt.length) return g;
      const matched = g.filter((x) => dt.some((d) => x.term.toLowerCase().includes(d.split(" ")[0]) || d.includes(x.term.toLowerCase().split(" ")[0])));
      return matched.length ? matched : g;
    })();
    const vocabNote = glossaryForNote.length ? "Vocabulary binding \u2014 defined terms in the indexed corpus that may name this question's subject:\n" + glossaryForNote.map((g) => `- ${g.term} (${g.docidentifier}): ${g.definition}`).join("\n") + "\nIf the question describes a symptom or behavior in everyday words, OPEN the answer by naming the matching defined term, quote its definition, and cite its defining publication; keep using that term throughout. Match TIME SCALE carefully: change under a constant load over minutes/hours is creep; change over months/years of use is span stability or durability \u2014 do not call long-term drift creep." : void 0;
    const opsHits = ops.matched.map((m) => ({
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
        text_ref: ""
      },
      text: `${m.anchor} \u2014 ${m.text}`
    }));
    const passagePool = registerOwns ? [...opsHits, ...hits].filter((h) => !!h.metadata.cert_holder) : [...opsHits, ...hits];
    const baseNotes = [ops.note, processNote, eNote, regNote, memberDocNote, contextNote(declaredCtx, docScope), accountNote, modelNote, vocabNote, memNote, machineNote, conditionNote, aggregationNote, boundaryNote, licenseNote];
    const promptNotes = [...baseNotes, ...retrieved.notes ?? []].filter(Boolean).join("\n") || void 0;
    const built = buildMessages(
      q2.query,
      passagePool,
      q2.lang,
      keptHistory,
      promptNotes,
      summary,
      budget,
      ablate?.noCompress !== true
    );
    let escalateAnswer = false;
    let escalatedDoc = null;
    let messages = built.messages;
    let usedHits = built.usedHits;
    const escalateWanted = crag.grade === "weak" && !crag.corrective?.accepted;
    if (escalateWanted && understanding?.docidentifier && (tier === "member" || tier === "key") && !withImage) {
      const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const bucket = tier === "key" ? `key:${key.id}` : `sub:${member.sub}`;
      if (await escalationAllowed(env.CACHE, bucket, num(env, "ESCALATION_DAILY", ESCALATION_DAILY_DEFAULT), day)) {
        const doc = await assembleDocument(cfStore(env.DB), understanding.docidentifier, 9e5, q2.lang || "en").catch(() => null);
        if (doc && doc.text.length > 2e4) {
          const history2 = keptHistory.slice(-6);
          messages = [
            { role: "system", content: escalationSystem() },
            ...history2,
            { role: "user", content: `Question: ${q2.query}

Publication ${doc.docidentifier}${doc.truncated ? " (truncated)" : ""}:

${doc.text}` }
          ];
          usedHits = [];
          escalatedDoc = doc;
          escalateAnswer = true;
          await chargeEscalation(env.CACHE, bucket, day);
          console.log("escalation: answering from the whole", doc.docidentifier, `(${doc.text.length} chars)`);
        }
      }
    }
    const decisionPromise = decisionsArmed && decisionsGatePromise ? decisionsGatePromise.then((g) => g != null && g >= THRESHOLDS.decisionsGateMin ? runDecisionPass(env, {
      question: q2.query,
      gate: g,
      passages: usedHits.map((h) => h.text),
      docidentifier: understanding?.docidentifier ?? null
    }) : null) : Promise.resolve(null);
    await attachFigureImages(env, messages, usedHits, q2.query);
    const pendingTools = [];
    if (multiTurn && env.DB && !nameplate?.manufacturer) {
      try {
        const imageTurn = typeof withImage === "string";
        if (imageTurn) mark("Reading the photograph to identify the instrument");
        for (let round = 0; round < 3; round++) {
          const imageNote = imageTurn && round === 0 ? "A photograph of the instrument is attached after this message. Transcribe the maker, model and any printed certificate number you can read FROM THE PHOTOGRAPH ITSELF, then emit the TOOL line with those tokens as the query \u2014 never invented, and never tokens taken from any register content elsewhere in the context (a register row's holder is not the plate's maker; observed live 2026-10-04)." : "";
          const continueNote = round > 0 ? "The tool results above are in hand. Answer now without a TOOL line, or issue exactly one more TOOL line if one more query is genuinely needed." : "";
          const probeMessages = [...messages.slice(0, -1), { role: "user", content: [TOOL_DECLARATION, imageNote, continueNote, q2.query].filter(Boolean).join("\n\n") }];
          if (imageTurn && round === 0) probeMessages.push({ role: "user", content: [{ type: "image_url", image_url: { url: withImage } }] });
          const probe = await env.AI.run(model, {
            messages: probeMessages,
            max_tokens: 700,
            reasoning_effort: imageTurn && round === 0 ? "high" : "low"
          });
          const probeText = typeof probe?.response === "string" ? probe?.response : probe?.choices?.[0]?.message?.content ?? "";
          probeTokensUsed += usageTotal(probe?.usage) ?? 0;
          const nativeCall = Array.isArray(probe?.tool_calls) ? probe.tool_calls[0]?.function : null;
          const call = nativeCall ? {
            name: String(nativeCall.name ?? ""),
            args: (() => {
              try {
                return typeof nativeCall.arguments === "string" ? JSON.parse(nativeCall.arguments) : nativeCall.arguments ?? {};
              } catch {
                return {};
              }
            })()
          } : parseToolCall(probeText);
          if (!call || !call.name) break;
          const result = await runTool(env, call);
          if (!result) break;
          mark(`${result.name} \u2014 ${result.query}`.slice(0, 140));
          messages.push({ role: "system", content: toolNote(result) });
          pendingTools.push(result);
          console.log("agent-tool:", result.name, JSON.stringify(result.query), "->", result.output.slice(0, 80));
        }
      } catch {
      }
    }
    if (withImage) {
      const wantsMarkings = /\b(mark(ing|ings)?|nameplate|label|inscription|engrav|sticker|plate)\b|certificat/i.test(q2.query);
      const last = messages[messages.length - 1];
      const note = wantsMarkings ? "\n\n(The user attached a photo with this question. First transcribe every inscription you can actually read in the image \u2014 names, model references, accuracy classes, numeric values with their units, certificate or approval numbers \u2014 quoting them verbatim. Then answer the question from the numbered passages, citing the requirement each interpretation rests on. If an inscription is unreadable, say so; never invent a marking.)" : "\n\n(The user attached an image with this question; interpret it directly when answering.)";
      if (typeof last.content === "string") {
        last.content = last.content + note;
      } else {
        const textPart = last.content.find((p) => p.type === "text");
        if (textPart) textPart.text += note;
      }
      messages.push({ role: "user", content: [{ type: "image_url", image_url: { url: withImage } }] });
      console.log("user image attached to generation");
    }
    const queryHash = await sha256Hex(q2.query);
    const cites = escalateAnswer ? escalationCitation() : [...registerCitation, ...boundModel ? [modelCitation(boundModel), ...citations(usedHits)] : citations(usedHits)];
    if (live2) {
      const stream = await generateStream(env, model, messages, routeEffort(routed.route)) ?? await generateStream(env, roleModel(env, "fallback"), flattenForTextModel(messages), routeEffort(routed.route));
      if (stream) {
        const send = (obj) => live2.send(obj);
        for (const step of agentSteps) {
          try {
            send({ type: "agent", step });
          } catch {
          }
        }
        for (const t of pendingTools) {
          try {
            send({ type: "tool", name: t.name, query: t.query });
          } catch {
          }
        }
        send({ type: "read", read: readAs() });
        const sourceQuality = answerQuality(cites.map((c) => c.quality));
        send({ type: "citations", citations: cites, context_applied: ctxApplied, ...sourceQuality ? { source_quality: sourceQuality, confidence_note: qualityNote(sourceQuality), ...sourceQuality === "ocr" ? { experimental_sources: experimentalSourceLabels(cites) } : {} } : {}, ...liveRecords ? { records: liveRecords } : {}, quota });
        const stats = {};
        let full = "";
        let streamRestarts = 0;
        try {
          let headSettled = false;
          for await (const tok of sseTokens(stream, stats)) {
            full += tok;
            if (headSettled) {
              send({ type: "token", v: tok });
              continue;
            }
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
                { role: "system", content: headViolation }
              ], routeEffort(routed.route));
              if (regen) {
                full = "";
                for await (const tok2 of sseTokens(regen, stats)) {
                  full += tok2;
                  send({ type: "token", v: tok2 });
                }
              } else {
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
        }
        const tq2 = await chargeAnswerTokens(env, bucketId, stats, messageChars(messages), full.length, probeTokensUsed, keyDayLimit);
        send({ type: "quota", quota: { ...quota, ...tq2, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } });
        if (register?.rows?.length && full.includes(refusalAnswer())) {
          console.log("blind-answer(stream): regenerating once");
          streamRestarts += 1;
          mark("Re-answering from the register results");
          send({ type: "retry" });
          const regen = await generateStream(env, model, [
            ...messages.slice(0, -1),
            { role: "user", content: "The certificate register note above lists actual matching certificate rows. Present those rows \u2014 number, holder, model, status, and every document link \u2014 as the answer. Do not claim that nothing was provided." },
            messages[messages.length - 1]
          ], routeEffort(routed.route));
          if (regen) {
            full = "";
            try {
              for await (const tok of sseTokens(regen)) {
                full += tok;
                send({ type: "token", v: tok });
              }
            } catch {
            }
          }
        }
        if (!escalateAnswer && docOverviewRefusal({ answer: full, refusal: refusalAnswer(), understanding, used: usedHits })) {
          console.log("blind-answer(doc, stream): the named document's passages were in the prompt but the answer refused \u2014 regenerating once");
          streamRestarts += 1;
          mark("Re-answering from the document's passages");
          send({ type: "retry" });
          const regen = await generateStream(env, model, [
            ...messages.slice(0, -1),
            { role: "user", content: docOverviewInstruction(understanding.docidentifier ?? understanding.doc_number) },
            messages[messages.length - 1]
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
            } catch {
            }
          }
        }
        if (escalateAnswer && escalatedDoc && !full.includes(refusalAnswer())) {
          const verdict = verifyAnchors(full, escalatedDoc.clauses);
          if (!verdict.ok) {
            console.log("escalation: unverifiable clause citations", verdict.missing.join(","), "\u2014 refusing honestly");
            full = refusalAnswer();
            send({ type: "token", v: refusalAnswer() });
          }
        }
        const offerLed = redirectOffer(full);
        const streamedCites = offerLed ? false : answerCites(full);
        let canonical0 = exciseMisplacedPin(canonicalRefusal(full.replace(/^TOOL [a-z_.]+.*$\n?/gm, "").replace(/^\n+/, ""), refusalScope(streamedCites, offerLed)), streamedCites);
        if (mixedRefusal(canonical0)) {
          console.log("mixed-refusal(stream): content beside the pin \u2014 served as the pin");
          canonical0 = pureRefusal(canonical0);
        }
        const c2 = canonical0.includes(refusalAnswer()) ? { text: canonical0, blocks: [], dropped: [] } : await contractV2(env.DB, canonical0, usedHits);
        let streamedCompletionBlocks = [];
        let streamedDecisions;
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
            streamedCompletionBlocks.push(...await completeFigures(env.DB, canonical0, [...c2.blocks, ...streamedCompletionBlocks], usedHits, q2.query, understanding?.docidentifier ?? null));
            if (streamedCompletionBlocks.length) console.log("streamed completion:", streamedCompletionBlocks.length, "block(s) attached");
          } catch {
          }
        }
        send({
          type: "done",
          model,
          query_hash: queryHash,
          follow_ups: refusalShaped(canonical0, refusalScope(answerCites(full))) ? [] : understanding?.follow_ups ?? [],
          ...streamedDecisions ? { decisions: streamedDecisions } : {},
          blocks: [...c2.blocks, ...verdictBlock ? [verdictBlock] : [], ...conditionBlock ? [conditionBlock] : [], ...aggregationBlock ? [aggregationBlock] : [], ...streamedCompletionBlocks],
          context_applied: ctxApplied,
          read: readAs(),
          // the evidence view's ground truth: the exact passages this
          // answer was built from, compact — cache hits carry none,
          // because the cache stores the answer and never the passages
          passages: usedHits.slice(0, 8).map((h) => ({ d: h.metadata.docidentifier ?? "", a: h.metadata.clause_anchor ?? "", t: (h.text ?? "").slice(0, h.metadata.block === "table" ? 1400 : 600), b: h.metadata.block === "table" || void 0, ...h.metadata.table_selection ? { s: h.metadata.table_selection } : {} }))
        });
        telemetry(env, ctx, tier, "ask", model, true, c2.text.length, queryHash, q2.lang, void 0, telemetryMeta());
        const canonical = c2.text;
        let streamedEntailment = null;
        let streamedNote = "";
        if (THRESHOLDS.entailmentGate && sourceQuality && usedHits.length && !canonical.includes(refusalAnswer())) {
          const raced = await Promise.race([
            scoreFaithfulness(env.AI, roleModel(env, "grader"), canonical, usedHits.map((h) => h.text)),
            new Promise((r) => setTimeout(() => r(null), THRESHOLDS.entailmentBudgetMs))
          ]);
          if (raced) {
            const v = entailmentVerdict(raced.score, THRESHOLDS.entailmentSupportedFloor, THRESHOLDS.entailmentPartialFloor);
            streamedEntailment = { support: v.support, score: Math.round(raced.score * 100) / 100, ...raced.ungrounded_claims?.length ? { ungrounded: raced.ungrounded_claims.slice(0, 3) } : {} };
            streamedNote = v.note;
            if (v.support !== "supported") console.log("entailment(stream):", v.support, raced.score);
            send({ type: "confidence", source_quality: sourceQuality, confidence_note: streamedNote || qualityNote(sourceQuality), ...streamedEntailment ? { entailment: streamedEntailment } : {} });
          }
        }
        const streamedAnchors = checkQuoteAnchors(canonical, usedHits.map((h) => h.text));
        const streamedRetyped = tableRetyped(canonical, usedHits.some((h) => h.metadata.unit_id && h.metadata.block === "table"));
        const streamed = { total: streamedAnchors.total, violations: streamedRetyped ? ["table-retyped"] : streamedAnchors.violations };
        if (streamed.violations.length > 0) {
          console.log("anchors:", streamed.violations.length, "of", streamed.total, "unverified \u2014 not caching");
          try {
            live2.send({
              type: "contract",
              verified: streamed.total - streamed.violations.length,
              violations: streamed.violations.slice(0, 5),
              note: "the streamed answer carried unverified quote anchors \u2014 the json lane enforces this contract by regeneration; treat the quoted spans as unverified"
            });
          } catch {
          }
        }
        if (body?.manifest === true) {
          try {
            live2.send({ type: "manifest", manifest: {
              index_version: env.INDEX_VERSION,
              corpus_gen: gen,
              model,
              effort: answerEffort(env),
              fresh,
              lane: "stream",
              citations: usedHits.length,
              retrieval: usedHits.map((h, i) => ({
                rank: i + 1,
                doc_id: h.metadata.doc_id,
                clause_anchor: h.metadata.clause_anchor ?? null,
                score: h.score,
                rerank_score: h.rerank_score ?? null
              })),
              stages: stageTiming,
              generate_retries: generateRetries,
              restarts: streamRestarts,
              crag: { retrieval_grade: crag.grade, corrective: crag.corrective, passages: null, note: "per-passage grades ride the json lane's manifest" },
              entailment: streamedEntailment,
              contract: { verified: streamed.total - streamed.violations.length, violations: streamed.violations.slice(0, 5) },
              total_ms: Date.now() - tStart
            } });
          } catch {
          }
        }
        if (streamed.violations.length === 0 && canonical.length > 0 && !contextual && !declaredCtx && !registerBypass && cacheableAnswer(canonical, refusalScope(answerCites(canonical))) && !ablate) {
          ctx.waitUntil(
            env.CACHE.put(exactCacheKey(env.INDEX_VERSION, gen, ns, await sha256Hex(cacheKeyMaterial(q2.query, q2.lang, salt))), JSON.stringify({ answer: canonical, citations: cites, model, query_hash: queryHash, ...sourceQuality ? { source_quality: sourceQuality, confidence_note: streamedNote || qualityNote(sourceQuality) } : {}, ...streamedEntailment ? { entailment: streamedEntailment } : {} }), { expirationTtl: LIMITS.cacheTtlSec })
          );
        }
        live2.close();
      } else {
        live2.send({ type: "token", v: "The generation model is unavailable; please retry." });
        live2.send({ type: "done", model, query_hash: "", context_applied: NO_CONTEXT });
        live2.close();
        return null;
      }
      return null;
    }
    const tGen = Date.now();
    let answer = null;
    if (ablate?.speculative) {
      const spec = await speculativeDraftVerify(env, {
        query: q2.query,
        hits: usedHits,
        lang: q2.lang,
        draftModel: roleModel(env, "member"),
        verifierModel: roleModel(env, "verifier")
      }).catch((e) => {
        console.log("speculative: failed, falling through \u2014", String(e).slice(0, 120));
        return null;
      });
      if (spec) {
        answer = spec.answer;
        stageTiming.speculative = Date.now() - tGen;
        console.log("speculative:", spec.nDrafts, "drafts,", spec.chosen, "viable \u2014 verified");
      }
    }
    if (!answer) answer = await generateOnce(env, model, messages, routeEffort(routed.route));
    if (answer === null) {
      generateRetries += 1;
      const flat = flattenForTextModel(messages);
      answer = await generateOnce(env, roleModel(env, "fallback"), flat, routeEffort(routed.route));
    }
    if (answer === null) {
      telemetry(env, ctx, tier, "ask", model, false, 0, queryHash, q2.lang, void 0, telemetryMeta());
      return err(502, "generation_failed", "The generation model is unavailable; please retry.");
    }
    const scrubToolLines = (t) => t.replace(/^TOOL [a-z_.]+.*$\n?/gm, "").replace(/^\n+/, "");
    if (answer) answer = scrubToolLines(answer);
    if (answer) answer = canonicalRefusal(answer, refusalScope(answerCites(answer)));
    if (answer) answer = scrubToolLines(answer);
    if (answer) answer = exciseMisplacedPin(answer, answerCites(answer));
    if (answer && !escalateAnswer && docOverviewRefusal({ answer, refusal: refusalAnswer(), understanding, used: usedHits })) {
      console.log("blind-answer(doc): the named document's passages were in the prompt but the answer refused \u2014 regenerating once");
      generateRetries += 1;
      const regen = await generateOnce(env, model, [
        ...messages.slice(0, -1),
        { role: "user", content: docOverviewInstruction(understanding.docidentifier ?? understanding.doc_number) },
        messages[messages.length - 1]
      ], routeEffort(routed.route));
      if (regen) {
        const grounded = exciseMisplacedPin(canonicalRefusal(scrubToolLines(regen), refusalScope(answerCites(regen))), answerCites(regen));
        if (!grounded.includes(refusalAnswer())) {
          answer = grounded;
          console.log("blind-answer(doc): regeneration grounded");
        }
      }
    }
    stageTiming.generate = Date.now() - tGen;
    let used = usedHits;
    if (answer && !answer.includes(refusalAnswer())) {
      const anchors = checkQuoteAnchors(answer, used.map((h) => h.text));
      const hasTableUnit = used.some((h) => h.metadata.unit_id && h.metadata.block === "table");
      const retyped = tableRetyped(answer, hasTableUnit);
      const unreferenced = (() => {
        if (!hasTableUnit || answer.includes("[[u:")) return false;
        const norm2 = (s) => (s.match(/\d[\d ,.]{1,8}\d/g) ?? []).map((x) => x.replace(/[ ,.]/g, ""));
        const nums = norm2(answer);
        if (nums.length < 2) return false;
        const tableNums = new Set(
          norm2(used.filter((h) => h.metadata.unit_id && h.metadata.block === "table").map((h) => h.text).join(" "))
        );
        return nums.filter((n) => tableNums.has(n)).length >= 2;
      })();
      const offerLed0 = redirectOffer(answer);
      const mixed0 = mixedRefusal(answer);
      const guardNote = guardViolation(answer);
      if (anchors.violations.length > 0 || retyped || unreferenced || guardNote || mixed0) {
        console.log("contract check:", anchors.violations.length, "anchor violations; tableRetyped:", retyped, "; tableDataUnreferenced:", unreferenced, "; toolNarration:", toolNarration(answer), "; intentPreamble:", intentPreamble(answer), "; redirectOffer:", offerLed0, "; mixedRefusal:", mixed0, "\u2014 regenerating");
        const tableUnitId = unreferenced ? used.find((h) => h.metadata.unit_id && h.metadata.block === "table")?.metadata.unit_id : void 0;
        const note = guardNote ? guardNote : mixed0 ? MIXED_REFUSAL_NOTICE : retyped || unreferenced ? `Correction notice: your draft reproduced a table as markdown or presented a served table's data without its reference. Rewrite the answer: describe the table in prose, cite the clause, and write the reference token [[u:${tableUnitId ?? "<unit id>"}]] exactly where the table belongs. Do not render any table as markdown.` : ANCHOR_CORRECTION_NOTE;
        generateRetries += 1;
        const corrected = await generateOnce(env, model, [...messages, { role: "system", content: note }], routeEffort(routed.route));
        if (corrected) {
          const correctedAnswer = canonicalRefusal(corrected, refusalScope(answerCites(corrected)));
          const retryAnchors = checkQuoteAnchors(correctedAnswer, used.map((h) => h.text));
          const retryRetyped = tableRetyped(correctedAnswer, hasTableUnit);
          const resolvesMix = !mixed0 || !mixedRefusal(correctedAnswer);
          if (resolvesMix && (retryAnchors.violations.length < anchors.violations.length || !retryRetyped && retyped || unreferenced && correctedAnswer.includes("[[u:") || !toolNarration(correctedAnswer) || !intentPreamble(correctedAnswer) || !redirectOffer(correctedAnswer))) {
            answer = correctedAnswer;
          }
        }
      }
      if (offerLed0 && redirectOffer(answer)) {
        console.log("redirect-offer: the regeneration still opened with a menu \u2014 the pin replaces the opening offer");
        answer = canonicalRefusal(answer, refusalScope(false, true));
      }
    }
    if (answer && mixedRefusal(answer)) {
      console.log("mixed-refusal: the draft still both refused and answered \u2014 served as the pin");
      answer = pureRefusal(answer);
    }
    if (answer && !escalateAnswer && !registerOwns && !answer.includes(refusalAnswer())) {
      const reflection = await reflect(env.AI, roleModel(env, "grader"), q2.query, answer, used.map((h) => h.text), promptNotes);
      console.log("reflection:", reflection ? reflection.grounded ? "grounded" : "ungrounded" : "null");
      if (reflection && !reflection.grounded && reflection.missing_info) {
        const retryRetrieve = await retrieve(env, q2.query, {
          prev,
          understanding: { ...understanding, standalone_query: `${understanding?.standalone_query || q2.query} ${reflection.missing_info}` },
          federate,
          userDocs,
          sealScope: declaredScoped ? docScope : null,
          datasetScope: narrowed ? corpora : null,
          standardKeys,
          lexicalBoost,
          licensedDocNumbers,
          ...routeSubset ? { stageSubset: routeSubset ?? void 0 } : {}
        });
        if (retryRetrieve.hits.length > 0) {
          const retryNotes = [...baseNotes, ...retryRetrieve.notes ?? []].filter(Boolean).join("\n") || void 0;
          const { messages: retryMessages, usedHits: retryUsed } = buildMessages(q2.query, retryRetrieve.hits, q2.lang, keptHistory, retryNotes, summary, budget, ablate?.noCompress !== true);
          const retryAnswer = await generateOnce(env, model, retryMessages, routeEffort(routed.route));
          if (retryAnswer) {
            const retryCanonical = exciseMisplacedPin(
              canonicalRefusal(scrubToolLines(retryAnswer), refusalScope(answerCites(retryAnswer))),
              answerCites(retryAnswer)
            );
            if (!retryCanonical.includes(refusalAnswer())) {
              answer = retryCanonical;
              used = retryUsed;
            } else {
              console.log("reflection: retry refused \u2014 keeping initial answer");
            }
          }
        }
      }
    }
    if (answer === null) {
      telemetry(env, ctx, tier, "ask", model, false, 0, queryHash, q2.lang, void 0, telemetryMeta());
      return err(502, "generation_failed", "The generation model is unavailable; please retry.");
    }
    const finalCites = escalateAnswer ? escalationCitation() : [...registerCitation, ...boundModel ? [modelCitation(boundModel), ...citations(used)] : citations(used)];
    if (escalateAnswer && escalatedDoc && !answer.includes(refusalAnswer())) {
      const verdict = verifyAnchors(answer, escalatedDoc.clauses);
      if (!verdict.ok) {
        console.log("escalation: unverifiable clause citations", verdict.missing.join(","), "\u2014 refusing honestly");
        answer = canonicalRefusal(refusalAnswer(), refusalScope(false));
      }
    }
    const c2ns = answer.includes(refusalAnswer()) ? { text: answer, blocks: [], dropped: [] } : await contractV2(env.DB, answer, used);
    answer = c2ns.text;
    const finalAnchors = answer.includes(refusalAnswer()) ? { total: 0, violations: [] } : checkQuoteAnchors(answer, used.map((h) => h.text));
    if (finalAnchors.violations.length > 0) {
      console.log("anchors:", finalAnchors.violations.length, "of", finalAnchors.total, "unverified \u2014 not caching");
    }
    let completionBlocks = [];
    if (!answer.includes(refusalAnswer()) && !c2ns.blocks.some((b) => b.type === "table")) {
      completionBlocks = await completeTables(env.DB, answer, used);
      if (completionBlocks.length) console.log("contract completion:", completionBlocks.length, "table block(s) attached server-side");
    }
    completionBlocks.push(...await completeFigures(env.DB, answer, [...c2ns.blocks, ...completionBlocks], used, q2.query, understanding?.docidentifier ?? null));
    if (register?.rows?.length && answer.includes(refusalAnswer())) {
      console.log("blind-answer: the register note carried rows but the answer refused \u2014 regenerating once");
      mark("Re-answering from the register results");
      const regen = await generateOnce(env, model, [
        ...messages.slice(0, -1),
        { role: "user", content: "The certificate register note above lists actual matching certificate rows. Present those rows \u2014 number, holder, model, status, and every document link \u2014 as the answer. Do not claim that nothing was provided." },
        messages[messages.length - 1]
      ], effort);
      if (regen && !regen.includes(refusalAnswer())) {
        answer = canonicalRefusal(regen, refusalScope(answerCites(regen)));
        console.log("blind-answer: regeneration grounded");
      }
    }
    const jsonQuality = answerQuality(finalCites.map((c) => c.quality));
    let entailment = null;
    let entailmentNote = "";
    if (THRESHOLDS.entailmentGate && jsonQuality && used.length && !answer.includes(refusalAnswer())) {
      const raced = await Promise.race([
        scoreFaithfulness(env.AI, roleModel(env, "grader"), answer, used.map((h) => h.text)),
        new Promise((r) => setTimeout(() => r(null), THRESHOLDS.entailmentBudgetMs))
      ]);
      if (raced) {
        const v = entailmentVerdict(raced.score, THRESHOLDS.entailmentSupportedFloor, THRESHOLDS.entailmentPartialFloor);
        entailment = { support: v.support, score: Math.round(raced.score * 100) / 100, ...raced.ungrounded_claims?.length ? { ungrounded: raced.ungrounded_claims.slice(0, 3) } : {} };
        entailmentNote = v.note;
        if (v.support !== "supported") console.log("entailment:", v.support, raced.score, raced.ungrounded_claims?.slice(0, 2));
      }
    }
    let decisionsOut;
    if (decisionPromise) {
      const dp = await decisionPromise;
      if (dp && answer && !answer.includes(refusalAnswer()) && !verdictBlock && !conditionBlock && !aggregationBlock) {
        answer = answer + dp.section;
        decisionsOut = { mode: dp.mode, gate: dp.gate, items: dp.items };
      }
      telemetryDecisions(env, ctx, tier, queryHash, decisionsOut ?? null, Date.now() - tStart);
    }
    const out = { answer, citations: finalCites, ...jsonQuality ? { source_quality: jsonQuality, confidence_note: entailmentNote || qualityNote(jsonQuality), ...entailment ? { entailment } : {}, ...jsonQuality === "ocr" ? { experimental_sources: experimentalSourceLabels(finalCites) } : {} } : {}, model, query_hash: queryHash, follow_ups: refusalShaped(answer, refusalScope(answerCites(answer))) ? [] : understanding?.follow_ups ?? [], blocks: [...c2ns.blocks, ...verdictBlock ? [verdictBlock] : [], ...conditionBlock ? [conditionBlock] : [], ...aggregationBlock ? [aggregationBlock] : [], ...registerBlock ? [registerBlock] : [], ...completionBlocks], context_applied: ctxApplied, ...liveRecords ? { records: liveRecords } : {}, ...decisionsOut ? { decisions: decisionsOut } : {}, ...ablate ? { ablate } : {}, route: { route: routed.route, features: routed.features } };
    const cacheable = !contextual && !declaredCtx && !ablate && !registerBypass && cacheableAnswer(answer, refusalScope(answerCites(answer))) && finalAnchors.violations.length === 0;
    if (cacheable) {
      const ck = exactCacheKey(env.INDEX_VERSION, gen, ns, await sha256Hex(cacheKeyMaterial(q2.query, q2.lang, salt)));
      ctx.waitUntil(env.CACHE.put(ck, JSON.stringify(out), { expirationTtl: LIMITS.cacheTtlSec }));
    }
    telemetry(env, ctx, tier, "ask", model, true, answer.length, queryHash, q2.lang, void 0, telemetryMeta());
    const contextOut = used.map((h) => ({
      doc_id: h.metadata.doc_id,
      clause_anchor: h.metadata.clause_anchor,
      text: h.text.slice(0, 1200),
      ...h.metadata.table_selection ? { sel: h.metadata.table_selection } : {}
    }));
    const tq = await chargeAnswerTokens(env, bucketId, void 0, messageChars(messages), answer.length, probeTokensUsed, keyDayLimit);
    let cragPassages = null;
    if (body?.manifest === true && used.length) {
      const grades = await gradePassages(env.AI, roleModel(env, "grader"), q2.query, used.map((h) => h.text));
      cragPassages = used.map((h, i) => ({ rank: i + 1, doc_id: h.metadata.doc_id, clause_anchor: h.metadata.clause_anchor ?? null, grade: grades[i] }));
    }
    const manifestOut = body?.manifest === true ? { manifest: {
      index_version: env.INDEX_VERSION,
      corpus_gen: gen,
      model,
      effort: answerEffort(env),
      fresh,
      citations: used.length,
      retrieval: used.map((h, i) => ({
        rank: i + 1,
        doc_id: h.metadata.doc_id,
        clause_anchor: h.metadata.clause_anchor ?? null,
        score: h.score,
        rerank_score: h.rerank_score ?? null
      })),
      stages: stageTiming,
      generate_retries: generateRetries,
      crag: { retrieval_grade: crag.grade, corrective: crag.corrective, passages: cragPassages ?? [] },
      entailment,
      total_ms: Date.now() - tStart
    } } : {};
    return json({ ...out, context: contextOut, read: readAs(), ...manifestOut, quota: { ...quota, ...tq, credits: await creditBudget(env, bucketId, keyDayLimit), credit_estimate: creditPreview } }, 200, { ...corsHeaders(req), "server-timing": serverTiming() });
  };
  if (liveResponse) {
    void pipeline(live, q).catch(() => {
      try {
        live.close();
      } catch {
      }
    });
    return liveResponse;
  }
  return await pipeline(null, q);
}

export {
  handleMemories,
  USER_DOC_LIMIT,
  listUserDocuments,
  getUserDocument,
  createImport,
  deleteUserDocument,
  scoreFaithfulness,
  checkQuoteAnchors,
  scoreJudge,
  handleAsk
};
