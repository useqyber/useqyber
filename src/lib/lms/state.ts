/*
 * Index selection for a stateful LMS key. Pure functions, shared by the browser keystore and the CLI.
 * Rule: never sign below or at an index the chain already shows as used, and never go backwards locally.
 */
export const LEAVES = 1024;

/** Highest used index in a 1,024-bit map (four 256-bit words, bit q of word q >> 8), or -1. */
export function highestUsed(words: readonly bigint[]): number {
  for (let w = 3; w >= 0; w--) {
    const x = words[w] ?? 0n;
    if (x === 0n) continue;
    return w * 256 + (x.toString(2).length - 1);
  }
  return -1;
}

export function isUsedBit(words: readonly bigint[], q: number): boolean {
  return ((words[q >> 8] ?? 0n) >> BigInt(q & 255)) & 1n ? true : false;
}

export function countUsed(words: readonly bigint[]): number {
  let n = 0;
  for (const w of words) for (let x = w; x; x &= x - 1n) n++;
  return n;
}

export type IndexChoice = { ok: true; q: number } | { ok: false; reason: string };

/**
 * Picks the index to sign with. `localNext` is the next index the local state allows. When the chain shows any used
 * index at or above it, the local state is behind (a restored backup, or a second copy of the key signed elsewhere):
 * refuse, and say how far the chain is.
 */
export function chooseIndex(localNext: number, words: readonly bigint[] | null): IndexChoice {
  if (!Number.isInteger(localNext) || localNext < 0) return { ok: false, reason: "local state is unreadable" };
  if (words === null) return { ok: false, reason: "could not read the tree's index map from the chain; refusing to sign blind" };
  const top = highestUsed(words);
  if (top >= localNext) {
    return {
      ok: false,
      reason: `the chain shows index ${top} already used, but this key's local state says the next free index is ${localNext}. ` +
        `Your local state is behind (an old backup, or a copy used elsewhere). Move it forward to ${top + 1} before signing.`,
    };
  }
  if (localNext >= LEAVES) return { ok: false, reason: "all 1,024 indices of this tree are used" };
  return { ok: true, q: localNext };
}

/** After a restore, the next index is the largest of every source: never lower. */
export function mergeNext(...candidates: Array<number | undefined | null>): number {
  let m = 0;
  for (const c of candidates) if (typeof c === "number" && Number.isFinite(c) && c > m) m = c;
  return m;
}
