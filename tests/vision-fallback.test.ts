// The vision fallback (engine 0.2.195): the platform's single image-capable
// model empties on some figures; the caption and judge routes then ask a
// configured OpenAI-compatible vision model outside the platform. It is
// configured, never assumed — no key or no model, no fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_VISION_FALLBACK_ANTHROPIC_URL, DEFAULT_VISION_FALLBACK_URL, VISION_FALLBACK_MIN_TOKENS, visionFallbackBody, visionFallbackComplete, visionFallbackConfig, visionFallbackText } from "../workers/worker_public/src/visionFallback.ts";

test("no fallback without BOTH a key and a model; the URL override must be https", () => {
  assert.equal(visionFallbackConfig({}), null);
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_KEY: " k " }), null);
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_MODEL: "m" }), null);
  const cfg = visionFallbackConfig({ VISION_FALLBACK_KEY: " k ", VISION_FALLBACK_MODEL: " m " })!;
  assert.deepEqual(cfg, { url: DEFAULT_VISION_FALLBACK_URL, key: "k", model: "m", api: "openai" });
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_KEY: "k", VISION_FALLBACK_MODEL: "m", VISION_FALLBACK_URL: "http://plain.example/v1" })!.url, DEFAULT_VISION_FALLBACK_URL);
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_KEY: "k", VISION_FALLBACK_MODEL: "m", VISION_FALLBACK_URL: "https://gateway.example/v1/chat" })!.url, "https://gateway.example/v1/chat");
});

function captureFetch(status: number, payload: unknown, throws = false) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (throws) throw new TypeError("socket hang up");
    return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

test("the request carries the model, the budget and the image as a data URL under the key", async () => {
  const f = captureFetch(200, { choices: [{ message: { content: "  A load cell under a test rig.  " } }] });
  const out = await visionFallbackComplete(
    { url: "https://fb.example/v1/chat/completions", key: "secret", model: "vision-x" },
    { prompt: "Describe this figure.", b64: "AAAA", mime: "image/png", maxTokens: 4096 },
    f.fn,
  );
  assert.equal(out, "A load cell under a test rig.");
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, "https://fb.example/v1/chat/completions");
  const headers = f.calls[0].init.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer secret");
  const body = JSON.parse(String(f.calls[0].init.body));
  assert.equal(body.model, "vision-x");
  assert.equal(body.max_tokens, 4096);
  assert.equal(body.messages[0].content[1].image_url.url, "data:image/png;base64,AAAA");
  assert.equal(body.messages[0].content[0].text, "Describe this figure.");
});

test("any failure is null — an HTTP error, a dead socket, an empty generation", async () => {
  const cfg = { url: "https://fb.example/v1/chat/completions", key: "k", model: "m" };
  const ask = { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 1024 };
  const err = captureFetch(429, { error: { message: "Insufficient balance" } });
  assert.equal(await visionFallbackComplete(cfg, ask, err.fn), null);
  const dead = captureFetch(200, {}, true);
  assert.equal(await visionFallbackComplete(cfg, ask, dead.fn), null);
  const empty = captureFetch(200, { choices: [{ message: { content: "   " } }] });
  assert.equal(await visionFallbackComplete(cfg, ask, empty.fn), null);
  const malformed = captureFetch(200, { choices: [] });
  assert.equal(await visionFallbackComplete(cfg, ask, malformed.fn), null);
});

// ── the anthropic dialect (engine 0.2.207) ──────────────────────────────
// The estate's z.ai subscription is funded on the provider's
// anthropic-compatible door (/api/anthropic — the coding-plan path the
// harness rides), not on pay-as-you-go paas/v4: the same key answers 1113
// there. VISION_FALLBACK_API = "anthropic" speaks that door's wire shape.
test("the dialect is chosen by VISION_FALLBACK_API and carries its own default URL", () => {
  const cfg = visionFallbackConfig({ VISION_FALLBACK_KEY: "k", VISION_FALLBACK_MODEL: "glm-5.3-flash", VISION_FALLBACK_API: " Anthropic " })!;
  assert.equal(cfg.api, "anthropic");
  assert.equal(cfg.url, DEFAULT_VISION_FALLBACK_ANTHROPIC_URL);
  assert.equal(DEFAULT_VISION_FALLBACK_ANTHROPIC_URL, "https://api.z.ai/api/anthropic/v1/messages");
  // an unknown dialect falls back to the OpenAI shape — never a silent third wire form
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_KEY: "k", VISION_FALLBACK_MODEL: "m", VISION_FALLBACK_API: "grpc" })!.api, "openai");
  // an explicit https URL override wins under either dialect
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_KEY: "k", VISION_FALLBACK_MODEL: "m", VISION_FALLBACK_API: "anthropic", VISION_FALLBACK_URL: "https://gw.example/v1/messages" })!.url, "https://gw.example/v1/messages");
});

test("the anthropic wire shape: an image SOURCE part, content[].text back — as z.ai served it on 2026-12-11", async () => {
  const cfg = { url: "https://api.z.ai/api/anthropic/v1/messages", key: "k", model: "glm-5.3-flash", api: "anthropic" as const };
  const body = visionFallbackBody(cfg, { prompt: "Describe this figure.", b64: "AAAA", mime: "image/png", maxTokens: 300 });
  assert.equal(body.model, "glm-5.3-flash");
  assert.equal(body.max_tokens, VISION_FALLBACK_MIN_TOKENS, "a starved budget is raised to the floor — the thinking block must not eat it");
  const parts = (body.messages as any[])[0].content;
  assert.equal(parts[0].type, "text");
  assert.equal(parts[1].type, "image");
  assert.deepEqual(parts[1].source, { type: "base64", media_type: "image/png", data: "AAAA" });
  const served = { model: "glm-5.3-flash", stop_reason: "end_turn", content: [{ type: "text", text: "The figure shows the OIML logo." }], usage: { input_tokens: 79, output_tokens: 100 } };
  assert.equal(visionFallbackText(cfg, served), "The figure shows the OIML logo.");
  assert.equal(visionFallbackText(cfg, { content: [{ type: "text", text: "  " }] }), null);
  assert.equal(visionFallbackText(cfg, { content: [] }), null);
  assert.equal(visionFallbackText(cfg, {}), null);
  const f = captureFetch(200, served);
  const out = await visionFallbackComplete(cfg, { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 300 }, f.fn);
  assert.equal(out, "The figure shows the OIML logo.");
  const headers = f.calls[0].init.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer k");
  assert.equal(headers["anthropic-version"], "2023-06-01");
  // the OpenAI door never carries the version header
  const g = captureFetch(200, { choices: [{ message: { content: "ok" } }] });
  await visionFallbackComplete({ url: "https://fb.example/v1/chat/completions", key: "k", model: "m", api: "openai" }, { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 8 }, g.fn);
  assert.equal((g.calls[0].init.headers as Record<string, string>)["anthropic-version"], undefined);
});

test("the anthropic dialect fails null like the first — the 1113 balance answer is 'no description', never a throw", async () => {
  const cfg = { url: "https://api.z.ai/api/anthropic/v1/messages", key: "k", model: "glm-5.3-flash", api: "anthropic" as const };
  const err = captureFetch(429, { error: { code: "1113", message: "Insufficient balance or no resource package. Please recharge." } });
  assert.equal(await visionFallbackComplete(cfg, { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 300 }, err.fn), null);
});

// ── the budget floor (engine 0.2.208) ───────────────────────────────────
// Measured 2026-12-11 on z.ai's anthropic door: glm-5.3-flash opens with
// a `thinking` block — at 256/512 tokens it spends the whole budget
// there (stop=max_tokens, no text); at 1024 it completes. The route hands
// the fallback the very budget that starved the platform model, so the
// floor is what makes the fallback an answer instead of a second silence.
test("the fallback's budget is floored at the GLM law's 3072 and never lowered", () => {
  const cfg = { url: "https://api.z.ai/api/anthropic/v1/messages", key: "k", model: "glm-5.3-flash", api: "anthropic" as const };
  assert.equal(VISION_FALLBACK_MIN_TOKENS, 3072);
  assert.equal(visionFallbackBody(cfg, { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 256 }).max_tokens, 3072);
  assert.equal(visionFallbackBody(cfg, { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 1024 }).max_tokens, 3072);
  assert.equal(visionFallbackBody(cfg, { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 4096 }).max_tokens, 4096);
  // the OpenAI-shaped door gets the same floor — the starvation was never dialect-specific
  assert.equal(visionFallbackBody({ ...cfg, api: "openai" }, { prompt: "p", b64: "AAAA", mime: "image/png", maxTokens: 8 }).max_tokens, 3072);
});
