# Wallet SDK cohort refresh

Related to [PR #538](https://github.com/midnightntwrk/midnight-did/pull/538)
and [CI maintenance #442](https://github.com/midnightntwrk/midnight-did/issues/442).

The previous head passed build and API integration on GitHub, but the docs
generator rejected a wallet SDK baseline that still described the old pins.
The refreshed branch keeps Dependabot's coherent manifest and lock changes
and updates the candidate wallet SDK row from the same manifest reader that
validates it. Ledger 9, the Midnight JS family and historical baselines are
unchanged.

Verify frozen installation and docs validation after refresh. Use #538 for
the fresh hosted integration run and routed review before merging.
