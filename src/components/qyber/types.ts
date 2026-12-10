/* Shapes of the read routes (/api/registry, /api/tree/<id>, /api/vault/<id>). Big numbers arrive as decimal strings. */
export type EvJson = { name: string; args: Record<string, string | number | boolean>; block: number; tx: string; source: "registry" | "vault" };
export type ScanJson = { fromBlock: number; toBlock: number; gaps: [number, number][]; missingBlocks: number; stopped: boolean };
export type OverviewJson =
  | { deployed: false }
  | {
      deployed: true;
      head: number | null;
      registry: string;
      vault: string;
      trees: number | null;
      indicesRecorded: number | null;
      reuseAttempts: number | null;
      vaults: number | null;
      weiHeld: string | null;
      recent: EvJson[];
      treeList: { id: number; owner: string; block: number; tx: string }[];
      vaultList: { id: number; owner: string; treeId: number; block: number; tx: string }[];
      scan: ScanJson | null;
    };
export type TreeJson =
  | { deployed: false }
  | { deployed: true; found: false }
  | {
      deployed: true;
      found: true;
      id: number;
      owner: string;
      used: number;
      reuseAttempts: number;
      registeredBlock: number;
      I: string;
      root: string;
      words: string[];
      uses: { q: number; kind: string; consumer: string; block: number; tx: string }[];
      attempts: { q: number; consumer: string; block: number; tx: string; firstL2Block: number }[];
      vaults: number[];
      scan: ScanJson;
    };
export type VaultJson =
  | { deployed: false }
  | { deployed: true; found: false }
  | {
      deployed: true;
      found: true;
      id: number;
      owner: string;
      treeId: number;
      nonce: number;
      exitReadyAt: number;
      balanceWei: string;
      events: { name: string; args: Record<string, string | number | boolean>; block: number; tx: string }[];
      scan: ScanJson;
    };
export const ethText = (wei: string | bigint) => {
  const n = Number(BigInt(wei)) / 1e18;
  return `${n.toLocaleString("en-US", { maximumFractionDigits: 6 })} ETH`;
};
