// Plain warnings about the vault's owner wallet. One source for /vault, /docs, the home page, llms.txt and the README.

/** The owner address is fixed in QyberGuardedVault: there is no transfer, and every path out checks msg.sender. */
export const VAULT_OWNER_WARNING =
  "The vault owner address cannot be changed. Every path out, including the 30-day exit, needs that wallet: lose the wallet and the ETH stays in the vault.";

/** startExit is wallet-only and cancelExit spends one LMS index each time. */
export const STOLEN_WALLET_NOTE =
  "If the owner wallet is stolen, release all the funds right away with the wallet and your LMS key together: the thief can start the exit again and again, and each cancel spends one LMS index.";
