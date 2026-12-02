# Jubjub point and response validation

Related to [#505](https://github.com/midnightntwrk/midnight-did/issues/505)
and [#506](https://github.com/midnightntwrk/midnight-did/issues/506).

The Compact point check follows the Ledger 9 VC projection check. The generated
pure circuit supplies the same check in TypeScript. The DID circuit checks
controller and recovery enrollment, replacement controller keys, native
verification methods, and every Schnorr verification. The signer emits the
existing wire format with a canonical response. The decoders and verifiers
check the response before arithmetic.

Keep MOD1's stored bytes and hash stable. Validation is required when the
decoded state becomes a DID Document. Regenerate and independently review
the Compact artifacts. The verifier keys change, so the hardened package
cohort needs a separate RC and published-input smoke.
