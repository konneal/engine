import {
  P
} from "./chunk-3FYJM7LH.js";

// workers/worker_public/src/refusal.ts
function refusalAnswer() {
  return P().prompts.vars.refusal_sentence;
}
function refusalPatterns(publisher) {
  return {
    variant: new RegExp(`^\\s*I don[\u2019']?t have information on .{1,120}? in the indexed ${publisher}(?: \\w+){0,2} (?:publications|passages|documents|corpus)\\.?`, "i"),
    drift: [
      new RegExp(`\\b(can'?t|cannot|couldn'?t|unable)\\b[^.]{0,120}?\\b(indexed )?${publisher}(?: \\w+){0,2} (?:publications|passages|documents|corpus)\\b`, "i"),
      new RegExp(`\\bno real answer to give\\b[^.]{0,120}?\\b${publisher}\\b`, "i"),
      /\b(?:falls|well) outside\b[^.]{0,120}?\b(?:what I can answer|my scope|the scope of)\b/i,
      /\boutside (?:of )?what (?:I|this service) can answer\b/i,
      // "I can't answer that — weather forecasting is outside my scope":
      // requires the refusal verb, so a scope DISCUSSION inside a real answer
      // ("this exemption is outside the scope of R 60") never matches
      /\bI can[’']?t answer\b[^.]{0,100}?\bscope\b/i,
      new RegExp(`^\\s*I don[\u2019']?t have any indexed ${publisher} \\w+(?:s)? (?:covering|about|on)\b`, "im"),
      // trivia refusals in the model's own words (the refuse-trivia
      // flake): out-of-domain content named plainly — the refusal
      // verb is the guard, a scope DISCUSSION inside a real answer
      // ("this exemption is outside the scope of R 60") never matches
      /\bI don[’']?t have (?:any )?information on [^.]{0,80}(?:that[’']?s|—)?\s*(?:general|common) knowledge\b/i,
      /\b(?:that[’']?s|this is) (?:just )?(?:general|common) knowledge[^.]{0,80}(?:outside|beyond|not covered)\b/i
    ],
    // the misplaced-pin wall's subset: every pattern here carries a
    // first-person refusal verb ("I don't have information", "I can't
    // answer", "that's general knowledge") — a cited answer's scope
    // DISCUSSION ("outside the scope of R 60's requirements") never
    // matches, so the wall can never eat real content
    wallSafe: [
      new RegExp(`\\b(can'?t|cannot|couldn'?t|unable)\\b[^.]{0,120}?\\b(indexed )?${publisher}(?: \\w+){0,2} (?:publications|passages|documents|corpus)\\b`, "i"),
      new RegExp(`\\bno real answer to give\\b[^.]{0,120}?\\b${publisher}\\b`, "i"),
      /\bI don[’']?t have (?:any )?information on [^.]{0,80}(?:that[’']?s|—)?\s*(?:general|common) knowledge\b/i,
      /\b(?:that[’']?s|this is) (?:just )?(?:general|common) knowledge[^.]{0,80}(?:outside|beyond|not covered)\b/i,
      /\bI can[’']?t answer\b[^.]{0,100}?\bscope\b/i
    ]
  };
}
function sentenceStart(answer, i) {
  let s = 0;
  for (const sep of [". ", "! ", "? ", "\n"]) {
    const j = answer.lastIndexOf(sep, i);
    if (j >= 0) s = Math.max(s, j + sep.length);
  }
  return s;
}
function sentenceEnd(answer, i) {
  const m = /[.!?\n]/.exec(answer.slice(i));
  return m ? i + m.index + 1 : answer.length;
}
function redirectOfferSentences(answer) {
  const out = [];
  let i = 0;
  while (i < answer.length) {
    const end = sentenceEnd(answer, i);
    const s = answer.slice(i, end);
    if (/\bI\b[^.!?]{0,160}?\bquestions? about\b/i.test(s) || /\bI\b[^.!?]{0,160}?\binstead\b/i.test(s) && !/[§\[\d]/.test(s)) out.push([i, end]);
    i = end;
    while (i < answer.length && /\s/.test(answer[i] ?? "")) i++;
  }
  return out;
}
function canonicalRefusal(answer, scope) {
  const CANON = refusalAnswer();
  if (answer.includes(CANON)) return answer;
  if (scope?.offerLed && !scope.conversational) {
    const start = answer.search(/\S/);
    if (start !== -1) {
      const body = answer.slice(start).replace(/^[#*_>\s]+/, "");
      const lead = answer.length - body.length;
      const term = body.search(/[.!?\n]/);
      let openerEnd = term === -1 ? answer.length : lead + term + 1;
      while (/[*_]/.test(answer[openerEnd] ?? "")) openerEnd += 1;
      return answer.slice(0, start) + CANON + answer.slice(openerEnd);
    }
  }
  const { variant: REFUSAL_VARIANT, drift: REFUSAL_DRIFT } = refusalPatterns(P().publisher.name);
  const variant = answer.match(REFUSAL_VARIANT);
  if (variant) return answer.replace(variant[0], CANON);
  for (const drift of REFUSAL_DRIFT) {
    const m = drift.exec(answer);
    if (!m) continue;
    return answer.slice(0, sentenceStart(answer, m.index)) + CANON + answer.slice(sentenceEnd(answer, m.index));
  }
  if (scope && !scope.cited && !scope.conversational) {
    const offer = redirectOfferSentences(answer)[0];
    if (offer) return answer.slice(0, offer[0]) + CANON + answer.slice(offer[1]);
  }
  return answer;
}
function residualAfterPin(answer) {
  const CANON = refusalAnswer();
  const i = answer.indexOf(CANON);
  const rest = ((i === -1 ? "" : answer.slice(0, i)) + " " + answer.slice(i + CANON.length)).trim();
  const offers = redirectOfferSentences(rest);
  let residual = rest;
  for (const [s, e] of [...offers].reverse()) residual = residual.slice(0, s) + residual.slice(e);
  const offer = offers.length ? rest.slice(offers[0][0], offers[0][1]).trim() : "";
  return { canonAt: i, residual, offer };
}
function mixedRefusal(answer, minResidual = 60) {
  const CANON = refusalAnswer();
  if (!answer.includes(CANON)) return false;
  const { residual } = residualAfterPin(answer);
  return residual.replace(/[^\p{L}\p{N}]+/gu, " ").trim().length >= minResidual;
}
var MIXED_REFUSAL_NOTICE = "Correction notice: your draft both refused and answered \u2014 it contains the refusal sentence and substantive content together. Choose ONE: if the retrieved passages answer the question, answer it from them and cite the clause for every claim, WITHOUT any refusal sentence; if they do not, reply with ONLY the refusal sentence and nothing else.";
function pureRefusal(answer) {
  const CANON = refusalAnswer();
  if (!answer.includes(CANON)) return answer;
  const { offer } = residualAfterPin(answer);
  return offer ? `${CANON} ${offer}` : CANON;
}
function exciseMisplacedPin(answer, cites) {
  if (!cites) return answer;
  const CANON = refusalAnswer();
  let out = answer;
  if (out.includes(CANON)) {
    const i = out.indexOf(CANON);
    out = out.slice(0, sentenceStart(out, i)) + out.slice(sentenceEnd(out, i));
  }
  const { wallSafe } = refusalPatterns(P().publisher.name);
  for (const drift of wallSafe) {
    const m = drift.exec(out);
    if (!m) continue;
    out = out.slice(0, sentenceStart(out, m.index)) + out.slice(sentenceEnd(out, m.index));
  }
  return out.replace(/^[ \t\n]+/, "").replace(/\n{3,}/g, "\n\n").trim();
}
function cacheableAnswer(answer, scope) {
  if (answer.includes(refusalAnswer())) return false;
  return canonicalRefusal(answer, scope) === answer;
}
function refusalShaped(answer, scope) {
  return !cacheableAnswer(answer, scope);
}

export {
  refusalAnswer,
  canonicalRefusal,
  mixedRefusal,
  MIXED_REFUSAL_NOTICE,
  pureRefusal,
  exciseMisplacedPin,
  cacheableAnswer,
  refusalShaped
};
