"use client";

import { useEffect, useState } from "react";
import { deployed } from "@/config/contracts";
import { initialRecorded, type Recorded } from "@/lib/qyber/proof-label";

/* One request per page load, shared by every label that depends on whether a signature is recorded on chain. */
let asked: Promise<Recorded> | null = null;
const listeners = new Set<(v: Recorded) => void>();

function ask(): Promise<Recorded> {
  asked ??= fetch("/api/signature/latest", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b: { found?: boolean } | null) => (b && typeof b.found === "boolean" ? b.found : null))
    .catch(() => null);
  return asked;
}

/** Lets the one-click check share a fresh answer with the other labels on the page. */
export function announceRecorded(v: boolean) {
  asked = Promise.resolve(v);
  for (const l of listeners) l(v);
}

export function useRecorded(): Recorded {
  const [recorded, setRecorded] = useState<Recorded>(() => initialRecorded(deployed()));
  useEffect(() => {
    if (!deployed()) return;
    let live = true;
    const l = (v: Recorded) => live && setRecorded(v);
    listeners.add(l);
    void ask().then(l);
    return () => {
      live = false;
      listeners.delete(l);
    };
  }, []);
  return recorded;
}
