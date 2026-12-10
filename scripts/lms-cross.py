"""Cross-implementation check against pyhsslms (Russ Housley, BSD-3-Clause, https://github.com/russhousley/pyhsslms),
an LMS implementation written independently of this repository. It is a test-only dependency: pip install pyhsslms==2.0.1

  python3 scripts/lms-cross.py make  <out.json>   pyhsslms makes an H10/W4 tree and signs three messages
  python3 scripts/lms-cross.py check <in.json>    pyhsslms verifies signatures made by src/lib/lms/lms.ts
"""
import json
import sys

import pyhsslms

MESSAGES = [b"useQyber cross-implementation check 1", b"", bytes(range(256))]


def make(path):
    key = pyhsslms.LmsPrivateKey(pyhsslms.lms_sha256_m32_h10, pyhsslms.lmots_sha256_n32_w4)
    key.q = 5  # start mid-tree so the authentication path is not the trivial left edge
    pub = key.publicKey()
    out = {"implementation": "pyhsslms " + getattr(pyhsslms, "__version__", "2.0.1"), "publicKey": pub.serialize().hex(), "signatures": []}
    for m in MESSAGES:
        sig = key.sign(m)
        assert pub.verify(m, sig)
        out["signatures"].append({"message": m.hex(), "signature": sig.hex()})
    with open(path, "w") as f:
        json.dump(out, f, indent=1)
    print("wrote", path, len(out["signatures"]), "signatures, q from 5")


def check(path):
    data = json.load(open(path))
    pub = pyhsslms.LmsPublicKey.deserialize(bytes.fromhex(data["publicKey"]))
    ok = 0
    for item in data["signatures"]:
        m = bytes.fromhex(item["message"])
        s = bytes.fromhex(item["signature"])
        good = pub.verify(m, s)
        bad_msg = pub.verify(m + b"x", s)
        flipped = bytearray(s)
        flipped[len(flipped) // 2] ^= 1
        bad_sig = pub.verify(m, bytes(flipped))
        print(f"q={int.from_bytes(s[:4], 'big'):4d} valid={good} changedMessage={bad_msg} flippedByte={bad_sig}")
        if good and not bad_msg and not bad_sig:
            ok += 1
    print(f"{ok}/{len(data['signatures'])} signatures from lms.ts verified by pyhsslms; tampered copies refused")
    sys.exit(0 if ok == len(data["signatures"]) else 1)


if __name__ == "__main__":
    {"make": make, "check": check}[sys.argv[1]](sys.argv[2])
