import { STOLEN_WALLET_NOTE, VAULT_OWNER_WARNING } from "@/config/vault-notes";
import type { Metadata } from "next";
import Link from "next/link";
import { pageMeta } from "@/lib/seo";
import { PageHead } from "@/components/site/PageHead";
import { StickyTabs } from "@/components/qyber/StickyTabs";
import { BRAND, CHAIN, SOURCE } from "@/config/brand";

export const metadata: Metadata = pageMeta({
  path: "/docs",
  title: "Docs: LMS on Robinhood Chain | useQyber",
  description: "How useQyber verifies LMS signatures in the EVM, the signed message formats, the registry and vault functions, the CLI, and the limits of a stateful scheme.",
});

const SECTIONS = [
  { id: "what", label: "What it does" },
  { id: "params", label: "Parameters" },
  { id: "messages", label: "Messages" },
  { id: "registry", label: "Registry" },
  { id: "consumer", label: "Your contract" },
  { id: "vault", label: "Vault" },
  { id: "state", label: "State" },
  { id: "cli", label: "CLI" },
  { id: "limits", label: "Limits" },
];

const Code = ({ children }: { children: string }) => <pre className="term mt-4 whitespace-pre">{children}</pre>;

export default function DocsPage() {
  return (
    <>
      <PageHead kicker="Docs" title="How useQyber works." grey="Formats, functions, and the rules a stateful key needs." />
      <section className="band frame py-12">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[200px_minmax(0,1fr)]">
          <div className="hidden lg:block">
            <StickyTabs items={SECTIONS} />
          </div>
          <div className="prose min-w-0 max-w-[820px]">
            <h2 id="what" className="h2 scroll-mt-24">What it does</h2>
            <p>
              QyberRegistry verifies Leighton-Micali signatures (LMS, <a href="https://www.rfc-editor.org/rfc/rfc8554" target="_blank" rel="noreferrer">RFC 8554</a>) inside the EVM on {CHAIN.name} and records each one-time index it accepts. LMS
              rests only on the hash function (SHA-256), which is why <a href="https://csrc.nist.gov/pubs/sp/800/208/final" target="_blank" rel="noreferrer">NIST SP 800-208</a> and
              the NSA&rsquo;s CNSA 2.0 suite list it for software and firmware signing. Those documents are the standards we follow; their authors are not involved in this project.
            </p>
            <p>A contract (the consumer) calls <code>verifyAndConsume</code>. The registry checks the signature, refuses an index that is already used, and records the new one. QyberGuardedVault is the first consumer contract.</p>

            <h2 id="params" className="h2 scroll-mt-24">Parameters</h2>
            <ul>
              <li>LMS_SHA256_M32_H10 (type 6) with LMOTS_SHA256_N32_W4 (type 3): 1,024 indices per tree, p = 67 hash chains, 2,508-byte signatures, 56-byte public keys.</li>
              <li>Why H10/W4: W4 keeps verification to at most 67 × 15 hash steps, so a check fits comfortably in one transaction; H10 gives enough signatures for a vault and a fresh tree can be rotated in. Larger trees (H15+) make the browser key build slow; HSS (several levels) is planned.</li>
              <li>Hashing in the EVM uses the SHA-256 precompile at address 0x02.</li>
            </ul>

            <h2 id="messages" className="h2 scroll-mt-24">Signed messages</h2>
            <p>Every message is an ABI-encoded tuple that starts with a tag and binds the chain id and the registry address, so a signature cannot be moved to another chain, registry or consumer.</p>
            <Code>{`register  = abi.encode(keccak256("useQyber.register.v1"), chainid, registry, registrant, I, root)
consume   = abi.encode(keccak256("useQyber.consume.v1"),  chainid, registry, consumer, treeId, payloadHash)

vault payloads (payloadHash = keccak256 of one of these):
release   = abi.encode(keccak256("useQyber.vault.release.v1"),    chainid, vault, vaultId, to, amount, nonce)
rotate    = abi.encode(keccak256("useQyber.vault.rotate.v1"),     chainid, vault, vaultId, newTreeId, nonce)
cancel    = abi.encode(keccak256("useQyber.vault.cancelExit.v1"), chainid, vault, vaultId, nonce)`}</Code>

            <h2 id="registry" className="h2 scroll-mt-24">QyberRegistry</h2>
            <ul>
              <li><code>registerTree(I, root, sig)</code>: <code>sig</code> must sign <code>registerMessage(msg.sender, I, root)</code> (proof of possession). The index it uses is recorded. One public key registers once.</li>
              <li><code>verifyAndConsume(treeId, payloadHash, sig) returns (Status, q)</code>: the consumer is <code>msg.sender</code>. Status is Ok, Malformed, BadSignature, Replay or ReuseAttempt. It never reverts on a bad signature; a ReuseAttempt is counted and kept as an event. Act only on Ok.</li>
              <li><code>check(treeId, consumer, payloadHash, sig)</code>: the same answer as a view, plus the L2 block the index was first used in.</li>
              <li><code>verifyRaw(treeId, message, sig)</code> and <code>verifyPublicKey(publicKey, message, sig)</code>: plain verification, nothing recorded.</li>
              <li><code>tree</code>, <code>bitmap</code>, <code>isUsed</code>, <code>useOf</code>, <code>nextFree</code>, <code>usedCount</code>: reads. Blocks are L2 blocks from ArbSys (Robinhood Chain is an Arbitrum Nitro chain, where the EVM&rsquo;s block number is the parent chain&rsquo;s).</li>
            </ul>

            <h2 id="consumer" className="h2 scroll-mt-24">Using it from your contract</h2>
            <Code>{`(QyberRegistry.Status st, uint32 q) = registry.verifyAndConsume(treeId, keccak256(payload), sig);
if (st != QyberRegistry.Status.Ok) return false; // keep the ReuseAttempt event: do not revert on it
// ... act on payload, then emit your own event with q`}</Code>
            <p>The signer signs <code>consumeMessage(treeId, yourContract, payloadHash)</code>. Put a nonce in your payload so the same action cannot be signed twice by mistake.</p>

            <h2 id="vault" className="h2 scroll-mt-24">QyberGuardedVault</h2>
            <ul>
              <li><code>createVault(treeId)</code> by the tree owner; <code>deposit(vaultId)</code> by anyone.</li>
              <li><code>release(vaultId, to, amount, sig)</code>: owner wallet plus an LMS signature over the release payload. A reuse attempt emits Refused and moves nothing.</li>
              <li><code>rotateTree(vaultId, newTreeId, sig)</code>: moves the vault to a fresh tree owned by the same wallet. The last free index of a tree is kept for this; releases and exit cancels need at least two free.</li>
              <li><code>startExit</code> (owner wallet only) starts a public 30-day countdown; <code>cancelExit(vaultId, sig)</code> with any valid LMS signature from the vault&rsquo;s tree stops it; <code>finishExit</code> after 30 days sends the whole balance to the owner address only. A wallet key alone can only start a 30-day public exit that your LMS key can cancel.</li>
              <li>The vault&rsquo;s funds path is this by design: a payout needs the owner wallet and an LMS signature; the owner wallet alone can only start the 30-day exit, and a valid LMS signature from the vault&rsquo;s tree cancels it.</li>
              <li><strong>Owner wallet.</strong> {VAULT_OWNER_WARNING}</li>
              <li><strong>Stolen wallet.</strong> {STOLEN_WALLET_NOTE}</li>
            </ul>

            <h2 id="state" className="h2 scroll-mt-24">State: the rule you must not break</h2>
            <p>An LMS index may sign one message, once. Two different messages on the same index can let anyone forge signatures for that index. useQyber enforces three rules in the browser and in the CLI:</p>
            <ul>
              <li>Read the tree&rsquo;s index map from the chain before every signature, and refuse when the chain shows an index at or above the local next index.</li>
              <li>Store the advanced state (with an fsync in the CLI, a committed IndexedDB write in the browser) before the signature is shown.</li>
              <li>An import never lowers the next index; one signature at a time per tree across browser tabs (Web Locks).</li>
            </ul>
            <p>The registry protects only what is recorded in it. A signature you make off chain (for example over a file) is protected against reuse only if you record its index here first; an index used off chain and never recorded is invisible to the contract.</p>
            <p>Keys are made in a browser or the CLI, not in a hardware module. NIST SP 800-208 recommends hardware modules for production keys. Hardware-module import is on the <Link href="/roadmap">roadmap</Link>, not built.</p>

            <h2 id="cli" className="h2 scroll-mt-24">CLI</h2>
            <p>The <code>useqyber</code> command is in {SOURCE.where} (<code>cli/useqyber.ts</code>, Node 20+){SOURCE.published ? <>: <a className="link" href={BRAND.github} target="_blank" rel="noreferrer">{BRAND.github}</a></> : null}. It never sends a transaction: it prints calldata for your wallet.</p>
            <Code>{`npm run cli -- selftest                                   # RFC 8554 test vectors + round trip
npm run cli -- keygen --out tree.json --label ops         # encrypted key file (PBKDF2 + AES-256-GCM)
npm run cli -- info --key tree.json                       # public key, next index
npm run cli -- register --key tree.json --from 0xYOU      # calldata for registerTree
npm run cli -- sign --key tree.json --tree 1 --consumer 0xAPP --payload-hash 0x...
npm run cli -- release --key tree.json --vault-id 1 --to 0x... --amount-wei 1000
npm run cli -- cancel-exit --key tree.json --vault-id 1
npm run cli -- status --key tree.json --tree 1           # local state against the chain
npm run cli -- advance --key tree.json --to 42            # forward only
npm run cli -- verify --pub HEX --message HEX --sig HEX   # offline`}</Code>
            <p>The key file format is the same as the browser&rsquo;s backup, so a key can move between them; the chain check keeps both copies honest only while you never sign offline with both.</p>

            <h2 id="limits" className="h2 scroll-mt-24">Limits</h2>
            <ul>
              <li>One parameter set (H10/W4) on chain. HSS and XMSS are planned, not built.</li>
              <li>ETH only in the vault. No tokens.</li>
              <li>The site reads the chain through its own relay and the official RPC; if those are down, pages say so instead of showing numbers.</li>
              <li>Your wallet still signs every transaction with ECDSA. LMS guards what the contract does; it does not change how the chain accepts transactions.</li>
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}
