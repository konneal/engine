import {
  answerEffort,
  effortBudget,
  generationSampling
} from "./chunk-22WB6IVC.js";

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
      if (typeof res?.response === "string" && res.response.trim()) return res.response;
      if (typeof res?.choices?.[0]?.message?.content === "string" && res.choices[0].message.content.trim()) return res.choices[0].message.content;
      if (attempt === 0) console.error("generate returned empty:", model);
    } catch (e) {
      console.error("generate failed:", model, String(e).slice(0, 120));
      if (attempt === 0 && isCapacityError(e)) await delay(CAPACITY_PAUSE_MS);
    }
  }
  return null;
}

export {
  embed,
  isCapacityError,
  CAPACITY_PAUSE_MS,
  rerank,
  generateOnce
};
