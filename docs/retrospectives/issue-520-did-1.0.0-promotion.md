# DID 1.0.0 release promotion

Related to [Ledger 9 migration #520](https://github.com/midnightntwrk/midnight-did/issues/520).

The reconciliation commit uses the exact `develop` tree at `008a8aba`, the
source of the RC3 workflow. `main` has divergent history and an older dual-scope
publisher. The promotion carries the tested Ledger 9 source and the protected
`@midnightntwrk` Trusted Publishing job forward while preserving the existing
`main` history. The 0.6 and 0.7 migration references remain available.

The RC3 workflow built the five npm tarballs and ZK bundle. The staged
checksums, all twelve circuits, and a fresh consumer import of all five
packages passed. GitHub requires an independent reviewer for the publication.

Verify the published RC3 packages and archive, the published consumer smoke,
and the downstream compatibility results before merging the promotion. Refresh
the exact-tree reconciliation if the release source changes. Use the protected
`main` workflow for the final release after exact-head CI and review.
