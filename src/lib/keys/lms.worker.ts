/// <reference lib="webworker" />
import { buildTree, bytesToHex, hexToBytes, signAt, treeRoot, type LmsTree } from "../lms/lms";

/*
 * Builds LMS trees and signs off the main thread (about a million SHA-256 calls per H10 tree). The last tree stays in
 * this worker's memory so several signatures in a row do not rebuild it. The worker only ever answers the page that
 * started it; it keeps nothing after the page closes.
 */
type Req = { id: number; op: "build" | "sign"; I: string; seed: string; q?: number; message?: string };

let cached: { key: string; tree: LmsTree } | null = null;

function tree(I: string, seed: string, id: number): LmsTree {
  const key = `${I}:${seed}`;
  if (cached?.key === key) return cached.tree;
  const t = buildTree(6, 3, hexToBytes(I), hexToBytes(seed), (done, total) => {
    if (done % 64 === 0 || done === total) postMessage({ id, progress: done / total });
  });
  cached = { key, tree: t };
  return t;
}

addEventListener("message", (e: MessageEvent<Req>) => {
  const r = e.data;
  try {
    const t = tree(r.I, r.seed, r.id);
    if (r.op === "build") postMessage({ id: r.id, root: bytesToHex(treeRoot(t)) });
    else postMessage({ id: r.id, sig: bytesToHex(signAt(t, r.q!, hexToBytes(r.message!))) });
  } catch (err) {
    postMessage({ id: r.id, error: err instanceof Error ? err.message : String(err) });
  }
});
