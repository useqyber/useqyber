// Extracts the two test cases of RFC 8554 Appendix F into JSON fixtures for the TypeScript tests and the forge tests.
// Usage: node scripts/rfc8554-vectors.mjs <path to rfc8554.txt>
// The text is the IETF's own (https://www.rfc-editor.org/rfc/rfc8554.txt). The HSS signatures in Appendix F are split
// into their single-tree LMS parts here, because useQyber verifies single LMS trees:
//   level 0: LMS signature by the top tree over the encoded level-1 public key,
//   level 1: LMS signature by the level-1 tree over the message.
import { readFileSync, writeFileSync } from "node:fs";

const src = process.argv[2];
if (!src) throw new Error("pass the path of rfc8554.txt");
const text = readFileSync(src, "utf8");
const start = text.indexOf("Appendix F.  Test Cases", text.indexOf("Appendix F.  Test Cases") + 10);
const end = text.indexOf("Acknowledgements", start);
const lines = text.slice(start, end).split("\n").filter((l) => !/McGrew, et al\.|^RFC 8554 /.test(l));

function section(title) {
  const i = lines.findIndex((l) => l.trim() === title);
  if (i < 0) throw new Error(`missing ${title}`);
  const out = [];
  for (let k = i + 1; k < lines.length; k++) {
    if (/^\s+Test Case \d/.test(lines[k])) break;
    out.push(lines[k]);
  }
  return out;
}
function hexOf(sec) {
  let hex = "";
  for (const raw of sec) {
    // Message rows end with an ASCII column between bars; their last hex group may be shorter than 4 bytes.
    const ascii = /\|.*\|\s*$/.test(raw);
    const l = raw.replace(/#.*$/, "").replace(/\|.*\|\s*$/, "").trimEnd();
    const tok = l.trim().split(/\s+/).pop() || "";
    if ((ascii ? /^[0-9a-f]{2,}$/ : /^[0-9a-f]{8,}$/).test(tok) && tok.length % 2 === 0) hex += tok;
  }
  return hex;
}
const hb = (h) => Buffer.from(h, "hex");
const u32 = (b, o) => b.readUInt32BE(o);
const OTS = { 1: 265, 2: 133, 3: 67, 4: 34 };
const H = { 5: 5, 6: 10, 7: 15, 8: 20, 9: 25 };
function lmsSigLen(b, o) {
  const ots = u32(b, o + 4);
  const p = OTS[ots];
  const lmsType = u32(b, o + 8 + 32 + p * 32);
  return 4 + 4 + 32 + p * 32 + 4 + H[lmsType] * 32;
}

const cases = [];
for (const n of [1, 2]) {
  const pub = hb(hexOf(section(`Test Case ${n} Public Key`)));
  const msg = hb(hexOf(section(`Test Case ${n} Message`)));
  const sig = hb(hexOf(section(`Test Case ${n} Signature`)));
  if (u32(pub, 0) !== 2 || u32(sig, 0) !== 1) throw new Error("expected HSS with two levels");
  const topPub = pub.subarray(4);
  let o = 4;
  const len0 = lmsSigLen(sig, o);
  const sig0 = sig.subarray(o, o + len0);
  o += len0;
  const pub1 = sig.subarray(o, o + 56);
  o += 56;
  const len1 = lmsSigLen(sig, o);
  const sig1 = sig.subarray(o, o + len1);
  o += len1;
  if (o !== sig.length) throw new Error(`case ${n}: ${sig.length - o} bytes left over`);
  const c = {
    name: `RFC 8554 Appendix F, Test Case ${n}`,
    levels: [
      { publicKey: topPub.toString("hex"), message: pub1.toString("hex"), signature: sig0.toString("hex") },
      { publicKey: pub1.toString("hex"), message: msg.toString("hex"), signature: sig1.toString("hex") },
    ],
  };
  if (n === 2) {
    const pk = section("Test Case 2 Private Key");
    const seeds = [];
    const ids = [];
    for (let k = 0; k < pk.length; k++) {
      const m = pk[k].match(/^\s+SEED\s+([0-9a-f]{32})/);
      if (m) seeds.push(m[1] + pk[k + 1].trim());
      const mi = pk[k].match(/^\s+I\s+([0-9a-f]{32})/);
      if (mi) ids.push(mi[1]);
    }
    c.privateTop = { seed: seeds[0], I: ids[0] };
    c.privateSecond = { seed: seeds[1], I: ids[1] };
  }
  cases.push(c);
}
const json = JSON.stringify({ source: "https://www.rfc-editor.org/rfc/rfc8554.txt", cases }, null, 1);
writeFileSync(new URL("../src/lib/lms/rfc8554-vectors.json", import.meta.url), json + "\n");
writeFileSync(new URL("../contracts/test/fixtures/rfc8554.json", import.meta.url), json + "\n");
for (const c of cases) console.log(c.name, c.levels.map((l) => `${l.publicKey.slice(0, 16)}… sig ${l.signature.length / 2} B`).join(" | "));
