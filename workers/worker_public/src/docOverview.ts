// The document lane's blind-answer guard (2026-12-03). The register lane
// has regenerated a refusal since 0.2.80 ("blind-answer" in ask.ts): the
// refusal habit drafts first even when the prompt carries the answer.
// Measured on deepseek-v4.1-flash — "What is R 60?" refused 3/20 with
// R 60's own passages in the prompt while a bulletin outranked them.
// The same one bounded regeneration, on a trigger narrow enough to keep
// honest absence intact: the question must ask what the NAMED document
// is (understanding.doc_overview), and that document's own passages
// must be in the prompt. A specific requirement the passages lack is
// not an overview question, so its refusal stands.
import { matchesDocScope } from "./context.ts";
import type { QueryUnderstanding } from "./understandContract.ts";

type PassageMeta = { doc_number?: string; docidentifier?: string };

/** "OIML R 60-1:2021" → "r 60-1": the publisher prefix and the edition
 *  drop, the series letter and the number (with any part) stay. */
export function identKey(docidentifier: string | null | undefined): string | null {
  const m = String(docidentifier ?? "")
    .replace(/\s*\([A-Z]\)\s*$/, "")
    .replace(/:\d+$/, "")
    .match(/([A-Z])\s*-?\s*(\d+(?:-[A-Za-z0-9]+)?)\s*$/i);
  return m ? `${m[1].toLowerCase()} ${m[2].toLowerCase()}` : null;
}

const baseOf = (key: string) => key.split(" ")[1].split("-")[0];

/** A passage is the named publication's own when its identifier names
 *  the same series and number — every part of a base-named publication
 *  ("R 60" covers R 60-1, R 60-A, the 1991 edition), only the named part
 *  when a part is named. The identifier decides whenever the passage has
 *  one: index metadata keys the number inconsistently (the base "60" on
 *  family grain, a part as "60-1" on some planes) and carries no series,
 *  so the number alone cannot tell R 60 from a B 60 or R 60-2 from the
 *  named R 60-1. A passage with no identifier falls back to the engine's
 *  own scope matcher, at the named part's grain. */
export function isNamedDocumentPassage(meta: PassageMeta, docNumber: string, docidentifier: string | null | undefined): boolean {
  const named = identKey(docidentifier);
  const own = identKey(meta.docidentifier);
  if (!named || !own) return matchesDocScope(meta, named?.split(" ")[1] ?? docNumber);
  const [namedType, namedNum] = named.split(" ");
  const [ownType, ownNum] = own.split(" ");
  if (namedType !== ownType) return false;
  return namedNum.includes("-") ? ownNum === namedNum : baseOf(named) === baseOf(own);
}

/** How many of the prompt's passages are the named publication's own. */
export function inScopePassages(
  used: ReadonlyArray<{ metadata?: PassageMeta }>,
  docNumber: string,
  docidentifier: string | null | undefined,
): number {
  let n = 0;
  for (const h of used) if (h.metadata && isNamedDocumentPassage(h.metadata, docNumber, docidentifier)) n += 1;
  return n;
}

export function docOverviewRefusal(args: {
  answer: string;
  refusal: string;
  understanding: QueryUnderstanding | null | undefined;
  used: ReadonlyArray<{ metadata?: PassageMeta }>;
}): boolean {
  const { answer, refusal, understanding, used } = args;
  if (!understanding?.doc_overview) return false;
  const docNumber = understanding.doc_number;
  if (!docNumber) return false;
  return answer.includes(refusal) && inScopePassages(used, docNumber, understanding.docidentifier) > 0;
}

/** The regeneration's ground instruction: say what the publication is
 *  from its own passages, cite them, and still admit when none of them
 *  describes the publication. */
export function docOverviewInstruction(docidentifier: string): string {
  const doc = docidentifier.trim();
  return `The passages above include ${doc}'s own text, and the question asks what ${doc} is. Answer it from those passages — what the publication is, what it specifies or covers — citing a passage for each claim. Only say the information is missing if none of the ${doc} passages describes the publication.`;
}
