"use client";

import { proofButtonLabel, proofHeadingTail } from "@/lib/qyber/proof-label";
import { useRecorded } from "@/components/qyber/useRecorded";

/** Text that follows the chain: "real signature" only once one is recorded. */
export function ProofLabel({ part }: { part: "button" | "heading-tail" }) {
  const recorded = useRecorded();
  return <>{part === "button" ? proofButtonLabel(recorded) : proofHeadingTail(recorded)}</>;
}
