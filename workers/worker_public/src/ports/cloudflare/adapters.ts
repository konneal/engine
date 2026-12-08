/** The Cloudflare reference adapters — the ONLY module where provider
 *  APIs appear. Domain modules import the port interfaces; the purity
 *  lint (npm run lint:ports) fails any other file that names a
 *  provider binding type. Zero runtime change: each adapter forwards
 *  to the binding the call sites used to touch directly. */
import type { ModelRunner, GenerateRequest, GenerateResult } from "../model.ts";
import { genUsageLine } from "../../ai.ts";
import type { VectorIndex, VectorMatch, VectorQuery, VectorUpsert } from "../vector.ts";
import type { Kv } from "../kv.ts";
import type { Blobs } from "../blobs.ts";
import type { Runtime } from "../runtime.ts";

// Embedding request/response shapes vary across model generations; the
// probes below try the known shapes in order and remember the winner
// for the isolate's lifetime. Every wrong-shape attempt burns AI rate
// budget, so the verified shape goes first. Total failure THROWS — an
// empty vector would surface downstream as an opaque Vectorize 40006
// (the 2026-09-14 regression: a probe-less adapter returned [] and the
// index rejected the 0-dimension query).

type EmbedRequestShape = (texts: string[]) => unknown;

const EMBED_REQUEST_SHAPES: Record<string, EmbedRequestShape> = {
  // "text" first: the verified request shape for qwen3-embedding-0.6b
  text: (texts) => ({ text: texts }),
  "input.input": (texts) => ({ input: { input: texts } }),
  array: (texts) => ({ input: texts }),
};

let embedRequestWinner: string | null = null;

function extractVecBatch(res: unknown, n: number): number[][] | null {
  const r = res as any;
  const d = r?.data ?? r?.result?.data;
  const rows = Array.isArray(d) ? d : Array.isArray(r?.embedding) ? [r.embedding] : null;
  if (!rows) return null;
  const out: number[][] = [];
  for (const row of rows.slice(0, n)) {
    const vec = Array.isArray(row) ? row : Array.isArray(row?.embedding) ? row.embedding : null;
    if (!vec || vec.length === 0) return null;
    out.push(vec.map(Number));
  }
  return out.length === n ? out : null;
}

const by20 = <T>(xs: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += 20) out.push(xs.slice(i, i + 20));
  return out;
};

const RERANK_SHAPES = (query: string, texts: string[]) => [
  { query, contexts: texts.map((t) => ({ text: t })) },
  { query, contexts: texts },
  { query, candidates: texts.map((t, i) => ({ id: String(i), text: t })) },
  { query, passages: texts },
];

export function cfModelRunner(ai: unknown): ModelRunner {
  const A = ai as any;
  return {
    async embed(texts: string[]) {
      const order = embedRequestWinner ? [embedRequestWinner] : Object.keys(EMBED_REQUEST_SHAPES);
      for (const name of order) {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await A.run("@cf/qwen/qwen3-embedding-0.6b", EMBED_REQUEST_SHAPES[name](texts));
            const vecs = extractVecBatch(res, texts.length);
            if (vecs) {
              embedRequestWinner = name;
              return vecs;
            }
          } catch {
            // retry the same shape, then fall through to the next
          }
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        }
      }
      throw new Error(`embedding failed for all request shapes (${texts.length} text(s))`);
    },
    async rerank(model, query, texts) {
      let firstErr: unknown = null;
      for (const body of RERANK_SHAPES(query, texts)) {
        try {
          const res: any = await A.run(model, body);
          const raw = res?.data ?? res?.result?.data ?? res?.response;
          if (!Array.isArray(raw)) continue;
          const scores: number[] = new Array(texts.length).fill(NaN);
          raw.forEach((x: any, i: number) => {
            if (typeof x === "number") {
              scores[i] = x;
              return;
            }
            const id = Number(x?.id ?? x?.index ?? i);
            const s = Number(x?.score ?? x?.relevance_score);
            if (Number.isInteger(id) && id >= 0 && id < texts.length && Number.isFinite(s)) scores[id] = s;
          });
          if (scores.some((s) => Number.isFinite(s))) return scores;
        } catch (e) {
          if (firstErr === null) firstErr = e;
        }
      }
      if (firstErr !== null) console.error("rerank adapter failed:", String(firstErr).slice(0, 180));
      return null;
    },
    async run(req: GenerateRequest): Promise<GenerateResult> {
      // the decision models' native shape ({state, questions}) passes
      // through verbatim — the adapter adds no sampling shaping to it
      const payload: any = req.input !== undefined ? req.input : {
        messages: req.messages,
        max_tokens: req.maxTokens,
        ...(req.effort ? { reasoning_effort: req.effort } : {}),
        ...(req.temperature != null ? { temperature: req.temperature } : {}),
        ...(req.topP != null ? { top_p: req.topP } : {}),
        ...(req.topK != null ? { top_k: req.topK } : {}),
        ...(req.stream ? { stream: true } : {}),
      };
      const res: any = await (ai as any).run(req.model, payload);
      if (req.stream && res && typeof res.getReader === "function") return { text: null, stream: res };
      if (req.stream && res?.body && typeof res.body.getReader === "function") return { text: null, stream: res.body };
      // the token accounting rides the same response (0.2.204): one line
      // per completed generation — the understanding step and every
      // other port caller log like generateOnce does
      const usageLine = genUsageLine(req.model, res);
      if (usageLine) console.log(usageLine);
      // the decision models answer with a typed answers object — the
      // lossless form is its JSON, which the caller parses
      if (res && typeof res === "object" && res.answers && typeof res.answers === "object") {
        return { text: JSON.stringify(res.answers) };
      }
      const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
      return { text: typeof text === "string" ? text : null };
    },
  };
}

export function cfVectorIndex(index: unknown): VectorIndex {
  const ix = index as any;
  return {
    async query(q: VectorQuery) {
      const r = await ix.query(q.vector, {
        topK: q.topK,
        returnMetadata: "all",
        ...(q.filter ? { filter: q.filter } : {}),
      });
      return (r.matches ?? r).map((m: any) => ({ id: m.id, score: m.score, metadata: m.metadata ?? null }));
    },
    async upsert(vectors: VectorUpsert[]) {
      // the adapter law: batches above the provider cap go in chunks
      for (const group of by20(vectors)) await ix.upsert(group);
    },
    async deleteIds(ids: string[]) {
      for (const group of by20(ids)) await ix.deleteByIds(group);
    },
    async getByIds(ids: string[]) {
      // getByIds above ~20 returns EMPTY silently — chunk, always
      const out: VectorMatch[] = [];
      for (const group of by20(ids)) {
        const got = await ix.getByIds(group);
        out.push(...(got ?? []).map((m: any) => ({ id: m.id, score: 0, metadata: m.metadata ?? null })));
      }
      return out;
    },
  };
}

export function cfKv(ns: unknown): Kv {
  const kv = ns as any;
  return {
    get: (key) => kv.get(key),
    put: (key, value, opts) => kv.put(key, value, opts?.ttlSec ? { expirationTtl: opts.ttlSec } : undefined),
  };
}

export function cfBlobs(bucket: unknown): Blobs {
  const r2 = bucket as any;
  return {
    async get(key) {
      const obj = await r2.get(key);
      if (!obj) return null;
      return { body: obj.body, contentType: obj.httpMetadata?.contentType };
    },
    async put(key, value, contentType) {
      await r2.put(key, value, contentType ? { httpMetadata: { contentType } } : undefined);
    },
    async delete(key) {
      await r2.delete(key);
    },
  };
}

// The transitional relational port (ports/store.ts): D1 IS the
// adapter — the port narrows to semantic repositories when the
// repository extraction completes.
import type { StoreQuery } from "../store.ts";
export function cfStore(db: unknown): StoreQuery {
  return db as StoreQuery;
}

export function cfRuntime(ctx: { waitUntil(p: Promise<unknown>): void } | undefined): Runtime {
  return {
    defer(fn) {
      if (ctx) ctx.waitUntil(fn());
      else void fn();
    },
  };
}
