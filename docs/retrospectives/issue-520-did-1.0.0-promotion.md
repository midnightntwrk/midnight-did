# DID 1.0.0 release promotion

Related to [Ledger 9 migration #520](https://github.com/midnightntwrk/midnight-did/issues/520).

The initial promotion used the DID RC3 source at `008a8aba`. The promotion
now uses `develop` at `fc421590`, which includes the dependency, workflow,
ORAS recovery, and compatibility documentation updates. The promotion carries
forward the tested Ledger 9 source and the protected `@midnightntwrk` Trusted
Publishing job while preserving the existing `main` history. The 0.6 and 0.7
migration references remain available.

The RC3 publication was verified against all five npm tarballs and the
12-circuit ZK bundle. Deploy and update passed with the published inputs.
The stable rehearsal on the refreshed source installed all five version
`1.0.0` tarballs in a clean consumer. All 36 prover, verifier, and ZKIR file
digests matched the published RC3 artifacts.

Complete exact-head CI and review before merging. Arrange independent
approval for the `npm-publish-stable` environment after dispatching the final
release from `main`.
