/** The conversational lane's gate: the understanding's verdict, the
 *  platform-question yield, and the declared-account-chip veto (engine
 *  0.2.209). One definition — the lane decision and the refusal wall's
 *  conversational exemption read the SAME question. "Where is my
 *  application?" classified conversational in 1 of 6 live draws
 *  (2026-12-15) and the early return shipped the answer with
 *  context_applied.kind "none" — the sign-in note, and the chip the
 *  user pointed at, silently dropped. A declared context is a HARD
 *  scope that outranks the routing opinion — the seal law's sibling. */
export function conversationalLane(intent: string | undefined, platformKnowledge: boolean, declaredKind?: string): boolean {
  return intent === "conversational" && !platformKnowledge && declaredKind !== "account";
}
