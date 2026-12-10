"use client";

/*
 * The browser signer. Rules (LMS is stateful):
 *   - one signature at a time per tree, across every tab of this site (Web Locks, lock name per tree);
 *   - before each signature the tree's index map is read from the chain; when the chain shows an index at or above the
 *     local next index, signing is refused (the local copy is behind);
 *   - the advanced state (next index + 1) is written to IndexedDB and that write has committed BEFORE the signature is
 *     computed and handed back;
 *   - an import never lowers the next index (max of every copy).
 */
import { bytesToHex, hexToBytes, QYBER_LMS_TYPE, QYBER_OTS_TYPE } from "@/lib/lms/lms";
import { deriveKey, keyFileSalt, openKeyFile, parseKeyFile, sealKeyFile, PBKDF2_ITERATIONS, type KeyFile } from "@/lib/lms/keyfile";
import { chooseIndex, mergeNext } from "@/lib/lms/state";
import { getKey, putKey, type KeyRecord } from "@/lib/keys/store";

let worker: Worker | null = null;
let seq = 0;

function lmsWorker() {
  worker ??= new Worker(new URL("./lms.worker.ts", import.meta.url), { type: "module" });
  return worker;
}

function ask<T>(msg: Record<string, unknown>, onProgress?: (p: number) => void): Promise<T> {
  const w = lmsWorker();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    const on = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      if (typeof e.data.progress === "number") return onProgress?.(e.data.progress);
      w.removeEventListener("message", on);
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data as T);
    };
    w.addEventListener("message", on);
    w.postMessage({ id, ...msg });
  });
}

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** Makes a new H10/W4 tree in the worker and stores it encrypted. */
export async function createKey(label: string, passphrase: string, onProgress: (p: number) => void): Promise<KeyRecord> {
  const I = random(16);
  const seed = random(32);
  const salt = random(16);
  const key = await deriveKey(passphrase, salt);
  const { root } = await ask<{ root: string }>({ op: "build", I: bytesToHex(I), seed: bytesToHex(seed) }, onProgress);
  const file = await sealKeyFile({ lmsType: QYBER_LMS_TYPE, otsType: QYBER_OTS_TYPE, I, root: hexToBytes(root) }, { seed, nextQ: 0 }, key, salt, { label });
  const rec: KeyRecord = { id: file.I, label, file: JSON.stringify(file), createdAt: new Date().toISOString() };
  await putKey(rec);
  return rec;
}

export async function unlock(rec: KeyRecord, passphrase: string): Promise<CryptoKey> {
  const f = parseKeyFile(rec.file);
  const key = await deriveKey(passphrase, keyFileSalt(f), f.kdf.iterations ?? PBKDF2_ITERATIONS);
  await openKeyFile(f, key); // throws on a wrong passphrase
  return key;
}

/** Imports a backup. When the tree is already stored, the larger next index of the two wins: an import never lowers it. */
export async function importKey(text: string, passphrase: string): Promise<{ rec: KeyRecord; nextQ: number; merged: boolean }> {
  const incoming = parseKeyFile(text);
  const key = await deriveKey(passphrase, keyFileSalt(incoming), incoming.kdf.iterations);
  const inSecret = await openKeyFile(incoming, key);
  const existing = await getKey(incoming.I);
  let nextQ = inSecret.nextQ;
  if (existing) {
    const ef = parseKeyFile(existing.file);
    const ek = await deriveKey(passphrase, keyFileSalt(ef), ef.kdf.iterations).catch(() => null);
    const es = ek ? await openKeyFile(ef, ek).catch(() => null) : null;
    nextQ = mergeNext(inSecret.nextQ, es?.nextQ, ef.nextQ);
  }
  const salt = random(16);
  const fresh = await deriveKey(passphrase, salt);
  const file = await sealKeyFile(
    { lmsType: incoming.lmsType, otsType: incoming.otsType, I: hexToBytes(incoming.I), root: hexToBytes(incoming.root) },
    { seed: inSecret.seed, nextQ },
    fresh,
    salt,
    { label: incoming.label, treeId: incoming.treeId, registry: incoming.registry, chainId: incoming.chainId },
  );
  const rec: KeyRecord = { id: file.I, label: incoming.label ?? existing?.label ?? "Imported tree", file: JSON.stringify(file), createdAt: existing?.createdAt ?? new Date().toISOString() };
  await putKey(rec);
  return { rec, nextQ, merged: Boolean(existing) };
}

/** Links a stored tree to its on-chain id (public field, re-sealed so it is covered by the file). */
export async function setTreeId(id: string, key: CryptoKey, treeId: number, registry: string, chainId: number) {
  return withTreeLock(id, async () => {
    const rec = await getKey(id);
    if (!rec) throw new Error("key not found");
    const f = parseKeyFile(rec.file);
    const s = await openKeyFile(f, key);
    const file = await sealKeyFile(pubOf(f), s, key, keyFileSalt(f), { label: f.label, treeId, registry, chainId }, f.kdf.iterations);
    await putKey({ ...rec, file: JSON.stringify(file) });
  });
}

const pubOf = (f: KeyFile) => ({ lmsType: f.lmsType, otsType: f.otsType, I: hexToBytes(f.I), root: hexToBytes(f.root) });

function withTreeLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  if (!("locks" in navigator)) throw new Error("This browser has no Web Locks, so two tabs could sign with the same index. Use a current browser or the CLI.");
  return navigator.locks.request(`qy1-tree-${id}`, { mode: "exclusive" }, fn) as Promise<T>;
}

/**
 * Signs `message` with the next free index. `readWords` reads the tree's on-chain index map (null = unreadable, which
 * refuses). The new state is stored before the signature is computed.
 */
export async function signNext(
  id: string,
  key: CryptoKey,
  message: Uint8Array,
  readWords: () => Promise<readonly bigint[] | null>,
  onProgress?: (p: number) => void,
): Promise<{ q: number; sig: string }> {
  return withTreeLock(id, async () => {
    const rec = await getKey(id);
    if (!rec) throw new Error("key not found");
    const f = parseKeyFile(rec.file);
    const secret = await openKeyFile(f, key);
    const choice = chooseIndex(secret.nextQ, await readWords());
    if (!choice.ok) throw new Error(`Not signed: ${choice.reason}`);
    const q = choice.q;
    const sealed = await sealKeyFile(pubOf(f), { seed: secret.seed, nextQ: q + 1 }, key, keyFileSalt(f), { label: f.label, treeId: f.treeId, registry: f.registry, chainId: f.chainId }, f.kdf.iterations);
    await putKey({ ...rec, file: JSON.stringify(sealed) });
    const { sig } = await ask<{ sig: string }>({ op: "sign", I: f.I, seed: bytesToHex(secret.seed), q, message: bytesToHex(message) }, onProgress);
    return { q, sig: `0x${sig}` };
  });
}

/** Moves the local next index forward (never back), e.g. after the chain showed a later index. */
export async function advance(id: string, key: CryptoKey, to: number) {
  return withTreeLock(id, async () => {
    const rec = await getKey(id);
    if (!rec) throw new Error("key not found");
    const f = parseKeyFile(rec.file);
    const s = await openKeyFile(f, key);
    const nextQ = mergeNext(s.nextQ, to);
    const file = await sealKeyFile(pubOf(f), { seed: s.seed, nextQ }, key, keyFileSalt(f), { label: f.label, treeId: f.treeId, registry: f.registry, chainId: f.chainId }, f.kdf.iterations);
    await putKey({ ...rec, file: JSON.stringify(file) });
    return nextQ;
  });
}

export const publicKeyHex = (f: KeyFile) => `0x${"00000006"}${"00000003"}${f.I}${f.root}`;
