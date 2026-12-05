export interface VisionFallbackConfig {
    url: string;
    key: string;
    model: string;
}
export declare const DEFAULT_VISION_FALLBACK_URL = "https://api.z.ai/api/paas/v4/chat/completions";
type FallbackEnv = {
    VISION_FALLBACK_KEY?: string;
    VISION_FALLBACK_MODEL?: string;
    VISION_FALLBACK_URL?: string;
};
export declare function visionFallbackConfig(env: FallbackEnv): VisionFallbackConfig | null;
/** One image-conditioned completion. Returns the message text, or null
 *  for any failure — the caller treats null as "no description". */
export declare function visionFallbackComplete(cfg: VisionFallbackConfig, ask: {
    prompt: string;
    b64: string;
    mime: string;
    maxTokens: number;
}, fetchFn?: typeof fetch, timeoutMs?: number): Promise<string | null>;
export {};
