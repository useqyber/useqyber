/*
 * Wording for the one-click check. Before any signature is recorded on chain the check runs the RFC 8554 test vectors,
 * so the button must not promise "a real signature" until the registry has recorded one.
 *   true  = at least one Consumed signature is on chain
 *   false = none yet (or the contracts are not deployed)
 *   null  = not known yet (deployed, still asking the chain)
 */
export type Recorded = boolean | null;

export function proofButtonLabel(recorded: Recorded): string {
  if (recorded === true) return "Check a real signature";
  if (recorded === false) return "Check the RFC 8554 test signatures";
  return "Check a signature";
}

/** Second half of the home heading: replaying only exists once a signature is recorded. */
export function proofHeadingTail(recorded: Recorded): string {
  return recorded === true ? "Then try to use it twice." : "Replay opens once one is recorded on chain.";
}

/** Before the first fetch: without deployed contracts nothing can be recorded, so the answer is already known. */
export const initialRecorded = (isDeployed: boolean): Recorded => (isDeployed ? null : false);
