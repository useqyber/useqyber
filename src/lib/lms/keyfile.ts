/*
 * Encrypted LMS key file, the same format in the browser (IndexedDB + backup download) and in the `useqyber` CLI.
 * Web Crypto only (globalThis.crypto.subtle exists in browsers and in Node 20+): PBKDF2-SHA256 (600,000 iterations) turns
 * the passphrase into an AES-256-GCM key. The ciphertext holds the secret SEED and the signing state (next index).
 * The public parts (I, root, next index copy) sit in clear so a page can show which tree a file belongs to without the
 * passphrase. The clear copy of nextQ is display only: decryption uses the larger of the two, so editing the clear
 * number down cannot move the state backwards.
 */
import { bytesToHex, hexToBytes } from "./lms.ts";

export const KEYFILE_FORMAT = "useqyber-lms-key-v1";
export const PBKDF2_ITERATIONS = 600_000;

export type KeyFile = {
  format: typeof KEYFILE_FORMAT;
  lmsType: number;
  otsType: number;
  I: string;
  root: string;
  /** Display copy of the next free index (the encrypted copy is authoritative). */
  nextQ: number;
  /** Optional links to the on-chain registration. */
  chainId?: number;
  registry?: string;
  treeId?: number;
  label?: string;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  cipher: { name: "AES-GCM"; iv: string };
  ciphertext: string;
  updatedAt: string;
};

export type KeySecret = { seed: Uint8Array; nextQ: number };

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("Web Crypto is not available here");
  return s;
};

const buf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

export async function deriveKey(passphrase: string, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  if (passphrase.length < 10) throw new Error("use a passphrase of at least 10 characters");
  const base = await subtle().importKey("raw", buf(new TextEncoder().encode(passphrase)), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: buf(salt), iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Additional authenticated data: binds the ciphertext to this tree's public key. */
const aad = (f: Pick<KeyFile, "format" | "lmsType" | "otsType" | "I" | "root">) =>
  new TextEncoder().encode(`${f.format}|${f.lmsType}|${f.otsType}|${f.I}|${f.root}`);

export async function sealKeyFile(
  pub: { lmsType: number; otsType: number; I: Uint8Array; root: Uint8Array },
  secret: KeySecret,
  key: CryptoKey,
  salt: Uint8Array,
  extra: Partial<Pick<KeyFile, "chainId" | "registry" | "treeId" | "label">> = {},
  iterations = PBKDF2_ITERATIONS,
): Promise<KeyFile> {
  const head = { format: KEYFILE_FORMAT, lmsType: pub.lmsType, otsType: pub.otsType, I: bytesToHex(pub.I), root: bytesToHex(pub.root) } as const;
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ seed: bytesToHex(secret.seed), nextQ: secret.nextQ }));
  const ct = new Uint8Array(
    await subtle().encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: buf(aad(head)) }, key, buf(plain)),
  );
  return {
    ...head,
    nextQ: secret.nextQ,
    ...extra,
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: bytesToHex(salt) },
    cipher: { name: "AES-GCM", iv: bytesToHex(iv) },
    ciphertext: bytesToHex(ct),
    updatedAt: new Date().toISOString(),
  };
}

export function parseKeyFile(text: string): KeyFile {
  const f = JSON.parse(text) as KeyFile;
  if (f.format !== KEYFILE_FORMAT) throw new Error("not a useQyber LMS key file");
  for (const k of ["I", "root", "ciphertext"] as const) if (typeof f[k] !== "string") throw new Error(`key file has no ${k}`);
  if (hexToBytes(f.I).length !== 16 || hexToBytes(f.root).length !== 32) throw new Error("key file public part is damaged");
  return f;
}

/** Decrypts; throws "wrong passphrase or damaged file" on any authentication failure. */
export async function openKeyFile(f: KeyFile, key: CryptoKey): Promise<KeySecret> {
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt(
      { name: "AES-GCM", iv: buf(hexToBytes(f.cipher.iv)), additionalData: buf(aad(f)) },
      key,
      buf(hexToBytes(f.ciphertext)),
    );
  } catch {
    throw new Error("wrong passphrase or damaged file");
  }
  const j = JSON.parse(new TextDecoder().decode(plain)) as { seed: string; nextQ: number };
  return { seed: hexToBytes(j.seed), nextQ: Math.max(j.nextQ, typeof f.nextQ === "number" ? f.nextQ : 0, 0) };
}

export const keyFileSalt = (f: KeyFile) => hexToBytes(f.kdf.salt);
