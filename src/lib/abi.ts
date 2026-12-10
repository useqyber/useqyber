import type { Abi } from "viem";
import artifacts from "@/lib/contracts/artifacts.json";

/* Every contract ABI the site calls, straight from the build artifacts, plus the feed read. */

export const REGISTRY_ABI = artifacts.contracts.QyberRegistry.abi as Abi;
export const VAULT_ABI = artifacts.contracts.QyberGuardedVault.abi as Abi;

export const FEED_ABI = [
  { type: "function", name: "latestRoundData", stateMutability: "view", inputs: [], outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }] },
] as const satisfies Abi;
