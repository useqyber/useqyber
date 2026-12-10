"use client";

import { decodeFunctionResult, encodeFunctionData, keccak256, type Hex } from "viem";
import { CHAIN } from "@/config/brand";
import { CONTRACTS } from "@/config/contracts";
import { REGISTRY_ABI } from "@/lib/abi";
import { ChainError, rpcCall } from "@/lib/client";
import { STATUS, type StatusName } from "@/lib/qyber/messages";

/* Browser-side reads of QyberRegistry through the site relay (eth_call only; nothing here signs or sends). */

const call = async (fn: string, args: readonly unknown[], from?: string) => {
  const data = encodeFunctionData({ abi: REGISTRY_ABI, functionName: fn, args } as never);
  const raw = await rpcCall<Hex>("eth_call", [{ ...(from ? { from } : {}), to: CONTRACTS.registry, data }, "latest"]);
  return decodeFunctionResult({ abi: REGISTRY_ABI, functionName: fn, data: raw } as never) as unknown;
};

export async function chainVerifyRaw(treeId: number, message: Hex, sig: Hex) {
  const [valid, q] = (await call("verifyRaw", [BigInt(treeId), message, sig])) as readonly [boolean, number];
  return { valid, q: Number(q) };
}

export async function chainVerifyPublicKey(publicKey: Hex, message: Hex, sig: Hex) {
  const [valid, q] = (await call("verifyPublicKey", [publicKey, message, sig])) as readonly [boolean, number];
  return { valid, q: Number(q) };
}

/** What check() answers: status, index, and the L2 block the index was first used in (0 when free). */
export async function chainCheck(treeId: number, consumer: string, payloadHash: Hex, sig: Hex) {
  const [st, q, usedAt, mh] = (await call("check", [BigInt(treeId), consumer, payloadHash, sig])) as readonly [number, number, bigint, Hex];
  return { status: STATUS[Number(st)] as StatusName, q: Number(q), usedAtL2Block: Number(usedAt), messageHash: mh };
}

/** eth_call of verifyAndConsume as `consumer` would send it: shows the refusal without a transaction. */
export async function dryConsume(treeId: number, consumer: string, payloadHash: Hex, sig: Hex) {
  const [st, q] = (await call("verifyAndConsume", [BigInt(treeId), payloadHash, sig], consumer)) as readonly [number, number];
  return { status: STATUS[Number(st)] as StatusName, q: Number(q) };
}

export async function chainBitmap(treeId: number): Promise<bigint[] | null> {
  try {
    return [...((await call("bitmap", [BigInt(treeId)])) as readonly bigint[])];
  } catch {
    return null;
  }
}

export async function treeIdOfKey(I: Hex, root: Hex): Promise<number | null> {
  try {
    const id = (await call("treeOfKey", [keccak256(`0x${I.slice(2)}${root.slice(2)}` as Hex)])) as bigint;
    return Number(id);
  } catch {
    return null;
  }
}

export async function chainTree(treeId: number) {
  try {
    const t = (await call("tree", [BigInt(treeId)])) as { owner: string; used: number; I: Hex; root: Hex; reuseAttempts: number };
    return { owner: t.owner, used: Number(t.used), I: t.I, root: t.root, reuseAttempts: Number(t.reuseAttempts) };
  } catch (e) {
    if (e instanceof ChainError && e.final) return null;
    throw e;
  }
}

export const chainId = CHAIN.id;
