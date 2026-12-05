// The vision fallback — the model ladder's third rung, for the one-time
// caption and judge lanes only. The platform's single image-capable model
// returns an empty generation for some figures (8 of 24 in the 2026-10-27
// A/B; 3 of 4 dry-runs on 2026-12-05); when it does, the same question is
// asked of an OpenAI-compatible vision model outside the platform (the
// estate's z.ai account, directly or through an AI Gateway). Configured,
// never assumed: no key or no model, no fallback — the route reports the
// empty generation exactly as it does today. Serving never calls this: the
// answer path reads the description a figure carries, and this is how a
// figure gets one.
export interface VisionFallbackConfig {
  url: string;
  key: string;
  model: string;
}

export const DEFAULT_VISION_FALLBACK_URL = "https://api.z.ai/api/paas/v4/chat/completions";

type FallbackEnv = { VISION_FALLBACK_KEY?: string; VISION_FALLBACK_MODEL?: string; VISION_FALLBACK_URL?: string };

export function visionFallbackConfig(env: FallbackEnv): VisionFallbackConfig | null {
  const key = typeof env.VISION_FALLBACK_KEY === "string" ? env.VISION_FALLBACK_KEY.trim() : "";
  const model = typeof env.VISION_FALLBACK_MODEL === "string" ? env.VISION_FALLBACK_MODEL.trim() : "";
  if (!key || !model) return null;
  const override = typeof env.VISION_FALLBACK_URL === "string" ? env.VISION_FALLBACK_URL.trim() : "";
  const url = /^https:\/\/\S+$/.test(override) ? override : DEFAULT_VISION_FALLBACK_URL;
  return { url, key, model };
}

/** One image-conditioned completion. Returns the message text, or null
 *  for any failure — the caller treats null as "no description". */
export async function visionFallbackComplete(
  cfg: VisionFallbackConfig,
  ask: { prompt: string; b64: string; mime: string; maxTokens: number },
  fetchFn: typeof fetch = fetch,
  timeoutMs = 60_000,
): Promise<string | null> {
  try {
    const res = await fetchFn(cfg.url, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: ask.maxTokens,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: ask.prompt },
              { type: "image_url", image_url: { url: `data:${ask.mime};base64,${ask.b64}` } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.log("vision fallback: HTTP", res.status);
      return null;
    }
    const d = (await res.json()) as any;
    const content = d?.choices?.[0]?.message?.content;
    const text = typeof content === "string" ? content : "";
    return text.trim() || null;
  } catch (e) {
    console.log("vision fallback failed:", String(e).slice(0, 120));
    return null;
  }
}
