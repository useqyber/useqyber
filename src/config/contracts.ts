import { isAddress } from "@/config/brand";
import deployment from "@/config/deployment.json";

/*
 * useQyber's contracts on Robinhood Chain (chain 4663). One source of truth: src/config/deployment.json (the CLI reads the
 * same file). Deploy order: QyberRegistry(), then QyberGuardedVault(registry). No owner, no admin, no fee in either.
 * Without both addresses every write on the site is disabled and says "not deployed yet"; the browser-side key tools,
 * the RFC 8554 test vectors and offline verification work either way. `npm run verify-deployment` checks the runtime code
 * at these addresses against the build.
 */
type Deployed = { registry: string; vault: string; registryBlock: number; vaultBlock: number; registryTx: string; vaultTx: string };

const DEPLOYED: Deployed = {
  registry: deployment.registry,
  vault: deployment.vault,
  registryBlock: deployment.registryBlock,
  vaultBlock: deployment.vaultBlock,
  registryTx: deployment.registryTx,
  vaultTx: deployment.vaultTx,
};

/**
 * Local tests only: NEXT_PUBLIC_QYBER_TEST_CONTRACTS='{"registry":"0x…","vault":"0x…","registryBlock":1}' at build time
 * points a second build at contracts on an anvil chain. Never set it on Vercel.
 */
function testOverride(): Deployed | null {
  const raw = process.env.NEXT_PUBLIC_QYBER_TEST_CONTRACTS;
  if (!raw) return null;
  try {
    const v = { ...DEPLOYED, ...(JSON.parse(raw) as Partial<Deployed>) };
    return isAddress(v.registry) && isAddress(v.vault) ? v : null;
  } catch {
    return null;
  }
}

export const CONTRACTS = testOverride() ?? DEPLOYED;
export const deployed = () => isAddress(CONTRACTS.registry) && isAddress(CONTRACTS.vault);
