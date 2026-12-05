// The vision fallback (engine 0.2.195): the platform's single image-capable
// model empties on some figures; the caption and judge routes then ask a
// configured OpenAI-compatible vision model outside the platform. It is
// configured, never assumed — no key or no model, no fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_VISION_FALLBACK_URL, visionFallbackComplete, visionFallbackConfig } from "../workers/worker_public/src/visionFallback.ts";

test("no fallback without BOTH a key and a model; the URL override must be https", () => {
  assert.equal(visionFallbackConfig({}), null);
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_KEY: " k " }), null);
  assert.equal(visionFallbackConfig({ VISION_FALLBACK_MODEL: "m" }), null);
  const cfg = visionFallbackConfig({ VISION_FALLBACK_KEY: " k ", VISION_FALLBACK_MODEL: " m " })!;
  assert.deepEqual(cfg, { url: DEFAULT_VISION_FALLBACK_URL, key: "k", model: "m" });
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
