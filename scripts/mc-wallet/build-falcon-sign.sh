#!/usr/bin/env bash
# Builds the test-only Falcon-1024 signer from the vendored CFalcon sources in the mC Wallet iOS repo.
# Usage: scripts/mc-wallet/build-falcon-sign.sh <path-to-CFalcon-dir> [out]
set -euo pipefail
F="${1:?path to ios-prototype/mC Wallet/mC Wallet/Vendor/CFalcon}"
OUT="${2:-/tmp/falcon-sign}"
HERE="$(cd "$(dirname "$0")" && pwd)"
gcc -O2 -I"$F" -o "$OUT" "$HERE/falcon-sign.c" \
  "$F/codec.c" "$F/common.c" "$F/deterministic1024.c" "$F/falcon.c" "$F/fft.c" "$F/fpr.c" \
  "$F/keygen.c" "$F/rng.c" "$F/shake.c" "$F/sign.c" "$F/vrfy.c" -lm
echo "$OUT"
