import { BRAND, CHAIN, TOKEN, hasGithub } from "@/config/brand";
import { CONTRACTS, deployed } from "@/config/contracts";
import { STOLEN_WALLET_NOTE, VAULT_OWNER_WARNING } from "@/config/vault-notes";

export const dynamic = "force-static";

export function GET() {
  const lines = [
    `# ${BRAND.name}`,
    "",
    `> ${BRAND.slogan} ${BRAND.tagline} QyberRegistry verifies LMS signatures (RFC 8554, NIST SP 800-208; LMS_SHA256_M32_H10 with LMOTS_SHA256_N32_W4: 1,024 one-time indices per tree, 2,508-byte signatures) inside the EVM with the SHA-256 precompile. Every accepted index is recorded in a per-tree bitmap with the L2 block it was used in. A second use is refused; when the second message differs, the registry keeps a public ReuseAttempt event. Messages are bound to the chain id, the registry, the consumer contract, the tree id and a payload hash. QyberGuardedVault, the first consumer contract, releases ETH only with the owner's wallet AND an LMS signature; a wallet key alone can only start a 30-day public exit that the LMS key can cancel. No owner, no admin, no fee, no upgrade. LMS is stateful: the signer must never reuse an index; keys made in a browser or CLI are not a hardware module, which NIST SP 800-208 recommends for production keys. Not affiliated with Robinhood.`,
    "",
    `Network: ${CHAIN.name} (chain ${CHAIN.id}), gas ETH`,
    `QyberRegistry: ${deployed() ? CONTRACTS.registry : "not deployed yet"}`,
    `QyberGuardedVault: ${deployed() ? CONTRACTS.vault : "not deployed yet"}`,
    `Check a signature (no wallet): ${BRAND.url}/verify`,
    `Trees: ${BRAND.url}/trees and ${BRAND.url}/tree/<id> (1,024-index map, uses, refused reuse attempts)`,
    `Vaults: ${BRAND.url}/vault and ${BRAND.url}/vault/<id>`,
    `Vault owner wallet: ${VAULT_OWNER_WARNING} ${STOLEN_WALLET_NOTE}`,
    `Keys (browser key manager): ${BRAND.url}/keys`,
    `Docs, CLI: ${BRAND.url}/docs`,
    `Evidence (real transactions): ${BRAND.url}/evidence`,
    `Roadmap: ${BRAND.url}/roadmap`,
    `JSON: ${BRAND.url}/api/proof, ${BRAND.url}/api/health, ${BRAND.url}/api/registry, ${BRAND.url}/api/tree/<id>, ${BRAND.url}/api/vault/<id>, ${BRAND.url}/api/signature/latest`,
    ...(BRAND.hasX ? [`X: ${BRAND.x} (${BRAND.xHandle})`] : []),
    ...(hasGithub ? [`Source (MIT): ${BRAND.github}`] : []),
    `Token ${BRAND.symbol}: ${TOKEN.isLive ? BRAND.ca : "TBA"}. Verifying signatures does not need it.`,
  ];
  return new Response(lines.join("\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
}
