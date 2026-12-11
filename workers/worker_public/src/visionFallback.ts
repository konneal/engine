// The vision fallback — the model ladder's third rung, for the one-time
// caption and judge lanes only. The platform's single image-capable model
// returns an empty generation for some figures (8 of 24 in the 2026-10-27
// A/B; 3 of 4 dry-runs on 2026-12-05); when it does, the same question is
// asked of a vision model outside the platform (the estate's z.ai account,
// directly or through an AI Gateway). Configured, never assumed: no key or
// no model, no fallback — the route reports the empty generation exactly
// as it does today. Serving never calls this: the answer path reads the
// description a figure carries, and this is how a figure gets one.
//
// TWO DIALECTS (engine 0.2.207): the estate's z.ai subscription is funded
// on the provider's ANTHROPIC-COMPATIBLE door (/api/anthropic — the
// coding-plan path the harness itself rides), NOT on the pay-as-you-go
// paas/v4 chat/completions door, where the same key answers 1113
// insufficient balance. VISION_FALLBACK_API = "anthropic" speaks
// {model, max_tokens, messages} with an `image` source part and reads
// `content[].text`; the default stays the OpenAI-compatible shape.
export interface VisionFallbackConfig {
  url: string;
  key: string;
  model: string;
  api: "openai" | "anthropic";
}

export const DEFAULT_VISION_FALLBACK_URL = "https://api.z.ai/api/paas/v4/chat/completions";
/** The fallback's output budget is never the starved budget that got us
 *  here (engine 0.2.208). The caption route hands the fallback its own
 *  `max_tokens` — but the route is consulting the fallback precisely
 *  BECAUSE a small budget starved a reasoning model, and the outside
 *  models reason too: measured 2026-12-11 on z.ai's anthropic door,
 *  glm-5.3-flash opens with a `thinking` block and at 256/512 tokens
 *  spends the whole budget there (stop=max_tokens, no text); at 1024 it
 *  completes (621 out). The GLM-5 call-site law — budgets 3072+ or the
 *  reasoning starves the content — applied at the fallback: the budget
 *  is raised to this floor, never lowered. */
export const VISION_FALLBACK_MIN_TOKENS = 3072;
export const DEFAULT_VISION_FALLBACK_ANTHROPIC_URL = "https://api.z.ai/api/anthropic/v1/messages";

type FallbackEnv = {
  VISION_FALLBACK_KEY?: string;
  VISION_FALLBACK_MODEL?: string;
  VISION_FALLBACK_URL?: string;
  VISION_FALLBACK_API?: string;
};

export function visionFallbackConfig(env: FallbackEnv): VisionFallbackConfig | null {
  const key = typeof env.VISION_FALLBACK_KEY === "string" ? env.VISION_FALLBACK_KEY.trim() : "";
  const model = typeof env.VISION_FALLBACK_MODEL === "string" ? env.VISION_FALLBACK_MODEL.trim() : "";
  if (!key || !model) return null;
  const api: "openai" | "anthropic" = env.VISION_FALLBACK_API?.trim().toLowerCase() === "anthropic" ? "anthropic" : "openai";
  const override = typeof env.VISION_FALLBACK_URL === "string" ? env.VISION_FALLBACK_URL.trim() : "";
  const url = /^https:\/\/\S+$/.test(override)
    ? override
    : api === "anthropic"
      ? DEFAULT_VISION_FALLBACK_ANTHROPIC_URL
      : DEFAULT_VISION_FALLBACK_URL;
  return { url, key, model, api };
}

/** The request body in the configured dialect — pure, so the wire shapes
 *  are unit-testable without a network. */
export function visionFallbackBody(
  cfg: VisionFallbackConfig,
  ask: { prompt: string; b64: string; mime: string; maxTokens: number },
): Record<string, unknown> {
  const maxTokens = Math.max(ask.maxTokens, VISION_FALLBACK_MIN_TOKENS);
  if (cfg.api === "anthropic") {
    return {
      model: cfg.model,
      max_tokens: maxTokens,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: ask.prompt },
            { type: "image", source: { type: "base64", media_type: ask.mime, data: ask.b64 } },
          ],
        },
      ],
    };
  }
  return {
    model: cfg.model,
    max_tokens: maxTokens,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: ask.prompt },
          { type: "image_url", image_url: { url: `data:${ask.mime};base64,${ask.b64}` } },
        ],
      },
    ],
  };
}

/** The message text from a response in the configured dialect — pure. */
export function visionFallbackText(cfg: VisionFallbackConfig, d: any): string | null {
  if (cfg.api === "anthropic") {
    const blocks = Array.isArray(d?.content) ? d.content : [];
    const text = blocks
      .filter((b: any) => b?.type === "text" && typeof b.text === "string")
      .map((b: any) => b.text)
      .join("")
      .trim();
    return text || null;
  }
  const content = d?.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content : "";
  return text.trim() || null;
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
      headers: {
        authorization: `Bearer ${cfg.key}`,
        "content-type": "application/json",
        // z.ai's anthropic door accepts the version header the harness
        // sends; harmless on the OpenAI-shaped door
        ...(cfg.api === "anthropic" ? { "anthropic-version": "2023-06-01" } : {}),
      },
      body: JSON.stringify(visionFallbackBody(cfg, ask)),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.log("vision fallback: HTTP", res.status);
      return null;
    }
    return visionFallbackText(cfg, (await res.json()) as any);
  } catch (e) {
    console.log("vision fallback failed:", String(e).slice(0, 120));
    return null;
  }
}
