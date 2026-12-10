#!/bin/sh
# Installs the only Solidity dependency (forge-std, MIT/Apache-2.0) into lib/. The verifier itself has no dependency.
set -e
cd "$(dirname "$0")"
[ -d lib/forge-std/src ] || forge install foundry-rs/forge-std@v1.9.4 --no-git
