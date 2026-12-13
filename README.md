# useQyber

LMS signatures checked inside the EVM on Robinhood Chain. Each one-time index is recorded on chain, and this contract refuses a second use.

Leighton-Micali signatures (LMS, RFC 8554) rest only on the hash function (SHA-256), which is why NIST SP 800-208 and CNSA 2.0 list them for software and firmware signing. They are stateful: every key is a tree of one-time indices, and signing twice with the same index can let someone forge signatures. useQyber is for people and contracts that want to use LMS on chain without trusting the signer to keep count alone. A registry contract verifies each signature in the EVM and records its index, so a contract that consumes a signature can never be handed the same index twice; QyberGuardedVault, the first consumer contract, pays out ETH only with the owner's wallet and an LMS signature together.

## Read this before anything else

This repository is the working code behind https://useqyber.xyz. The project's only X account is https://x.com/useqyber, and its only source repository is https://github.com/useqyber/useqyber.

- **What runs today.** LMS verification in Solidity (`QyberRegistry`) and in TypeScript (`src/lib/lms/lms.ts`), a browser key manager (keys made in a Web Worker, encrypted with a passphrase, kept in IndexedDB), the `useqyber` CLI with the same key file format, and the vault (`QyberGuardedVault`). The whole flow passes on a local chain with chain id 4663 in a real browser.
- **Contracts are live on Robinhood Chain (chain id 4663) since 12 Dec 2026**, with their source verified on the explorer (see Contracts). Until the first signature is recorded on chain, the one-click check on the home page runs the RFC 8554 test vectors in your browser instead of a recorded signature.
- **Live data.** Every number on the site is read from Robinhood Chain (contract counters and events through the official RPC, Chainlink ETH/USD for fees). Nothing is estimated or filled in.
- **Planned, not built.** HSS (hierarchical LMS), import of keys held in a hardware module, and XMSS. They are listed on `/roadmap` as planned.
- **What nothing here claims.** Keys made in a browser or a CLI are software keys; NIST SP 800-208 recommends hardware modules for production keys. An index used off chain and never recorded is invisible to the registry. There is no promised value for $QBER.

## Layout

| Path | What it is |
|---|---|
| `src/app/` | Pages and API routes (Next.js App Router). |
| `src/components/` | Interface components: the signature check, key manager, index map, vault, wallet dialog. |
| `src/config/` | `brand.ts` (name, ticker, token address, links), `deployment.json` (contract addresses, read by the site and the CLI), `contracts.ts`. |
| `src/lib/lms/` | `lms.ts` (RFC 8554 sign and verify), `keyfile.ts` (encrypted key file), `state.ts` (index rules), the RFC 8554 test vectors. |
| `src/lib/keys/` | The browser signer: Web Worker, IndexedDB store, Web Locks per tree. |
| `src/lib/` | Chain reads, the RPC relay rules, rate limits, fee building. |
| `cli/` | `useqyber.ts`, the command line tool, and its tests. |
| `contracts/` | Solidity sources (`src/`) and Foundry tests (`test/`). |
| `scripts/` | `verify-deployment`, the contract artifact builder, the RFC 8554 vector parser, cross-check helpers, chain reads. |
| `e2e/` | The end-to-end browser test on a local chain. |
| `public/` | Static images, wallet logos and icons. |

## Run the tests

Node.js 20 or newer.

```
npm install
npm run typecheck
npm test
```

Contracts use [Foundry](https://book.getfoundry.sh/):

```
cd contracts
bash setup.sh
forge test
forge test --match-contract Fork --fork-url https://rpc.mainnet.chain.robinhood.com -vv
```

The Foundry tests sign with the TypeScript code through `ffi` (`scripts/lms-ffi.ts`), so run `npm install` first.

What the crypto tests cover:

- RFC 8554 Appendix F is a two-level HSS example; each level is a plain LMS signature, so all four are used as known answers (test case 1 levels 0 and 1, test case 2 level 0 with LMS_SHA256_M32_H10 + LMOTS_SHA256_N32_W4, the set this project uses, and test case 2 level 1). They verify in TypeScript, in the CLI (`selftest`) and in the EVM. Test case 2's level-1 key and signature are reproduced byte for byte from the RFC's published seed.
- An independent implementation, pyhsslms (Python, BSD-3-Clause, used as a test tool and not shipped), verifies signatures made by `lms.ts`; its own signatures verify in TypeScript and in `QyberRegistry` (`contracts/test/fixtures/cross-pyhsslms.json`).
- One changed byte in the message, I, q, C, a chain value, a type code or the path fails, in TypeScript and in the EVM.
- A second use of an index is refused on chain: the same message as Replay, a different message as a kept ReuseAttempt event.

### What was checked for this snapshot

10 Dec 2026 (UTC), Node.js 25.8.2, forge 1.5.1: `npm run typecheck` exit 0; `npm test` 41 pass / 0 fail (42 pass / 0 fail on 11 Dec 2026 after one added verifier test, with `next build` again 29 routes; 44 pass / 0 fail on 12 Dec 2026 after two added label tests, with `forge test` again 37 passed and the contract artifacts matching the forge build; 46 pass / 0 fail later on 12 Dec 2026 after two added brand-link tests, with `next build` again); `forge test` 37 passed in 5 suites (RFC 8554 known answers 7, cross-implementation 2, registry 13, vault 12, invariants 3 with 32 runs × depth 24) and the fork test passed on Robinhood Chain at block 134,857,627 (registerTree 521,208 gas, vault release 341,946 gas on the fork); the browser test `e2e/useqyber.e2e.mjs` 15 of 15 steps on anvil with chain id 4663. On 12 Dec 2026 both contracts were deployed on Robinhood Chain (QyberRegistry block 136,025,440, 1,797,414 gas; QyberGuardedVault block 136,025,515, 1,233,717 gas; the same gas as on anvil), `npm run verify-deployment` printed PASS for all five checks against the official RPC (chain id, both runtime codes equal the build, the vault's registry, the H10/W4 parameters), both contracts are source-verified on robinhoodchain.blockscout.com and as an exact match on Sourcify, and after the change `npm run typecheck` exit 0, `npm test` 46 pass / 0 fail, `forge test` 38 passed (the 37 above plus the fork test, which returns early without a fork RPC) and `next build` OK. Not run for this snapshot: any transaction on mainnet besides the two deployments (no tree registered, no signature recorded, no vault opened yet).

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:4961. With no configuration the site reads the public Robinhood Chain RPC, the key manager and the RFC 8554 checks work, and chain-backed pages read the contracts listed in `src/config/deployment.json` (a fork with that file emptied says "not deployed yet"). `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (a WalletConnect Cloud project id, 32 hex characters) turns on phone wallets; without it the wallet dialog says "Not configured on this site yet".

## Contracts

| Contract | Address | Explorer |
|---|---|---|
| QyberRegistry | `0xec7517cabefc19c411840b15dc1549bbdf02a31a` | [Blockscout](https://robinhoodchain.blockscout.com/address/0xec7517cabefc19c411840b15dc1549bbdf02a31a?tab=contract) (verified) |
| QyberGuardedVault | `0x8aa60c82dbe6c57a641bdc342ebb37efc8093b03` | [Blockscout](https://robinhoodchain.blockscout.com/address/0x8aa60c82dbe6c57a641bdc342ebb37efc8093b03?tab=contract) (verified) |

Deployed on 12 Dec 2026: QyberRegistry in block 136,025,440 (tx `0x9a1400cc196be8dfa1dc78b6906a13f7a5a97df5e06fee72e8d7a86ce6720f2d`), QyberGuardedVault in block 136,025,515 (tx `0x1b3233b002129dc6f258347da5d29ce7b699604e42c233fb6fe65d95f738727a`, constructor argument: the registry above). The deploying account only paid gas; neither contract gives it any right.

`QyberRegistry` registers LMS trees (LMS_SHA256_M32_H10 with LMOTS_SHA256_N32_W4: 1,024 indices, 2,508-byte signatures) with a proof-of-possession signature, verifies signatures with the SHA-256 precompile, and records each accepted index with its message hash and L2 block. `verifyAndConsume` never reverts on a bad signature: it returns a status (Ok, Malformed, BadSignature, Replay, ReuseAttempt) so a ReuseAttempt event survives. Every signed message binds the chain id, the registry, the consumer contract, the tree and a payload hash. It has no owner, no admin, no fee and no upgrade, and holds no funds.

`QyberGuardedVault` holds ETH. A release needs the owner's wallet and an LMS signature over the vault, recipient, amount and nonce. A wallet key alone can only start a 30-day public exit that the LMS key can cancel; after 30 days the balance goes to the owner address only. The last free index of a tree is kept for a rotation to a fresh tree. No admin, no fee, no pause, no upgrade.

The vault owner address cannot be changed. Every path out, including the 30-day exit, needs that wallet: lose the wallet and the ETH stays in the vault. If the owner wallet is stolen, release all the funds right away with the wallet and your LMS key together: the thief can start the exit again and again, and each cancel spends one LMS index.

## Verify a deployment

```
npm run verify-deployment -- --rpc https://rpc.mainnet.chain.robinhood.com
```

The script reads the addresses from `src/config/deployment.json`, compares the runtime code on Robinhood Chain with the build in this repository (the vault's registry address is checked, not skipped), and prints PASS or FAIL for each check.

## Add the network to your wallet

| Field | Value |
|---|---|
| Network | Robinhood Chain |
| Chain ID | 4663 |
| Currency | ETH |
| RPC | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://robinhoodchain.blockscout.com |

The site offers to add it when you connect.

## Data sources and limits

- Robinhood Chain RPC: contract reads and event scans from the deploy block (windows the node accepts; any unread range is shown as a gap, never as zero). Cached 8 to 15 seconds on the server.
- The browser reads through the site's own relay (`/api/rpc`): read-only calls to the project's contracts, priced per request, with a budget per network and a site-wide ceiling. It never forwards a signed transaction.
- Chainlink ETH/USD on Robinhood Chain, for fee estimates only.
- When a source does not answer, the page shows "—" or says the read failed.

## Token

$QBER is the useQyber token on Robinhood Chain. Contract address: `0xe46f809a256f1a5e43b7b31271c9283dfe314339` (symbol QBER, 18 decimals, 1,000,000,000 supply), the only address; it is also shown on https://useqyber.xyz/token. useQyber works without it: registering a tree, verifying signatures and the vault need only gas. It has no promised value. Token features are a Concept (holders signalling the next roadmap stage), not built.

## Deploy your own

1. Import the repository into a Next.js host (preset Next.js, root `./`).
2. Optional environment variables (names and formats only):

| Variable | What it is for | Format |
|---|---|---|
| `ROBINHOOD_RPC_URL` | Server RPC endpoint | https URL |
| `NEXT_PUBLIC_ROBINHOOD_RPC_URL` | Browser fallback RPC | https URL |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | Phone wallets | 32 hex characters |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) | Shared rate-limit store | https URL + token string |
| `STORE_KEY_PREFIX` | Key prefix in that store | short text ending in `:` |

3. Contracts: deploy `QyberRegistry()` first, then `QyberGuardedVault(registry)`. Put both addresses, blocks and transaction hashes into `src/config/deployment.json`, then run `npm run verify-deployment`.
4. After the deploy, check that `/` answers 200 and `/api/health` returns JSON with `"ok": true`.

## Contributing

Fork the repository, branch from `main`, and run `npm run typecheck`, `npm test` and `npm run build`, and `bash setup.sh && forge test` in `contracts/` before opening a pull request. For a bug, open an issue with the expected and actual behavior and minimal steps. Keep private keys, seed phrases, LMS key files and environment values out of issues.

## Security

Please do not open a public issue for a suspected vulnerability. Use GitHub private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. The contracts, the LMS code, the key file format, the API routes and transaction building are in scope; wallets, RPC providers and explorers are not. There is no bug bounty.

## Notices and license

This project's original code is released under the [MIT License](LICENSE). Self-hosted fonts: Plus Jakarta Sans and IBM Plex Mono, both under the SIL Open Font License 1.1 (`src/fonts/OFL-*.txt`). Wallet logos in `public/wallets/` belong to their projects and are used only to identify each wallet. RFC 8554 test vectors are taken from the RFC. The useQyber name, logo and artwork belong to the project and are not licensed for reuse as a brand.
