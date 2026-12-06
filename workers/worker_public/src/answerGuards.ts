// The answer-contract's text guards, dependency-free so plain node can
// load them for unit tests (ask.ts imports .md prompts that only the
// bundler resolves — the guards were module-local there and rode e2e
// alone). Both lanes share them: the JSON lane's contract retry and the
// streamed lane's 80-char head ruling.

// The tool-narration leak (2026-10-14, the R 134-1 probe): the answer
// model sometimes NARRATES the agent loop's call in prose — 'The
// db.find tool returned, for the query "…": {…json…}' — instead of
// answering. The TOOL-line scrub cannot catch prose. The JSON lane
// regenerates through the contract retry; the streamed lane buffers
// the head and sends the retry sentinel (the blind-answer guard's
// client contract) before streaming the fresh answer. One bounded
// restart per lane.
export function toolNarration(t: string): boolean {
  return /^(?:the\s+)?[a-z][a-z_.]*\.[a-z_]+ tool returned\b/i.test(t.slice(0, 200)) ||
    /tool returned,? for the query\b/i.test(t.slice(0, 300));
}
export const TOOL_NARRATION_NOTICE =
  "Correction notice: your draft narrated an internal tool call ('the … tool returned …') instead of answering. Rewrite: answer the question directly from the retrieved passages, cite the clauses, and never mention tools, queries, wire formats, or JSON.";

// The intent preamble (2026-10-19, the ~200-word technical-file
// question): the draft is a PLAN, not an answer — "I'll look up the R
// 76-1 MPE clause and classification details in the corpus." — shipped
// while ten citations rode the same response. Narrow by construction:
// it must OPEN with a first-person intent verb AND carry no substance —
// short, no clause citation, no normative numbers (a real answer's
// opening names values or clauses).
export function intentPreamble(t: string): boolean {
  const s = (t ?? "").trim();
  if (s.length > 240) return false;
  if (!/^(?:i'll|i will|let me|let's|i'm going to|i am going to)\b/i.test(s)) return false;
  return !/\[\[u:|\[\^?\d+\]|\b\d+\.\d+\b/.test(s);
}
export const INTENT_PREAMBLE_NOTICE =
  "Correction notice: your draft announced a plan ('I'll look up …') instead of answering. Do not narrate intent — answer the question NOW from the retrieved passages: give the values, clause references and citations the question asks for.";

// The redirect-only reply (2026-12-06; three gates sampled it): an
// off-domain question the understanding routes to the knowledge lane
// retrieves topically near passages, and the model OPENS its reply with a
// menu — "I can answer questions about … instead — for example … [cite]" —
// instead of the pinned refusal sentence. The wall lets a CITED offer stand
// (a cited answer's scope talk is content), so the menu shipped with no
// pin. Narrow by construction: the FIRST sentence must be first person,
// carry an offer verb (can/could/here for …), and either offer other
// questions ("questions about") or turn this one away (a help/answer
// verb + "instead", never the contrastive "instead of"); a real answer's
// opening names its subject. Both lanes regenerate once; a reply that
// still opens with the menu is canonicalized by the caller (ask.ts
// passes offerLed to the wall).
const OFFER_VERB = /\b(?:can|could|will|would|able to|here for|available for)\b/i;
const HELP_VERB = /\b(?:help|answer|assist|offer)\b/i;
export function redirectOffer(t: string): boolean {
  const s = (t ?? "").replace(/^[#*_>\s]+/, "");
  if (!/^I\b/i.test(s)) return false;
  const end = s.search(/[.!?\n]/);
  const first = end === -1 ? s : s.slice(0, end + 1);
  if (!OFFER_VERB.test(first)) return false;
  if (/\bquestions? (?:about|on)\b/i.test(first)) return true;
  return HELP_VERB.test(first) && /\binstead\b(?! of)/i.test(first);
}
export const REDIRECT_OFFER_NOTICE =
  "Correction notice: your draft only offered to answer other questions ('I can answer questions about … instead') and did not answer this one. If the retrieved passages answer the question, answer it now from them and cite the clause for every claim. If they do not, reply with exactly the refusal sentence you were given, and offer no menu of other topics.";

/** The first guard a draft violates, as that guard's correction notice —
 *  null for a clean draft. One order for both lanes. */
export function guardViolation(t: string): string | null {
  if (toolNarration(t)) return TOOL_NARRATION_NOTICE;
  if (intentPreamble(t)) return INTENT_PREAMBLE_NOTICE;
  if (redirectOffer(t)) return REDIRECT_OFFER_NOTICE;
  return null;
}
