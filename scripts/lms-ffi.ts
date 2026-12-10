// forge ffi helper (tests only). Prints 0x-hex so vm.ffi returns raw bytes.
//   tsx scripts/lms-ffi.ts pub  <seedHex> <IHex>                 -> abi.encode(bytes16 I, bytes32 root)
//   tsx scripts/lms-ffi.ts sign <seedHex> <IHex> <q> <msgHex>    -> LMS signature bytes
// Trees are cached under contracts/cache/ (public node values only) so repeated calls stay fast.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildTree, bytesToHex, hexToBytes, signAt, treeRoot, type LmsTree } from "../src/lib/lms/lms.ts";

const [cmd, seedHex, IHex, qArg, msgHex] = process.argv.slice(2);
const seed = hexToBytes(seedHex);
const I = hexToBytes(IHex);
const dir = new URL("../contracts/cache/lms-trees/", import.meta.url);
mkdirSync(dir, { recursive: true });
const file = new URL(`${IHex.replace(/^0x/, "")}-${seedHex.replace(/^0x/, "").slice(0, 16)}.bin`, dir);
let tree: LmsTree;
if (existsSync(file)) tree = { lmsType: 6, otsType: 3, I, seed, nodes: new Uint8Array(readFileSync(file)) };
else {
  tree = buildTree(6, 3, I, seed);
  writeFileSync(file, tree.nodes);
}
if (cmd === "pub") {
  process.stdout.write("0x" + bytesToHex(I) + "00".repeat(16) + bytesToHex(treeRoot(tree)));
} else if (cmd === "sign") {
  process.stdout.write("0x" + bytesToHex(signAt(tree, Number(qArg), hexToBytes(msgHex ?? ""))));
} else {
  throw new Error("pub | sign");
}
