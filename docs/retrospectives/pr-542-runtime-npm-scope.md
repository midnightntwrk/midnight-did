# Runtime npm scope cleanup

Related to [Ledger 9 migration #520](https://github.com/midnightntwrk/midnight-did/issues/520).

The npm registry had same-version replacements for the pinned Midnight JS and
Wallet SDK packages. A frozen install, docs validation, and focused tests passed
with the existing trust defaults. The regenerated lockfile kept one Ledger 9
and one on-chain runtime v4 and converged on GraphQL 17.1.0.

The standalone smoke installed the new contract name but looked for assets at
the old name. It now resolves the install path from the package catalog. The
compatibility generator distinguishes the candidate scope from released cohorts
and retains published package names in the historical rows.

Compact Runtime, Compact JS, Platform JS, and the transitive on-chain runtime
v3 still use legacy coordinates. Track upstream-compatible replacements in
#520, and verify the isolated npm consumer and indexer integration before using
this graph for a release.
