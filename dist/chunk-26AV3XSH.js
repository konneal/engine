import {
  answerEffort,
  effortBudget,
  generationSampling
} from "./chunk-5Y3CDK64.js";

// workers/worker_public/src/ai.ts
var delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function embed(ai, _model, text) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const vecs = await ai.embed([text]);
      if (vecs?.[0]?.length) return vecs[0];
      lastError = new Error("adapter returned no vector");
    } catch (e) {
      lastError = e;
    }
    if (attempt < 2) await delay(250 * (attempt + 1));
  }
  throw new Error(`embed failed after retries: ${String(lastError)}`);
}
function isCapacityError(e) {
  return /3021|rate limit|3040|capacity/i.test(String(e));
}
var CAPACITY_PAUSE_MS = 15e3;
function genUsageLine(model, res) {
  const u = res?.usage;
  if (!u || typeof u !== "object") return null;
  const n = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
  const parts = [];
  const inp = n(u.prompt_tokens);
  const out = n(u.completion_tokens);
  const cached = n(u.prompt_cache_hit_tokens);
  const reasoning = n(u.completion_tokens_details?.reasoning_tokens);
  if (inp !== null) parts.push(`in=${inp}`);
  if (out !== null) parts.push(`out=${out}`);
  if (cached !== null) parts.push(`cached=${cached}`);
  if (reasoning !== null) parts.push(`reasoning=${reasoning}`);
  if (!parts.length) return null;
  return `gen usage: ${model} ${parts.join(" ")}`;
}
async function rerank(ai, model, query, texts) {
  const idx = [];
  const nonEmpty = [];
  for (let i = 0; i < texts.length; i++) {
    if (typeof texts[i] === "string" && texts[i].trim().length > 0) {
      idx.push(i);
      nonEmpty.push(texts[i]);
    }
  }
  if (!nonEmpty.length) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const scores = await ai.rerank(model, query, nonEmpty);
    if (scores && scores.some((s) => Number.isFinite(s))) {
      if (idx.length === texts.length) return scores;
      const out = new Array(texts.length).fill(NaN);
      idx.forEach((orig, k) => {
        out[orig] = scores[k];
      });
      return out;
    }
  }
  console.error("rerank failed, using vector order");
  return null;
}
async function generateOnce(env, model, messages, effort) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await Promise.race([
        env.AI.run(model, {
          messages,
          max_tokens: effortBudget(effort ?? answerEffort(env)),
          reasoning_effort: effort ?? answerEffort(env),
          ...generationSampling(model)
        }),
        new Promise((r) => setTimeout(() => r(null), 12e4))
      ]);
      if (typeof res?.response === "string" && res.response.trim()) {
        const line = genUsageLine(model, res);
        if (line) console.log(line);
        return res.response;
      }
      if (typeof res?.choices?.[0]?.message?.content === "string" && res.choices[0].message.content.trim()) {
        const line = genUsageLine(model, res);
        if (line) console.log(line);
        return res.choices[0].message.content;
      }
      if (attempt === 0) console.error("generate returned empty:", model);
    } catch (e) {
      console.error("generate failed:", model, String(e).slice(0, 120));
      if (attempt === 0 && isCapacityError(e)) await delay(CAPACITY_PAUSE_MS);
    }
  }
  return null;
}

// workers/worker_public/src/unitPayloads.ts
var COLS = "unit_id, doc_id, type, docidentifier, edition, payload";
function belongs(row, key) {
  if (!key.doc_id && !key.docidentifier) return true;
  if (key.doc_id) return row.doc_id === key.doc_id;
  return row.docidentifier === key.docidentifier;
}
async function byIds(db, table, ids) {
  const ph = ids.map((_, i) => `?${i + 1}`).join(",");
  try {
    const res = await db.prepare(`SELECT ${COLS} FROM ${table} WHERE unit_id IN (${ph})`).bind(...ids).all();
    return res.results ?? [];
  } catch {
    return null;
  }
}
async function unitPayloadRows(db, keys) {
  const out = new Array(keys.length).fill(null);
  if (!keys.length) return out;
  const ids = [...new Set(keys.map((k) => k.unit_id))];
  const scoped = keys.some((k) => k.doc_id) ? await byIds(db, "unit_payloads_doc", ids) : null;
  const byDoc = /* @__PURE__ */ new Map();
  for (const r of scoped ?? []) byDoc.set(`${r.unit_id}|${r.doc_id}`, r);
  const legacy = /* @__PURE__ */ new Map();
  for (const r of await byIds(db, "unit_payloads", ids) ?? []) if (!legacy.has(r.unit_id)) legacy.set(r.unit_id, r);
  keys.forEach((key, i) => {
    let row = key.doc_id ? byDoc.get(`${key.unit_id}|${key.doc_id}`) ?? null : null;
    const l = legacy.get(key.unit_id);
    if (!row && l && belongs(l, key)) row = l;
    out[i] = row;
  });
  return out;
}
async function unitRowsById(db, unitId) {
  const scoped = await byIds(db, "unit_payloads_doc", [unitId]);
  if (scoped?.length) return scoped;
  return await byIds(db, "unit_payloads", [unitId]) ?? [];
}
async function publicationUnitRows(db, type, docidentifierLike, limit) {
  for (const table of ["unit_payloads_doc", "unit_payloads"]) {
    try {
      const res = await db.prepare(`SELECT ${COLS} FROM ${table} WHERE type = ?1 AND docidentifier LIKE ?2 LIMIT ${limit}`).bind(type, docidentifierLike).all();
      return res.results ?? [];
    } catch {
    }
  }
  return [];
}
async function writeUnitDescription(db, unitId, description, docId) {
  if (docId) {
    try {
      await db.prepare("UPDATE unit_payloads_doc SET payload = json_set(payload, '$.description', ?1) WHERE unit_id = ?2 AND doc_id = ?3").bind(description, unitId, docId).run();
    } catch {
    }
  }
  await db.prepare("UPDATE unit_payloads SET payload = json_set(payload, '$.description', ?1) WHERE unit_id = ?2 AND (?3 IS NULL OR doc_id = ?3)").bind(description, unitId, docId ?? null).run();
}

export {
  embed,
  isCapacityError,
  CAPACITY_PAUSE_MS,
  rerank,
  generateOnce,
  unitPayloadRows,
  unitRowsById,
  publicationUnitRows,
  writeUnitDescription
};
