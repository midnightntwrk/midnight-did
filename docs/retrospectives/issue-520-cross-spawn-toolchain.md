# Cross-spawn toolchain security patch

Related to the [Ledger 9 release #520](https://github.com/midnightntwrk/midnight-did/issues/520).
The workspace used cross-spawn 7.0.6 under ESLint. The patched 7.1.2 keeps the
same dependency and engine ranges, and the scoped override changes only the
ESLint edge and cross-spawn lock entry. No published DID runtime package lists
this dependency.

Lockfile resolution rejected the exact patch at first because it was younger
than seven days. The temporary version-specific exception is documented in
[trust policy exceptions](../trust-policy-exceptions.md). Frozen installation,
workspace audit, repository policy tests, API lint, and docs validation passed.
The existing lint warnings were unchanged.

Verify the exact hosted checks and remove the exception after its documented
maturity date. Carry the reviewed fix into the stable `main` promotion.
