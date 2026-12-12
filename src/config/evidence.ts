/*
 * Test results of this snapshot, written by hand after running them (dates and counts are real; update when re-run).
 * The commands are in the README ("Run the tests"). Nothing here comes from the chain.
 */
export const CHECKED = {
  date: "10 Dec 2026 (TypeScript tests and Foundry re-run 12 Dec)",
  forge: { passed: 37, files: 5, fork: 1 },
  npm: { passed: 46 },
  e2e: { passed: 15 },
  kat: "RFC 8554 Appendix F: all four single-tree signatures verify in TypeScript, in the CLI and in the EVM; test case 2's signature is reproduced byte for byte from its published seed.",
  cross: "pyhsslms 2.0.1 (an independent Python LMS implementation, BSD-3-Clause) verified signatures made by our TypeScript signer and refused tampered copies; its own signatures verify in TypeScript and in QyberRegistry.",
};

/*
 * The two deployment transactions on Robinhood Chain, copied by hand from their receipts on 12 Dec 2026
 * (eth_getTransactionReceipt on the official RPC: status 1, gasUsed, effectiveGasPrice). Deployments emit no event, so
 * the live gas table below cannot list them; these are the real numbers, not estimates. The sender only paid gas: neither
 * contract has an owner or admin.
 */
export const DEPLOY_RECEIPTS: Record<string, { gasUsed: number; feeWei: string; from: string }> = {
  QyberRegistry: { gasUsed: 1_797_414, feeWei: "36030961044000", from: "0x792dc09a3619f3a985fa4d5f3f15445c5c264003" },
  QyberGuardedVault: { gasUsed: 1_233_717, feeWei: "24728623548000", from: "0x792dc09a3619f3a985fa4d5f3f15445c5c264003" },
};
