import type { ModelRunner } from "./ports/model.ts";
type AnyAi = ModelRunner;
export declare function embed(ai: ModelRunner, _model: string, text: string): Promise<number[]>;
/** The platform's per-minute inference allowance (3021) and its capacity
 *  signal (3040) reset with the minute: an immediate retry hits the same
 *  wall, so the caller waits before trying again. Measured 2026-12-03 —
 *  with every generation role on one model, two parallel question streams
 *  exhausted it and half the judging calls failed. */
export declare function isCapacityError(e: unknown): boolean;
export declare const CAPACITY_PAUSE_MS = 15000;
/** The binding returns the platform's token accounting on every
 *  non-stream completion; the engine discards it today, so per-answer
 *  economics had to be estimated instead of measured. One log line per
 *  generation makes the ask path's token cost readable from a tail or
 *  the JSON logs (each line carries the request id, so one ask's calls
 *  group by it). */
export declare function genUsageLine(model: string, res: any): string | null;
export declare function rerank(ai: AnyAi, model: string, query: string, texts: string[]): Promise<number[] | null>;
export declare function generateOnce(env: any, model: string, messages: any[], effort?: string): Promise<string | null>;
export {};
