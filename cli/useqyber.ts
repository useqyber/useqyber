#!/usr/bin/env -S npx tsx
/*
 * useqyber — command line tool for LMS keys (RFC 8554, LMS_SHA256_M32_H10 + LMOTS_SHA256_N32_W4) used with useQyber's
 * contracts on Robinhood Chain (chain 4663).
 *
 *   useqyber selftest                                  RFC 8554 Appendix F test vectors + sign/verify round trip
 *   useqyber keygen --out FILE [--label TEXT]           new tree; FILE is encrypted (PBKDF2 + AES-256-GCM)
 *   useqyber info --key FILE                            public key, next index (no passphrase needed)
 *   useqyber register --key FILE --from 0xYOU           signature + calldata for QyberRegistry.registerTree
 *   useqyber sign --key FILE --tree ID --consumer 0xADDR --payload-hash 0x..  signature for verifyAndConsume
 *   useqyber release --key FILE --vault-id N --to 0xADDR --amount-wei N        signature + calldata for a vault release
 *   useqyber cancel-exit --key FILE --vault-id N        signature + calldata to cancel a pending 30-day exit
 *   useqyber status --key FILE [--tree ID]              local next index against the on-chain map
 *   useqyber advance --key FILE --to Q                  move local state forward (never backward)
 *   useqyber verify --pub HEX --message HEX --sig HEX   offline verification
 *
 * Common options: --rpc URL (default the official Robinhood Chain RPC), --registry 0x.., --vault 0x..,
 *                 --passphrase-file PATH (otherwise asked on the terminal).
 *
 * Rules this tool enforces (LMS is stateful: an index must never sign two different messages):
 *   - before every signature it reads the tree's index map from the chain and refuses when the chain shows an index at
 *     or above the local next index (the local state is behind);
 *   - it writes the advanced state to the key file BEFORE it prints the signature;
 *   - the private key never leaves this machine. Nothing here sends a transaction: it prints calldata for your wallet.
 *   - --deliberate-reuse Q signs at an index that is already used. It exists only so the team can show on chain that the
 *     contract refuses such a signature. It weakens index Q of that tree; never use it on a key that guards funds.
 */
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { randomBytes } from "node:crypto";
import { createPublicClient, encodeFunctionData, http, isAddress, keccak256, type Address, type Hex } from "viem";
import vectors from "../src/lib/lms/rfc8554-vectors.json" with { type: "json" };
import deployment from "../src/config/deployment.json" with { type: "json" };
import {
  buildTree,
  bytesToHex,
  decodePublicKey,
  encodePublicKey,
  hexToBytes,
  signAt,
  treePublicKey,
  verify,
  verifyDetailed,
  QYBER_LMS_TYPE,
  QYBER_OTS_TYPE,
  type LmsTree,
} from "../src/lib/lms/lms.ts";
import { deriveKey, keyFileSalt, openKeyFile, parseKeyFile, sealKeyFile, type KeyFile } from "../src/lib/lms/keyfile.ts";
import { chooseIndex, countUsed, highestUsed, isUsedBit, mergeNext } from "../src/lib/lms/state.ts";
import { cancelExitPayload, consumeMessage, registerMessage, releasePayload } from "../src/lib/qyber/messages.ts";
import { registryAbi, vaultAbi } from "../src/lib/qyber/abi.ts";

type Args = Record<string, string | true>;

export function parseArgs(argv: string[]): { cmd: string; args: Args } {
  const [cmd = "help", ...rest] = argv;
  const args: Args = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument ${a}`);
    const k = a.slice(2);
    const v = rest[i + 1];
    if (v === undefined || v.startsWith("--")) args[k] = true;
    else {
      args[k] = v;
      i++;
    }
  }
  return { cmd, args };
}

const str = (a: Args, k: string): string | undefined => (typeof a[k] === "string" ? (a[k] as string) : undefined);
const need = (a: Args, k: string): string => {
  const v = str(a, k);
  if (!v) throw new Error(`missing --${k}`);
  return v;
};
const addr = (a: Args, k: string, fallback?: string): Address => {
  const v = str(a, k) ?? fallback;
  if (!v || !isAddress(v)) throw new Error(`--${k} must be a 0x address${fallback === "" ? " (contracts are not deployed yet; pass it explicitly)" : ""}`);
  return v as Address;
};

/** Chain access, injectable for tests. */
export type Chain = {
  chainId: number;
  bitmap(registry: Address, treeId: bigint): Promise<bigint[]>;
  vaultState(vault: Address, vaultId: bigint): Promise<{ owner: Address; treeId: bigint; nonce: number; exitReadyAt: bigint; balance: bigint }>;
};

export function rpcChain(url: string, chainId = deployment.chainId): Chain {
  const client = createPublicClient({ transport: http(url, { timeout: 20_000 }) });
  return {
    chainId,
    async bitmap(registry, treeId) {
      const r = await client.readContract({ address: registry, abi: registryAbi, functionName: "bitmap", args: [treeId] });
      return [...r];
    },
    async vaultState(vault, vaultId) {
      const v = await client.readContract({ address: vault, abi: vaultAbi, functionName: "vault", args: [vaultId] });
      return { owner: v.owner, treeId: BigInt(v.treeId), nonce: Number(v.nonce), exitReadyAt: BigInt(v.exitReadyAt), balance: BigInt(v.balance) };
    },
  };
}

export type Io = {
  out: (s: string) => void;
  passphrase: (prompt: string) => Promise<string>;
};

async function askHidden(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const anyRl = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WritableStream };
  let muted = false;
  anyRl._writeToOutput = (s: string) => {
    if (!muted) anyRl.output.write(s);
  };
  return new Promise((resolve) => {
    rl.question(prompt, (v) => {
      rl.close();
      process.stdout.write("\n");
      resolve(v);
    });
    muted = true;
  });
}

function passphraseFrom(args: Args, io: Io, prompt: string): Promise<string> {
  const file = str(args, "passphrase-file");
  if (file) return Promise.resolve(readFileSync(file, "utf8").replace(/\r?\n$/, ""));
  return io.passphrase(prompt);
}

/**
 * Writes the key file durably and atomically: a temp file with a random name, created exclusively (O_CREAT|O_EXCL, so a
 * pre-placed file or symlink makes the write fail instead of being followed), mode 0600, fsync'd, renamed over the target,
 * then the directory fsync'd. For LMS this is not optional: the index state must be on disk before a signature is printed,
 * or a crash could hand out an index a second time.
 */
export function writeAtomic(path: string, text: string, tmpName?: string) {
  const tmp = tmpName ?? `${path}.tmp-${randomBytes(12).toString("hex")}`;
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } catch (e) {
    closeSync(fd);
    unlinkSync(tmp);
    throw e;
  }
  closeSync(fd);
  renameSync(tmp, path);
  const dir = openSync(dirname(path), "r");
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
}

type Opened = { file: KeyFile; tree: LmsTree; nextQ: number; key: CryptoKey };

async function openKey(path: string, args: Args, io: Io): Promise<Opened> {
  const file = parseKeyFile(readFileSync(path, "utf8"));
  const key = await deriveKey(await passphraseFrom(args, io, "Key passphrase: "), keyFileSalt(file), file.kdf.iterations);
  const secret = await openKeyFile(file, key);
  const tree = buildTree(file.lmsType, file.otsType, hexToBytes(file.I), secret.seed);
  if (bytesToHex(treePublicKey(tree).root) !== file.root) throw new Error("the key file's seed does not rebuild its root");
  return { file, tree, nextQ: secret.nextQ, key };
}

async function saveState(path: string, o: Opened, nextQ: number, extra: Partial<KeyFile> = {}) {
  const sealed = await sealKeyFile(treePublicKey(o.tree), { seed: o.tree.seed, nextQ }, o.key, keyFileSalt(o.file), {
    chainId: extra.chainId ?? o.file.chainId,
    registry: extra.registry ?? o.file.registry,
    treeId: extra.treeId ?? o.file.treeId,
    label: o.file.label,
  }, o.file.kdf.iterations);
  writeAtomic(path, JSON.stringify(sealed, null, 1) + "\n");
}

/** Picks an index after checking the chain, stores nextQ = q + 1, then returns q. */
async function reserveIndex(path: string, o: Opened, chain: Chain, registry: Address, treeId: bigint, io: Io): Promise<number> {
  let words: bigint[] | null = null;
  try {
    words = await chain.bitmap(registry, treeId);
  } catch (e) {
    io.out(`chain read failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  const pick = chooseIndex(o.nextQ, words);
  if (!pick.ok) throw new Error(pick.reason);
  await saveState(path, o, pick.q + 1);
  return pick.q;
}

export async function run(argv: string[], io: Io, chainFor: (url: string) => Chain = rpcChain): Promise<number> {
  const { cmd, args } = parseArgs(argv);
  const rpc = str(args, "rpc") ?? "https://rpc.mainnet.chain.robinhood.com";

  switch (cmd) {
    case "selftest": {
      let pass = 0;
      for (const c of vectors.cases) {
        for (const [i, l] of c.levels.entries()) {
          const pub = decodePublicKey(hexToBytes(l.publicKey));
          const msg = hexToBytes(l.message);
          const sig = hexToBytes(l.signature);
          const good = verify(pub, msg, sig);
          const m2 = msg.slice();
          m2[0] ^= 1;
          const bad = verify(pub, m2, sig);
          io.out(`${c.name}, level ${i} (LMS type ${pub.lmsType}, LM-OTS type ${pub.otsType}): ${good && !bad ? "PASS" : "FAIL"}`);
          if (good && !bad) pass++;
        }
      }
      const p = vectors.cases[1].privateTop!;
      const t = buildTree(6, 3, hexToBytes(p.I), hexToBytes(p.seed));
      const same = bytesToHex(signAt(t, 3, hexToBytes(vectors.cases[1].levels[0].message))) === vectors.cases[1].levels[0].signature;
      io.out(`RFC 8554 Test Case 2: key from its SEED and I signs q = 3 byte for byte: ${same ? "PASS" : "FAIL"}`);
      if (same) pass++;
      io.out(`${pass}/5 passed`);
      return pass === 5 ? 0 : 1;
    }

    case "keygen": {
      const out = need(args, "out");
      if (existsSync(out)) throw new Error(`${out} exists; refusing to overwrite a key file`);
      const pass = await passphraseFrom(args, io, "New passphrase (10+ characters): ");
      if (!str(args, "passphrase-file")) {
        const again = await io.passphrase("Repeat passphrase: ");
        if (again !== pass) throw new Error("passphrases differ");
      }
      const I = new Uint8Array(randomBytes(16));
      const seed = new Uint8Array(randomBytes(32));
      io.out("building 1,024 one-time keys (about a million SHA-256 calls)…");
      const tree = buildTree(QYBER_LMS_TYPE, QYBER_OTS_TYPE, I, seed);
      const salt = new Uint8Array(randomBytes(16));
      const key = await deriveKey(pass, salt);
      const label = str(args, "label");
      const sealed = await sealKeyFile(treePublicKey(tree), { seed, nextQ: 0 }, key, salt, label ? { label } : {});
      writeAtomic(out, JSON.stringify(sealed, null, 1) + "\n");
      io.out(`wrote ${out}`);
      io.out(`public key ${bytesToHex(encodePublicKey(treePublicKey(tree)))}`);
      io.out("Keep a copy of this file. If you restore an older copy and sign, you can reuse an index; this tool checks the chain first, but it cannot see signatures that never reached the chain.");
      return 0;
    }

    case "info": {
      const f = parseKeyFile(readFileSync(need(args, "key"), "utf8"));
      io.out(`format     ${f.format}`);
      io.out(`label      ${f.label ?? "-"}`);
      io.out(`I          0x${f.I}`);
      io.out(`root       0x${f.root}`);
      io.out(`public key ${bytesToHex(encodePublicKey({ lmsType: f.lmsType, otsType: f.otsType, I: hexToBytes(f.I), root: hexToBytes(f.root) }))}`);
      io.out(`next index ${f.nextQ} (local)`);
      if (f.treeId) io.out(`tree       #${f.treeId} on registry ${f.registry}`);
      return 0;
    }

    case "register": {
      const path = need(args, "key");
      const from = addr(args, "from");
      const registry = addr(args, "registry", deployment.registry);
      const o = await openKey(path, args, io);
      if (o.nextQ !== 0) io.out(`note: this key already used index ${o.nextQ - 1}; registration signs with index ${o.nextQ}`);
      const q = o.nextQ;
      await saveState(path, o, q + 1);
      const I = `0x${o.file.I}` as Hex;
      const root = `0x${o.file.root}` as Hex;
      const sig = bytesToHex(signAt(o.tree, q, hexToBytes(registerMessage(chainFor(rpc).chainId, registry, from, I, root))));
      io.out(`index      ${q}`);
      io.out(`signature  0x${sig}`);
      io.out(`calldata   ${encodeFunctionData({ abi: registryAbi, functionName: "registerTree", args: [I, root, `0x${sig}`] })}`);
      io.out(`send from ${from} to ${registry} (value 0). Then run: useqyber advance --key ${path} --tree <id from the TreeRegistered event>`);
      return 0;
    }

    case "sign": {
      const path = need(args, "key");
      const registry = addr(args, "registry", deployment.registry);
      const treeId = BigInt(need(args, "tree"));
      const consumer = addr(args, "consumer");
      const ph = need(args, "payload-hash") as Hex;
      if (!/^0x[0-9a-fA-F]{64}$/.test(ph)) throw new Error("--payload-hash must be 32 bytes of hex");
      const chain = chainFor(rpc);
      const o = await openKey(path, args, io);
      const m = hexToBytes(consumeMessage(chain.chainId, registry, consumer, treeId, ph));
      let q: number;
      const reuse = str(args, "deliberate-reuse");
      if (reuse !== undefined) {
        q = Number(reuse);
        const words = await chain.bitmap(registry, treeId);
        if (!isUsedBit(words, q)) throw new Error(`index ${q} is not used on chain; --deliberate-reuse only signs an index the chain already shows as used`);
        if (args["i-understand-this-weakens-the-index"] !== true) throw new Error("add --i-understand-this-weakens-the-index to sign at a used index");
        io.out(`DELIBERATE REUSE of index ${q}: the registry will refuse this and record a ReuseAttempt event.`);
      } else {
        q = await reserveIndex(path, o, chain, registry, treeId, io);
      }
      const sig = bytesToHex(signAt(o.tree, q, m));
      io.out(`index      ${q}`);
      io.out(`signature  0x${sig}`);
      io.out(`calldata   ${encodeFunctionData({ abi: registryAbi, functionName: "verifyAndConsume", args: [treeId, ph, `0x${sig}`] })}`);
      io.out(`send from ${consumer} to ${registry}: the signature only counts for that sender.`);
      return 0;
    }

    case "release":
    case "cancel-exit": {
      const path = need(args, "key");
      const registry = addr(args, "registry", deployment.registry);
      const vault = addr(args, "vault", deployment.vault);
      const vaultId = BigInt(need(args, "vault-id"));
      const chain = chainFor(rpc);
      const v = await chain.vaultState(vault, vaultId);
      if (v.owner === "0x0000000000000000000000000000000000000000") throw new Error(`vault ${vaultId} does not exist`);
      let payload: Hex;
      let call: Hex;
      const o = await openKey(path, args, io);
      if (cmd === "release") {
        const to = addr(args, "to");
        const amount = BigInt(need(args, "amount-wei"));
        if (amount <= 0n || amount > v.balance) throw new Error(`amount must be 1..${v.balance} wei (vault balance)`);
        payload = releasePayload(chain.chainId, vault, vaultId, to, amount, v.nonce);
        call = "0x";
        const ph = keccak256(payload);
        const q = await reserveIndex(path, o, chain, registry, v.treeId, io);
        const sig = bytesToHex(signAt(o.tree, q, hexToBytes(consumeMessage(chain.chainId, registry, vault, v.treeId, ph))));
        call = encodeFunctionData({ abi: vaultAbi, functionName: "release", args: [vaultId, to, amount, `0x${sig}`] });
        io.out(`index      ${q} (vault nonce ${v.nonce})`);
        io.out(`calldata   ${call}`);
        io.out(`send from the vault owner ${v.owner} to ${vault}: both keys are needed.`);
      } else {
        if (v.exitReadyAt === 0n) throw new Error("no exit is pending on this vault");
        payload = cancelExitPayload(chain.chainId, vault, vaultId, v.nonce);
        const ph = keccak256(payload);
        const q = await reserveIndex(path, o, chain, registry, v.treeId, io);
        const sig = bytesToHex(signAt(o.tree, q, hexToBytes(consumeMessage(chain.chainId, registry, vault, v.treeId, ph))));
        call = encodeFunctionData({ abi: vaultAbi, functionName: "cancelExit", args: [vaultId, `0x${sig}`] });
        io.out(`index      ${q}`);
        io.out(`calldata   ${call}`);
        io.out(`any wallet may send this to ${vault}.`);
      }
      return 0;
    }

    case "status": {
      const f = parseKeyFile(readFileSync(need(args, "key"), "utf8"));
      const treeId = str(args, "tree") ?? (f.treeId ? String(f.treeId) : undefined);
      io.out(`local next index ${f.nextQ}`);
      if (!treeId) {
        io.out("no --tree given and the key file has no tree id yet");
        return 0;
      }
      const words = await chainFor(rpc).bitmap(addr(args, "registry", f.registry ?? deployment.registry), BigInt(treeId));
      const top = highestUsed(words);
      io.out(`on chain: ${countUsed(words)} of 1024 used, highest used index ${top}`);
      io.out(top >= f.nextQ ? `BEHIND: run useqyber advance --key … --to ${top + 1}` : "local state is ahead of the chain: ok");
      return top >= f.nextQ ? 2 : 0;
    }

    case "advance": {
      const path = need(args, "key");
      const o = await openKey(path, args, io);
      const to = mergeNext(o.nextQ, str(args, "to") ? Number(str(args, "to")) : undefined);
      const treeId = str(args, "tree") ? Number(str(args, "tree")) : undefined;
      await saveState(path, o, to, treeId ? { treeId, registry: str(args, "registry") ?? deployment.registry, chainId: deployment.chainId } : {});
      io.out(`next index ${to}${treeId ? `, tree #${treeId}` : ""}`);
      return 0;
    }

    case "verify": {
      const pub = decodePublicKey(hexToBytes(need(args, "pub")));
      const r = verifyDetailed(pub, hexToBytes(need(args, "message")), hexToBytes(need(args, "sig")));
      io.out(r.ok ? `valid (index ${r.q})` : `invalid: ${r.reason}`);
      return r.ok ? 0 : 1;
    }

    default:
      io.out("commands: selftest keygen info register sign release cancel-exit status advance verify (see the header of cli/useqyber.ts)");
      return cmd === "help" ? 0 : 1;
  }
}

const isMain = process.argv[1] && /useqyber\.ts$/.test(process.argv[1]);
if (isMain) {
  run(process.argv.slice(2), { out: (s) => console.log(s), passphrase: askHidden })
    .then((code) => process.exit(code))
    .catch((e) => {
      console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    });
}
