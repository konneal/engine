import type { ModelRunner } from "./ports/model.ts";
// Model calls go through the ModelRunner port (ports/model.ts); the
// request-shape probing that used to live here is adapter behavior now
// (ports/cloudflare/adapters.ts).
type AnyAi = ModelRunner;



const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function embed(ai: ModelRunner, _model: string, text: string): Promise<number[]> {
  // the adapter owns the request shape; two attempts cover transient
  // capacity errors shared with the ingest lane
  let lastError: unknown = null;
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
  // never return an empty vector — the index rejects it with an opaque
  // 40006; a throw surfaces the real failure through the caller's catch
  throw new Error(`embed failed after retries: ${String(lastError)}`);
}

import { answerEffort, effortBudget, generationSampling } from "./config.ts";

/** The platform's per-minute inference allowance (3021) and its capacity
 *  signal (3040) reset with the minute: an immediate retry hits the same
 *  wall, so the caller waits before trying again. Measured 2026-12-03 —
 *  with every generation role on one model, two parallel question streams
 *  exhausted it and half the judging calls failed. */
export function isCapacityError(e: unknown): boolean {
  return /3021|rate limit|3040|capacity/i.test(String(e));
}
export const CAPACITY_PAUSE_MS = 15_000;

/** The binding returns the platform's token accounting on every
 *  non-stream completion; the engine discards it today, so per-answer
 *  economics had to be estimated instead of measured. One log line per
 *  generation makes the ask path's token cost readable from a tail or
 *  the JSON logs (each line carries the request id, so one ask's calls
 *  group by it). */
export function genUsageLine(model: string, res: any): string | null {
  const u = res?.usage;
  if (!u || typeof u !== "object") return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const parts: string[] = [];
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

export async function rerank(
  ai: AnyAi,
  model: string,
  query: string,
  texts: string[],
): Promise<number[] | null> {
  // Workers AI bge-reranker-base rejects the whole batch (400 / 5006) when any
  // context has text length < 1; score only non-empty candidates and leave
  // empty slots NaN so one empty vector never poisons the pool.
  const idx: number[] = [];
  const nonEmpty: string[] = [];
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
      const out = new Array<number>(texts.length).fill(NaN);
      idx.forEach((orig, k) => { out[orig] = scores[k]; });
      return out;
    }
  }
  console.error("rerank failed, using vector order");
  return null;
}

export async function generateOnce(env: any, model: string, messages: any[], effort?: string): Promise<string | null> {
  // one immediate retry: Workers AI intermittently 8005s a call that
  // succeeds unchanged on the second attempt — a flake must not degrade
  // the answer (a multimodal primary falling to a text-only fallback
  // silently blindfolds figure answers)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // bounded: a STALLED call (no error, no response — observed live
      // 2026-09-29, asks hanging at zero bytes for minutes) must fall
      // through to the retry/fallback, never hang the ask forever
      const res: any = await Promise.race([
        env.AI.run(model, {
          messages,
          max_tokens: effortBudget(effort ?? answerEffort(env)),
          reasoning_effort: effort ?? answerEffort(env),
          ...generationSampling(model),
        }),
        new Promise<null>((r) => setTimeout(() => r(null), 120_000)),
      ]);
      // an EMPTY string is a failed generation, not an answer: the
      // platform intermittently returns empty bodies with a 200 (observed
      // live 2026-09-20 — answers went blank platform-wide while retrieval
      // and the deterministic paths kept working). Treating "" as success
      // shipped blank answers; treating it as a failure falls through to
      // the retry and then the fallback model, so the service rides out
      // the mode instead of serving nothing.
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
