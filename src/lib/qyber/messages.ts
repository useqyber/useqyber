/*
 * The exact bytes useQyber's contracts ask an LMS key to sign. Must match QyberRegistry.consumeMessage /
 * registerMessage and QyberGuardedVault.*Payload byte for byte (checked end to end on anvil and by the contracts' own
 * view functions, which the site and CLI can call to compare).
 * No project path aliases here: the CLI runs this file directly.
 */
import { encodeAbiParameters, keccak256, toHex, type Address, type Hex } from "viem";

export const TAGS = {
  consume: keccak256(toHex("useQyber.consume.v1")),
  register: keccak256(toHex("useQyber.register.v1")),
  release: keccak256(toHex("useQyber.vault.release.v1")),
  rotate: keccak256(toHex("useQyber.vault.rotate.v1")),
  cancelExit: keccak256(toHex("useQyber.vault.cancelExit.v1")),
} as const;

/** bytes16 identifier I, ABI-encoded as a left-aligned bytes16. */
const b16 = (I: Hex) => I.toLowerCase() as Hex;

export function registerMessage(chainId: number, registry: Address, registrant: Address, I: Hex, root: Hex): Hex {
  return encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "address" }, { type: "bytes16" }, { type: "bytes32" }],
    [TAGS.register, BigInt(chainId), registry, registrant, b16(I), root],
  );
}

export function consumeMessage(chainId: number, registry: Address, consumer: Address, treeId: bigint, payloadHash: Hex): Hex {
  return encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" }],
    [TAGS.consume, BigInt(chainId), registry, consumer, treeId, payloadHash],
  );
}

export function releasePayload(chainId: number, vault: Address, vaultId: bigint, to: Address, amount: bigint, nonce: number): Hex {
  return encodeAbiParameters(
    [
      { type: "bytes32" },
      { type: "uint256" },
      { type: "address" },
      { type: "uint256" },
      { type: "address" },
      { type: "uint256" },
      { type: "uint32" },
    ],
    [TAGS.release, BigInt(chainId), vault, vaultId, to, amount, nonce],
  );
}

export function rotatePayload(chainId: number, vault: Address, vaultId: bigint, newTreeId: bigint, nonce: number): Hex {
  return encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint32" }],
    [TAGS.rotate, BigInt(chainId), vault, vaultId, newTreeId, nonce],
  );
}

export function cancelExitPayload(chainId: number, vault: Address, vaultId: bigint, nonce: number): Hex {
  return encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint32" }],
    [TAGS.cancelExit, BigInt(chainId), vault, vaultId, nonce],
  );
}

/** Registry status codes (QyberRegistry.Status). */
export const STATUS = ["Ok", "Malformed", "BadSignature", "Replay", "ReuseAttempt"] as const;
export type StatusName = (typeof STATUS)[number];

export const STATUS_TEXT: Record<StatusName, string> = {
  Ok: "valid, and this index is still free",
  Malformed: "not an H10/W4 LMS signature (length, type code or index out of range)",
  BadSignature: "does not lead to the registered tree root for this message and consumer",
  Replay: "refused: this exact message is already recorded at this index",
  ReuseAttempt: "refused: valid signature, but this index was already used for a different message",
};
