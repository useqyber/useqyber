/*
 * Leighton-Micali hash-based signatures (LMS), RFC 8554, with the SHA-256 / n = m = 32 parameter sets that
 * NIST SP 800-208 approves. One file, no project imports, so the website, the Web Worker and the `useqyber` CLI all run
 * the same code. Only SHA-256 is used (from @noble/hashes).
 *
 * What this file does:
 *   - parse and encode LMS public keys and signatures (RFC 8554 section 5.3 / 5.4 / 4.5),
 *   - verify a signature (RFC 8554 algorithm 6a + 4b),
 *   - derive a tree from a secret SEED and identifier I with the pseudorandom key generation of RFC 8554 Appendix A,
 *   - sign the message at a chosen leaf index q.
 *
 * Signing state is NOT handled here: the caller must make sure each q is used once. The keystore and the CLI do that
 * (and also read the on-chain bitmap before signing).
 */
import { sha256 } from "@noble/hashes/sha2.js";

export type LmsParams = { type: number; name: string; h: number };
export type OtsParams = { type: number; name: string; w: number; p: number; ls: number };

/** RFC 8554 table 2 (SHA-256, m = 32). */
export const LMS_PARAMS: Record<number, LmsParams> = {
  5: { type: 5, name: "LMS_SHA256_M32_H5", h: 5 },
  6: { type: 6, name: "LMS_SHA256_M32_H10", h: 10 },
  7: { type: 7, name: "LMS_SHA256_M32_H15", h: 15 },
  8: { type: 8, name: "LMS_SHA256_M32_H20", h: 20 },
  9: { type: 9, name: "LMS_SHA256_M32_H25", h: 25 },
};

/** RFC 8554 table 1 (SHA-256, n = 32). */
export const OTS_PARAMS: Record<number, OtsParams> = {
  1: { type: 1, name: "LMOTS_SHA256_N32_W1", w: 1, p: 265, ls: 7 },
  2: { type: 2, name: "LMOTS_SHA256_N32_W2", w: 2, p: 133, ls: 6 },
  3: { type: 3, name: "LMOTS_SHA256_N32_W4", w: 4, p: 67, ls: 4 },
  4: { type: 4, name: "LMOTS_SHA256_N32_W8", w: 8, p: 34, ls: 0 },
};

/** The one parameter pair useQyber registers on chain: 1,024 one-time keys, about 2.5 KB per signature. */
export const QYBER_LMS_TYPE = 6;
export const QYBER_OTS_TYPE = 3;

const N = 32;
const D_PBLC = 0x8080;
const D_MESG = 0x8181;
const D_LEAF = 0x8282;
const D_INTR = 0x8383;

export type LmsPublicKey = { lmsType: number; otsType: number; I: Uint8Array; root: Uint8Array };
export type LmsSignature = {
  q: number;
  otsType: number;
  C: Uint8Array;
  y: Uint8Array[];
  lmsType: number;
  path: Uint8Array[];
};

const u32 = (v: number) => new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const u16 = (v: number) => new Uint8Array([(v >>> 8) & 255, v & 255]);
const readU32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

export function concat(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.trim().replace(/^0x/i, "").replace(/\s+/g, "");
  if (h.length % 2 !== 0 || /[^0-9a-fA-F]/.test(h)) throw new Error("not a hex string");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

/** RFC 8554 section 3.1.3: the i-th w-bit digit of S. */
export function coef(S: Uint8Array, i: number, w: number): number {
  const perByte = 8 / w;
  const byte = S[Math.floor((i * w) / 8)];
  const shift = 8 - (w * (i % perByte) + w);
  return (byte >>> shift) & ((1 << w) - 1);
}

/** RFC 8554 section 4.4: checksum of the n-byte hash Q, shifted left by ls. */
export function checksum(Q: Uint8Array, ots: OtsParams): number {
  let sum = 0;
  const max = (1 << ots.w) - 1;
  for (let i = 0; i < (N * 8) / ots.w; i++) sum += max - coef(Q, i, ots.w);
  return (sum << ots.ls) & 0xffff;
}

/** Digits a[0..p) that say how far each Winternitz chain is walked for message hash Q. */
export function digits(Q: Uint8Array, ots: OtsParams): number[] {
  const S = concat(Q, u16(checksum(Q, ots)));
  const out = new Array<number>(ots.p);
  for (let i = 0; i < ots.p; i++) out[i] = coef(S, i, ots.w);
  return out;
}

/** One step buffer: I || u32(q) || u16(i) || u8(j) || tmp (55 bytes), hashed in place. */
function chain(I: Uint8Array, q: number, i: number, start: number, end: number, value: Uint8Array): Uint8Array {
  if (start >= end) return value;
  const buf = new Uint8Array(55);
  buf.set(I, 0);
  buf.set(u32(q), 16);
  buf[20] = (i >>> 8) & 255;
  buf[21] = i & 255;
  let tmp = value;
  for (let j = start; j < end; j++) {
    buf[22] = j;
    buf.set(tmp, 23);
    tmp = sha256(buf);
  }
  return tmp;
}

export function messageHash(I: Uint8Array, q: number, C: Uint8Array, message: Uint8Array): Uint8Array {
  return sha256(concat(I, u32(q), u16(D_MESG), C, message));
}

export function encodePublicKey(pub: LmsPublicKey): Uint8Array {
  return concat(u32(pub.lmsType), u32(pub.otsType), pub.I, pub.root);
}

export function decodePublicKey(bytes: Uint8Array): LmsPublicKey {
  if (bytes.length < 8) throw new Error("public key too short");
  const lmsType = readU32(bytes, 0);
  const otsType = readU32(bytes, 4);
  if (!LMS_PARAMS[lmsType]) throw new Error(`unknown LMS type ${lmsType}`);
  if (!OTS_PARAMS[otsType]) throw new Error(`unknown LM-OTS type ${otsType}`);
  if (bytes.length !== 8 + 16 + N) throw new Error(`public key must be ${8 + 16 + N} bytes, got ${bytes.length}`);
  return { lmsType, otsType, I: bytes.slice(8, 24), root: bytes.slice(24, 56) };
}

export function signatureLength(lmsType: number, otsType: number): number {
  const lms = LMS_PARAMS[lmsType];
  const ots = OTS_PARAMS[otsType];
  if (!lms || !ots) throw new Error("unknown parameter set");
  return 4 + 4 + N + ots.p * N + 4 + lms.h * N;
}

/** Parses an LMS signature. Throws with a plain reason when the bytes cannot be one. */
export function decodeSignature(bytes: Uint8Array): LmsSignature {
  if (bytes.length < 8) throw new Error("signature too short");
  const q = readU32(bytes, 0);
  const otsType = readU32(bytes, 4);
  const ots = OTS_PARAMS[otsType];
  if (!ots) throw new Error(`unknown LM-OTS type ${otsType} in signature`);
  let o = 8;
  const C = bytes.slice(o, o + N);
  o += N;
  const y: Uint8Array[] = [];
  for (let i = 0; i < ots.p; i++, o += N) y.push(bytes.slice(o, o + N));
  if (bytes.length < o + 4) throw new Error("signature too short");
  const lmsType = readU32(bytes, o);
  o += 4;
  const lms = LMS_PARAMS[lmsType];
  if (!lms) throw new Error(`unknown LMS type ${lmsType} in signature`);
  if (bytes.length !== signatureLength(lmsType, otsType)) {
    throw new Error(`signature must be ${signatureLength(lmsType, otsType)} bytes, got ${bytes.length}`);
  }
  if (q >= 2 ** lms.h) throw new Error(`leaf index q = ${q} is outside the tree (0..${2 ** lms.h - 1})`);
  const path: Uint8Array[] = [];
  for (let i = 0; i < lms.h; i++, o += N) path.push(bytes.slice(o, o + N));
  return { q, otsType, C, y, lmsType, path };
}

export function encodeSignature(sig: LmsSignature): Uint8Array {
  return concat(u32(sig.q), u32(sig.otsType), sig.C, ...sig.y, u32(sig.lmsType), ...sig.path);
}

/** RFC 8554 algorithm 4b: the LM-OTS public key a signature would need. */
export function otsCandidate(I: Uint8Array, q: number, otsType: number, C: Uint8Array, y: Uint8Array[], message: Uint8Array) {
  const ots = OTS_PARAMS[otsType];
  const Q = messageHash(I, q, C, message);
  const a = digits(Q, ots);
  const top = (1 << ots.w) - 1;
  const z: Uint8Array[] = new Array(ots.p);
  for (let i = 0; i < ots.p; i++) z[i] = chain(I, q, i, a[i], top, y[i]);
  return sha256(concat(I, u32(q), u16(D_PBLC), ...z));
}

function leafHash(I: Uint8Array, nodeNum: number, K: Uint8Array) {
  return sha256(concat(I, u32(nodeNum), u16(D_LEAF), K));
}
function interiorHash(I: Uint8Array, nodeNum: number, left: Uint8Array, right: Uint8Array) {
  return sha256(concat(I, u32(nodeNum), u16(D_INTR), left, right));
}

/** The tree root a signature leads to (RFC 8554 algorithm 6a, steps 1–4). Compare it with the public key's root. */
export function rootFromSignature(pub: LmsPublicKey, message: Uint8Array, sigBytes: Uint8Array): Uint8Array {
  const sig = decodeSignature(sigBytes);
  if (sig.lmsType !== pub.lmsType) throw new Error("LMS type in the signature differs from the public key");
  if (sig.otsType !== pub.otsType) throw new Error("LM-OTS type in the signature differs from the public key");
  const h = LMS_PARAMS[pub.lmsType].h;
  const Kc = otsCandidate(pub.I, sig.q, sig.otsType, sig.C, sig.y, message);
  let node = 2 ** h + sig.q;
  let tmp = leafHash(pub.I, node, Kc);
  for (let i = 0; node > 1; i++) {
    const parent = Math.floor(node / 2);
    tmp = node % 2 === 1 ? interiorHash(pub.I, parent, sig.path[i], tmp) : interiorHash(pub.I, parent, tmp, sig.path[i]);
    node = parent;
  }
  return tmp;
}

export type VerifyResult = { ok: true; q: number } | { ok: false; reason: string; q?: number };

/** Full verification with a reason on failure (never throws). */
export function verifyDetailed(pub: LmsPublicKey, message: Uint8Array, sigBytes: Uint8Array): VerifyResult {
  let q: number | undefined;
  try {
    q = decodeSignature(sigBytes).q;
    const root = rootFromSignature(pub, message, sigBytes);
    return equalBytes(root, pub.root) ? { ok: true, q } : { ok: false, reason: "signature does not lead to this public key's root", q };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e), q };
  }
}

export function verify(pub: LmsPublicKey, message: Uint8Array, sigBytes: Uint8Array): boolean {
  return verifyDetailed(pub, message, sigBytes).ok;
}

/* ---------------------------------------------------------------- key generation and signing */

/** RFC 8554 Appendix A: x_q[i] = H(I || u32str(q) || u16str(i) || u8str(0xff) || SEED). */
function otsSecret(I: Uint8Array, seed: Uint8Array, q: number, i: number): Uint8Array {
  return sha256(concat(I, u32(q), u16(i), new Uint8Array([0xff]), seed));
}

/**
 * The per-signature randomiser C. Derived from SEED the same way the widely used reference code does
 * (H(I || u32(q) || u16(0xfffd) || u8(0xff) || SEED)), so a signature at a given q is reproducible from the seed.
 * Signing twice at the same q therefore gives the same bytes for the same message, which keeps an accidental re-send
 * harmless; signing two DIFFERENT messages at one q is what must never happen.
 */
export function deriveC(I: Uint8Array, seed: Uint8Array, q: number): Uint8Array {
  return sha256(concat(I, u32(q), u16(0xfffd), new Uint8Array([0xff]), seed));
}

/** LM-OTS public key of leaf q (RFC 8554 algorithm 1). */
export function otsPublicKey(I: Uint8Array, seed: Uint8Array, q: number, otsType: number): Uint8Array {
  const ots = OTS_PARAMS[otsType];
  const top = (1 << ots.w) - 1;
  const parts: Uint8Array[] = new Array(ots.p);
  for (let i = 0; i < ots.p; i++) parts[i] = chain(I, q, i, 0, top, otsSecret(I, seed, q, i));
  return sha256(concat(I, u32(q), u16(D_PBLC), ...parts));
}

export type LmsTree = {
  lmsType: number;
  otsType: number;
  I: Uint8Array;
  seed: Uint8Array;
  /** All tree nodes, node r at offset r * 32 (r = 1 is the root, leaves are 2^h .. 2^(h+1) - 1). Public values. */
  nodes: Uint8Array;
};

/**
 * Builds the whole Merkle tree (2^h leaves). For H10/W4 that is about one million SHA-256 calls: a few seconds in Node,
 * run it in a Web Worker in the browser. `onProgress` gets the number of leaves done.
 */
export function buildTree(
  lmsType: number,
  otsType: number,
  I: Uint8Array,
  seed: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): LmsTree {
  const lms = LMS_PARAMS[lmsType];
  if (!lms || !OTS_PARAMS[otsType]) throw new Error("unknown parameter set");
  if (I.length !== 16) throw new Error("I must be 16 bytes");
  if (seed.length !== N) throw new Error("SEED must be 32 bytes");
  const leaves = 2 ** lms.h;
  const nodes = new Uint8Array(2 * leaves * N);
  for (let q = 0; q < leaves; q++) {
    const node = leaves + q;
    nodes.set(leafHash(I, node, otsPublicKey(I, seed, q, otsType)), node * N);
    if (onProgress && (q % 16 === 15 || q === leaves - 1)) onProgress(q + 1, leaves);
  }
  for (let node = leaves - 1; node >= 1; node--) {
    const left = nodes.subarray(2 * node * N, 2 * node * N + N);
    const right = nodes.subarray((2 * node + 1) * N, (2 * node + 1) * N + N);
    nodes.set(interiorHash(I, node, left, right), node * N);
  }
  return { lmsType, otsType, I, seed, nodes };
}

export function treeRoot(tree: LmsTree): Uint8Array {
  return tree.nodes.slice(N, 2 * N);
}

export function treePublicKey(tree: LmsTree): LmsPublicKey {
  return { lmsType: tree.lmsType, otsType: tree.otsType, I: tree.I, root: treeRoot(tree) };
}

/** Signs `message` with leaf q. The caller guarantees q was never used before (and records it BEFORE releasing the bytes). */
export function signAt(tree: LmsTree, q: number, message: Uint8Array, C: Uint8Array = deriveC(tree.I, tree.seed, q)): Uint8Array {
  const lms = LMS_PARAMS[tree.lmsType];
  const ots = OTS_PARAMS[tree.otsType];
  if (!Number.isInteger(q) || q < 0 || q >= 2 ** lms.h) throw new Error(`leaf index ${q} is outside the tree`);
  const Q = messageHash(tree.I, q, C, message);
  const a = digits(Q, ots);
  const y: Uint8Array[] = new Array(ots.p);
  for (let i = 0; i < ots.p; i++) y[i] = chain(tree.I, q, i, 0, a[i], otsSecret(tree.I, tree.seed, q, i));
  const path: Uint8Array[] = [];
  let node = 2 ** lms.h + q;
  for (let i = 0; i < lms.h; i++) {
    const sibling = node ^ 1;
    path.push(tree.nodes.slice(sibling * N, sibling * N + N));
    node = Math.floor(node / 2);
  }
  return encodeSignature({ q, otsType: tree.otsType, C, y, lmsType: tree.lmsType, path });
}
