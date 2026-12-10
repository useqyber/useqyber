"use client";

/*
 * IndexedDB store for LMS key files. Each record holds the encrypted key file (same format as the CLI: PBKDF2-SHA256 +
 * AES-256-GCM, the secret SEED and the next index inside the ciphertext) plus a few public fields. Nothing secret is
 * kept in clear. The database name is neutral (storage.ts prefix) so a rename never orphans keys.
 */
import { storageKey } from "@/config/storage";

export type KeyRecord = {
  /** Hex of the tree identifier I (16 bytes): one record per tree. */
  id: string;
  label: string;
  /** The encrypted key file, as JSON text. */
  file: string;
  createdAt: string;
};

const DB = storageKey("lms-keys");
const STORE = "trees";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB is not available"));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    // Resolve after the transaction commits, so a write is durable before the caller continues.
    t.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    t.onerror = t.onabort = () => {
      db.close();
      reject(t.error ?? new Error("IndexedDB write failed"));
    };
  });
}

export const listKeys = () => tx<KeyRecord[]>("readonly", (s) => s.getAll() as IDBRequest<KeyRecord[]>);
export const getKey = (id: string) => tx<KeyRecord | undefined>("readonly", (s) => s.get(id) as IDBRequest<KeyRecord | undefined>);
export const putKey = (r: KeyRecord) => tx("readwrite", (s) => s.put(r));
export const deleteKey = (id: string) => tx("readwrite", (s) => s.delete(id));
