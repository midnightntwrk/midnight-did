// This file is part of midnightntwrk/midnight-did.
// Copyright (C) 2025 Midnight Foundation
// SPDX-License-Identifier: Apache-2.0

import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";

import { FIELD_MODULUS, MAX_FIELD } from "@midnight-ntwrk/compact-runtime";
import { describe, expect, it } from "vitest";

import {
  computeJubjubDigestChallenge,
  decodeJubjubSignature,
  deriveJubjubPublicKey,
  deriveJubjubPublicKeyFromSeed,
  encodeJubjubSignature,
  isCanonicalJubjubResponse,
  isUsableJubjubPoint,
  JUBJUB_ORDER,
  JUBJUB_SIGNATURE_LENGTH_BYTES,
  payloadToJubjubDigest,
  pureCircuits,
  signJubjubDigest,
  signJubjubPayloadFromSeed,
  verifyJubjubPayload,
} from "../index.js";

describe("jubjub-schnorr", () => {
  const seed = new Uint8Array(Array.from({ length: 32 }, (_, i) => i + 1));
  const payload = Buffer.from("midnight-did-jubjub-schnorr-payload", "utf8");

  it("signs and verifies payloads against the shared transcript", () => {
    const publicKey = deriveJubjubPublicKeyFromSeed(seed);
    const signature = signJubjubPayloadFromSeed(seed, payload);

    expect(verifyJubjubPayload(publicKey, payload, signature)).toBe(true);
  });

  it("rejects tampered payloads", () => {
    const publicKey = deriveJubjubPublicKeyFromSeed(seed);
    const signature = signJubjubPayloadFromSeed(seed, payload);

    expect(
      verifyJubjubPayload(
        publicKey,
        Buffer.from("midnight-did-jubjub-schnorr-payload:tampered", "utf8"),
        signature,
      ),
    ).toBe(false);
  });

  it("rejects tampered signatures", () => {
    const publicKey = deriveJubjubPublicKeyFromSeed(seed);
    const signature = signJubjubPayloadFromSeed(seed, payload);

    expect(
      verifyJubjubPayload(publicKey, payload, {
        ...signature,
        response: signature.response + 1n,
      }),
    ).toBe(false);
  });

  it("rejects the wrong public key", () => {
    const publicKey = deriveJubjubPublicKeyFromSeed(seed);
    const wrongPublicKey = deriveJubjubPublicKeyFromSeed(
      new Uint8Array(Array.from({ length: 32 }, (_, i) => i + 11)),
    );
    const signature = signJubjubPayloadFromSeed(seed, payload);

    expect(verifyJubjubPayload(publicKey, payload, signature)).toBe(true);
    expect(verifyJubjubPayload(wrongPublicKey, payload, signature)).toBe(false);
  });

  it("preserves the 96-byte wire encoding", () => {
    const signature = signJubjubPayloadFromSeed(seed, payload);
    const encoded = encodeJubjubSignature(signature);

    expect(encoded).toHaveLength(96);
    expect(decodeJubjubSignature(encoded)).toEqual(signature);
  });

  it("rejects invalid signature lengths", () => {
    expect(() => decodeJubjubSignature(new Uint8Array(10))).toThrow(
      `Jubjub signature must be exactly ${JUBJUB_SIGNATURE_LENGTH_BYTES} bytes`,
    );
  });

  it("supports the direct signJubjubDigest path", () => {
    const secretScalar = 123456789n;
    const digest = payloadToJubjubDigest(payload);
    const publicKey = deriveJubjubPublicKey(secretScalar);
    const signature = signJubjubDigest(
      secretScalar,
      digest,
      new Uint8Array(32).fill(9),
    );

    expect(verifyJubjubPayload(publicKey, payload, signature)).toBe(true);
  });

  it("uses the Compact pure circuit as the challenge source of truth deterministically", () => {
    const publicKey = deriveJubjubPublicKeyFromSeed(seed);
    const signature = signJubjubPayloadFromSeed(seed, payload);
    const digest = payloadToJubjubDigest(payload);
    const challenge1 = computeJubjubDigestChallenge(
      signature.announcement,
      publicKey,
      digest,
    );
    const challenge2 = computeJubjubDigestChallenge(
      signature.announcement,
      publicKey,
      digest,
    );

    expect(challenge1).toEqual(challenge2);
  });

  it("rejects malformed, identity and non-prime-subgroup points at both boundaries", () => {
    const publicKey = deriveJubjubPublicKeyFromSeed(seed);
    const signature = signJubjubPayloadFromSeed(seed, payload);
    const torsion = { x: 0n, y: MAX_FIELD };
    // Adding the order-two point negates both affine coordinates.
    const mixed = {
      x: FIELD_MODULUS - publicKey.x,
      y: FIELD_MODULUS - publicKey.y,
    };

    expect(isUsableJubjubPoint(publicKey)).toBe(true);
    expect(() => pureCircuits.assertUsableJubjubPoint(publicKey)).not.toThrow();
    for (const invalid of [
      { x: 0n, y: 1n },
      { x: 1n, y: 2n },
      torsion,
      mixed,
    ]) {
      expect(isUsableJubjubPoint(invalid)).toBe(false);
      expect(() => pureCircuits.assertUsableJubjubPoint(invalid)).toThrow();
      expect(verifyJubjubPayload(invalid, payload, signature)).toBe(false);
      expect(
        verifyJubjubPayload(publicKey, payload, {
          ...signature,
          announcement: invalid,
        }),
      ).toBe(false);
    }
    expect(() => deriveJubjubPublicKey(0n)).toThrow(/nonzero/);
  });

  it("preserves the canonical response range and rejects invalid wire responses", () => {
    const publicKey = deriveJubjubPublicKeyFromSeed(seed);
    const signature = signJubjubPayloadFromSeed(seed, payload);
    expect(isCanonicalJubjubResponse(0n)).toBe(true);
    expect(isCanonicalJubjubResponse(JUBJUB_ORDER - 1n)).toBe(true);
    expect(isCanonicalJubjubResponse(-1n)).toBe(false);

    for (const response of [JUBJUB_ORDER, MAX_FIELD]) {
      const malformed = { ...signature, response };
      expect(verifyJubjubPayload(publicKey, payload, malformed)).toBe(false);
      expect(() => encodeJubjubSignature(malformed)).toThrow(/Non-canonical/);
      const encoded = encodeJubjubSignature(signature);
      encoded.set(
        Buffer.from(response.toString(16).padStart(64, "0"), "hex"),
        64,
      );
      expect(() => decodeJubjubSignature(encoded)).toThrow(/Non-canonical/);
    }

    const encoded = encodeJubjubSignature(signature);
    encoded.fill(0, 0, 64);
    encoded[63] = 1;
    expect(() => decodeJubjubSignature(encoded)).toThrow(/announcement/);
  });

  it("uses runtime-agnostic noble hashes instead of node:crypto", async () => {
    const source = await readFile(
      new URL("../signing.ts", import.meta.url),
      "utf8",
    );

    expect(source).not.toContain("node:crypto");
    expect(source).toContain("@noble/hashes/sha2.js");
    expect(source).toContain("@noble/hashes/utils.js");
  });
});
