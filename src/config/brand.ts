// Single place to change project identity. Everything on the site reads from here.
// To publish the real token contract address, replace the value of CA below. The header pill, the footer, the token page
// and every explorer link derive from it. Anything that is not a 0x + 40 hex address is treated as "not launched yet".

/** Contract address of $QBER on Robinhood Chain (published by the owner on 13 Dec 2026; on-chain name USEQYBER, symbol QBER). */
const CA: string = "0xe46f809a256f1a5e43b7b31271c9283dfe314339";

/**
 * True once the domain points at this deployment. While false, the production *.vercel.app host is served as is (kept
 * out of search with noindex) instead of redirecting to a domain that does not serve the site.
 * 12 Dec 2026: useqyber.xyz serves this site (self-hosted on Coolify behind Cloudflare, /api/health ok), so true.
 */
export const DOMAIN_LIVE = true;

export const isAddress = (v: string): v is `0x${string}` => /^0x[0-9a-fA-F]{40}$/.test(v);

const NAME = "useQyber";
const SLUG = "useqyber";
/** Shown upper case everywhere. The only place the ticker is written. */
const TICKER = "QBER";
const DOMAIN = "useqyber.xyz";
/** X account of the project (owner, 12 Dec 2026). Empty would hide the X link, twitter:site and sameAs. */
const X_HANDLE: string = "useqyber";

export const BRAND = {
  name: NAME,
  short: NAME,
  slug: SLUG,
  ticker: TICKER,
  symbol: `$${TICKER}`,
  domain: DOMAIN,
  url: `https://${DOMAIN}`,
  tokenName: "useqyber",
  slogan: "LMS signatures checked inside the EVM on Robinhood Chain.",
  tagline: "Each one-time index is recorded on chain, and this contract refuses a second use.",
  category: "Hash-based signatures (LMS, NIST SP 800-208) verified on chain",
  chainName: "Robinhood Chain",
  description: `${NAME} verifies Leighton-Micali (LMS, RFC 8554 / NIST SP 800-208) hash-based signatures inside the EVM on Robinhood Chain and records every one-time index it accepts. A second use of a recorded index is refused, and when it carries a different message it stays on chain as a public ReuseAttempt event. QyberGuardedVault, the first consumer contract, pays out ETH only with the owner's wallet and an LMS signature together.`,
  x: X_HANDLE ? `https://x.com/${X_HANDLE}` : "",
  hasX: X_HANDLE.length > 0,
  xHandle: X_HANDLE ? `@${X_HANDLE}` : "",
  // Public source repository (MIT), created by the owner on 12 Dec 2026. Empty would hide it everywhere.
  github: "https://github.com/useqyber/useqyber",
  ca: CA,
} as const;

/** True once BRAND.github points at an actual repository, not the bare host. */
export const hasGithub = /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(BRAND.github);

/** Where the source and the CLI live, in words: a link only once the public repository exists. */
export const SOURCE = hasGithub
  ? { published: true, line: "Open-source software (MIT) with no admin key.", where: "the public source repository" }
  : {
      published: false,
      line: "Software with no admin key. The source will be linked here when the public repository is published.",
      where: "the source code (the public repository will be linked when it is published)",
    };

// Public endpoints are the default. An operator can point the site at a private RPC with ROBINHOOD_RPC_URL
// (server) / NEXT_PUBLIC_ROBINHOOD_RPC_URL (browser). Both are optional.
const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";

export const CHAIN = {
  id: 4663,
  hex: "0x1237",
  name: "Robinhood Chain",
  nativeSymbol: "ETH",
  decimals: 18,
  publicRpc: PUBLIC_RPC,
  rpc: process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || PUBLIC_RPC,
  /** Second public endpoint, used for reads only when the first one fails. */
  fallbackRpc: "https://robinhood-rpc.publicnode.com",
  /** Third read endpoint for server code (some networks intercept the official host). */
  spareRpc: "https://robinhood.drpc.org",
  explorer: "https://robinhoodchain.blockscout.com",
} as const;

/** wallet_addEthereumChain parameters, used when the wallet does not know the chain yet (error 4902). */
export function addChainParams() {
  return {
    chainId: CHAIN.hex,
    chainName: CHAIN.name,
    rpcUrls: [CHAIN.publicRpc],
    blockExplorerUrls: [CHAIN.explorer],
    nativeCurrency: { name: "Ether", symbol: CHAIN.nativeSymbol, decimals: CHAIN.decimals },
  };
}

/** RPC for server code: the private endpoint when set, else the public one. */
export function serverRpc() {
  return process.env.ROBINHOOD_RPC_URL || process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || PUBLIC_RPC;
}

export const TOKEN = {
  get isLive() {
    return isAddress(BRAND.ca);
  },
  get explorerUrl() {
    return isAddress(BRAND.ca) ? explorerToken(BRAND.ca) : null;
  },
};

export function explorerAddress(address: string) {
  return `${CHAIN.explorer}/address/${address}`;
}
export function explorerToken(address: string) {
  return `${CHAIN.explorer}/token/${address}`;
}
export function explorerTx(hash: string) {
  return `${CHAIN.explorer}/tx/${hash}`;
}
export function shortAddress(address: string, head = 6, tail = 4) {
  if (address.length <= head + tail + 2) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

/** Chart links: DEXTools only (chain slug "robinhood"). */
export function chartUrl(address: string): string | null {
  return isAddress(address) ? `https://www.dextools.io/app/en/robinhood/pair-explorer/${address.toLowerCase()}` : null;
}

/**
 * Where $QBER trades: its Pons launchpad page once BRAND.ca is a real address (null before that).
 * useQyber itself never needs the token: registering a tree and verifying signatures cost only gas.
 */
export const LAUNCHPAD = {
  name: "Pons",
  home: "https://ponsfamily.com/launchpad",
  tokenUrl: (address: string) => `https://ponsfamily.com/launchpad/${address.toLowerCase()}`,
} as const;

export function buyUrl(): string | null {
  return isAddress(BRAND.ca) ? LAUNCHPAD.tokenUrl(BRAND.ca) : null;
}
