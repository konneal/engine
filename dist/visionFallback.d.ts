export interface VisionFallbackConfig {
    url: string;
    key: string;
    model: string;
    api: "openai" | "anthropic";
}
export declare const DEFAULT_VISION_FALLBACK_URL = "https://api.z.ai/api/paas/v4/chat/completions";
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
