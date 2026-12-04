// VLM figure rerank (TODO.sota/18.3 — the hedge that sees past
// embeddings): a figure-SEEKING question's figure candidates are scored
// by a vision model on their actual images — the MKO figure chunks'
// text is thin (a breadcrumb line + a caption), so text ranking loses
// them to sibling tables no matter what the caption-augmented embed
// carries. One bounded vision call, the winner promoted to the front of
// the window with a rerank score above the incumbent top; every failure
// mode is additive (the text ranking stands). Off via the registry
// projection like any stage (ablate_stages drops it).
import { roleModel } from "../config.ts";
import { portBlobs, portModelRunner, portStore } from "../env.ts";
import { unitPayloadRows } from "../unitPayloads.ts";
import type { Stage } from "./types.ts";
import type { Hit } from "../../../shared/chunk";

export const FIGURE_Q = /\bfig(ure|s)?\b/i;

export function parsePick(text: unknown, kept: number): number {
  const t = text as any;
  const s = typeof text === "string" ? text : typeof t?.response === "string" ? t.response : t?.choices?.[0]?.message?.content ?? "";
  const pick = Number(String(s).match(/"pick"\s*:\s*(\d+)/)?.[1] ?? 0);
  return pick >= 1 && pick <= kept ? pick : 0;
}

export const vlmFigureRerank: Stage = {
  name: "vlm-figure-rerank",
  failure: "additive",
  when: (c) => FIGURE_Q.test(c.query) && c.finalHits.some((h: Hit) => (h.metadata as any).block === "figure" && (h.metadata as any).unit_id),
  run: async (c) => {
    const figures = c.finalHits.filter((h: Hit) => (h.metadata as any).block === "figure" && (h.metadata as any).unit_id).slice(0, 3);
    if (!figures.length) return;
    try {
      // each figure's pixels come from its OWN document's payload — the unit id alone is shared across publications
      const rows = await unitPayloadRows(
        portStore(c.env),
        figures.map((h: Hit) => ({ unit_id: String(h.metadata.unit_id), doc_id: h.metadata.doc_id, docidentifier: h.metadata.docidentifier })),
      );
      const uris = new Map<string, string>();
      rows.forEach((row, i) => {
        if (!row) return;
        try {
          const uri = JSON.parse(String(row.payload))?.uri;
          if (typeof uri === "string") uris.set(String(figures[i].metadata.unit_id), uri);
        } catch {
          // no readable payload — the figure reranks without its pixels
        }
      });
      // the multimodal gotcha (2026-09-09): image parts ride a SHORT
      // message — the question and the labels, nothing else
      const content: any[] = [
        {
          type: "text",
          text: `Question: ${c.query}\n\nWhich of these figures best answers the question? Reply with ONLY: {"pick": N} using the image's number, or {"pick": 0} if none is relevant.`,
        },
      ];
      const kept: { h: Hit; label: number }[] = [];
      let n = 0;
      for (const h of figures) {
        const uri = String(uris.get(String((h.metadata as any).unit_id)) ?? "");
        const m = uri.match(/^\/assets\/(.+)/);
        if (!m) continue;
        const obj = await portBlobs(c.env).get(m[1]);
        if (!obj?.body) continue;
        const buf = new Uint8Array(await new Response(obj.body).arrayBuffer());
        let binary = "";
        for (let i = 0; i < buf.length; i += 8192) binary += String.fromCharCode(...buf.subarray(i, i + 8192));
        n += 1;
        content.push({ type: "text", text: `Image ${n}:` });
        content.push({ type: "image_url", image_url: { url: `data:image/png;base64,${btoa(binary)}` } });
        kept.push({ h, label: n });
      }
      if (!kept.length) return;
      const raced: any = await Promise.race([
        portModelRunner(c.env).run({ model: roleModel(c.env, "vlmFigure"), messages: [{ role: "user", content }], maxTokens: 256, effort: "low" }),
        new Promise<null>((r) => setTimeout(() => r(null), 15000)),
      ]);
      const pick = parsePick(raced?.text ?? raced, kept.length);
      const chosen = kept.find((k) => k.label === pick);
      if (!chosen) return;
      const top = Math.max(...c.finalHits.map((h: Hit) => h.rerank_score ?? h.score ?? 0));
      chosen.h.rerank_score = top + 1;
      c.finalHits = [chosen.h, ...c.finalHits.filter((h: Hit) => h !== chosen.h)];
      console.log("vlm-figure-rerank: promoted", (chosen.h.metadata as any).unit_id, "over", c.finalHits.length - 1, "text-ranked hits");
    } catch {
      // additive — the text ranking stands
    }
  },
};
