/*
 * Robinhood Chain (4663) addresses useQyber reads that are not its own. Each was read on chain on 10 Dec 2026 through the
 * official RPC (raw answers in the project's review notes).
 */

/** Chainlink ETH / USD standard proxy, 8 decimals (description() = "ETH / USD"). Used only to show measured gas in USD. */
export const ETH_USD_FEED = "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9";

/** EIP-7825 per-transaction gas cap. Every useQyber step stays far below it (a release measured about 0.5M gas). */
export const TX_GAS_CAP = 16_777_216;

/** The one parameter set QyberRegistry accepts. */
export const LMS_SET = { lmsType: 6, otsType: 3, lms: "LMS_SHA256_M32_H10", ots: "LMOTS_SHA256_N32_W4", leaves: 1024, sigBytes: 2508 } as const;
