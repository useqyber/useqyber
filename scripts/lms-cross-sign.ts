// Signs a few messages with src/lib/lms/lms.ts so scripts/lms-cross.py (pyhsslms) can verify them.
// Usage: npx tsx scripts/lms-cross-sign.ts <out.json>
import { writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { buildTree, bytesToHex, encodePublicKey, signAt, treePublicKey } from "../src/lib/lms/lms.ts";

const tree = buildTree(6, 3, new Uint8Array(randomBytes(16)), new Uint8Array(randomBytes(32)));
const msgs = [new TextEncoder().encode("signed by lms.ts"), new Uint8Array(0), new Uint8Array(1000).fill(0xab)];
const qs = [0, 511, 1023];
const out = {
  implementation: "useQyber src/lib/lms/lms.ts",
  publicKey: bytesToHex(encodePublicKey(treePublicKey(tree))),
  signatures: msgs.map((m, i) => ({ message: bytesToHex(m), signature: bytesToHex(signAt(tree, qs[i], m)) })),
};
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
console.log("wrote", process.argv[2]);
