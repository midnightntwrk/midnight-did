# DID 1.1.0 foundation

The 1.1.0 audit selected block-pinned DID resolution (#245), conformance
documentation checks (#493), and the affected minimatch updates (#397).
The SDK can use a finalized hash supplied by the caller and still relies on
the configured indexer for the returned state. Indexer lag and retention
depend on the operator.

The repository verifier, documentation build and visual checks, and 108
conformance tests passed. A focused Ledger 9 deployment test resolved the
DID at its deployment block and observed its absence at the preceding block.
All 36 rebuilt proving, verification, and ZKIR files matched the signed
1.0.0 manifest by SHA-256.

Docker exhausted its default address pools during the first local startup.
An explicit loopback-only Compose configuration with a free subnet allowed
the isolated test to start. The repository verifier's cleanup hook then
stopped a concurrent attempt. Running the live test separately passed.
Audit cleanup ownership under #442 before using these lanes concurrently.

Before stable promotion, review the legacy authorization finding in #241
and run the RC through downstream Resolver and VC smoke tests, followed by
Trust Registry and Passport compatibility checks. The native signature and
CMA rollout remains tracked in #567.
