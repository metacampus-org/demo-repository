/*
 * Test-only signer for the mC Wallet callback end-to-end test.
 * Compiled against the SAME vendored algorand/falcon C sources the iOS app uses
 * (mC-Wallet-iOS-Application: ios-prototype/mC Wallet/mC Wallet/Vendor/CFalcon).
 * Not shipped; holds no keys. A throwaway key is derived from a 32-byte seed given on argv.
 *
 * Usage: falcon-sign <seed-hex-64> < message
 * Prints two lines: public key hex, compressed signature hex.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "falcon.h"
#include "deterministic.h"

static int hexval(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

int main(int argc, char **argv) {
  if (argc != 2 || strlen(argv[1]) != 64) { fprintf(stderr, "usage: falcon-sign <seed-hex-64> < message\n"); return 2; }
  unsigned char seed[32];
  for (int i = 0; i < 32; i++) {
    int hi = hexval(argv[1][2 * i]), lo = hexval(argv[1][2 * i + 1]);
    if (hi < 0 || lo < 0) return 2;
    seed[i] = (unsigned char)(hi * 16 + lo);
  }
  static unsigned char msg[65536];
  size_t len = fread(msg, 1, sizeof msg, stdin);

  shake256_context rng;
  shake256_init_prng_from_seed(&rng, seed, sizeof seed);
  static unsigned char sk[FALCON_DET1024_PRIVKEY_SIZE], pk[FALCON_DET1024_PUBKEY_SIZE];
  if (falcon_det1024_keygen(&rng, sk, pk) != 0) { fprintf(stderr, "keygen failed\n"); return 1; }

  static unsigned char sig[FALCON_DET1024_SIG_COMPRESSED_MAXSIZE];
  size_t siglen = 0;
  if (falcon_det1024_sign_compressed(sig, &siglen, sk, msg, len) != 0) { fprintf(stderr, "sign failed\n"); return 1; }
  if (falcon_det1024_verify_compressed(sig, siglen, pk, msg, len) != 0) { fprintf(stderr, "self-verify failed\n"); return 1; }

  for (size_t i = 0; i < sizeof pk; i++) printf("%02x", pk[i]);
  printf("\n");
  for (size_t i = 0; i < siglen; i++) printf("%02x", sig[i]);
  printf("\n");
  return 0;
}
