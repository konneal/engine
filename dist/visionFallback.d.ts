export interface VisionFallbackConfig {
    url: string;
    key: string;
    model: string;
    api: "openai" | "anthropic";
}
export declare const DEFAULT_VISION_FALLBACK_URL = "https://api.z.ai/api/paas/v4/chat/completions";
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
export declare const VISION_FALLBACK_MIN_TOKENS = 3072;
export declare const DEFAULT_VISION_FALLBACK_ANTHROPIC_URL = "https://api.z.ai/api/anthropic/v1/messages";
type FallbackEnv = {
    VISION_FALLBACK_KEY?: string;
    VISION_FALLBACK_MODEL?: string;
    VISION_FALLBACK_URL?: string;
    VISION_FALLBACK_API?: string;
};
export declare function visionFallbackConfig(env: FallbackEnv): VisionFallbackConfig | null;
/** The request body in the configured dialect — pure, so the wire shapes
 *  are unit-testable without a network. */
export declare function visionFallbackBody(cfg: VisionFallbackConfig, ask: {
    prompt: string;
    b64: string;
    mime: string;
    maxTokens: number;
}): Record<string, unknown>;
/** The message text from a response in the configured dialect — pure. */
export declare function visionFallbackText(cfg: VisionFallbackConfig, d: any): string | null;
/** One image-conditioned completion. Returns the message text, or null
 *  for any failure — the caller treats null as "no description". */
export declare function visionFallbackComplete(cfg: VisionFallbackConfig, ask: {
    prompt: string;
    b64: string;
    mime: string;
    maxTokens: number;
}, fetchFn?: typeof fetch, timeoutMs?: number): Promise<string | null>;
export {};
