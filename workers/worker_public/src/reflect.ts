// Self-RAG style reflection loop: after generating the answer, the model
// critiques whether every claim is grounded in the passages. If NOT, it
// identifies what's missing and the system retries retrieval.
// Ref: selfrag.github.io; Meilisearch self-RAG guide

// The prompt is data (prompts/reflect.md), bundled as text.
import reflectPrompt from "../prompts/reflect.md";
import { generationSampling } from "./config";

export interface ReflectionResult {
  grounded: boolean;
  missing_info: string;
}

export async function reflect(
  ai: any,
  model: string,
  question: string,
  answer: string,
  passages: string[],
  notes?: string,
): Promise<ReflectionResult | null> {
  if (!answer || !passages.length) return null;
  // 900 chars per passage clears the ~250-char contextual-enrichment prefix
  // so the critic sees the actual clause text alongside the authoritative notes.
  const ctx = passages
    .slice(0, 8)
    .map((p, i) => `[${i + 1}] ${p.replace(/\s+/g, " ").slice(0, 900)}`)
    .join("\n");
  const noteBlock = notes?.trim() ? `\n\nAuthoritative notes:\n${notes.trim().slice(0, 1500)}` : "";

  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 6000));
  const call = (async () => {
    const res: any = await ai.run(model, {
      messages: [
        {
          role: "system",
          content: reflectPrompt.trimEnd(),
        },
        {
          role: "user",
          content: `Question: ${question}\n\nAnswer:\n${answer.slice(0, 1500)}\n\nPassages:\n${ctx}${noteBlock}`,
        },
      ],
      max_tokens: 3072,
      reasoning_effort: "low",
      ...generationSampling(model),
    });
    const text = typeof res?.response === "string" ? res.response : res?.choices?.[0]?.message?.content;
    const m = (text ?? "").match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      const raw = JSON.parse(m[0]);
      return {
        grounded: raw.grounded === true,
        missing_info: typeof raw.missing_info === "string" ? raw.missing_info.slice(0, 200) : "",
      };
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([call, timeout]);
  } catch {
    return null;
  }
}
