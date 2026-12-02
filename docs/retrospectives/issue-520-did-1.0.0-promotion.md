# DID 1.0.0 release promotion

Related to [Ledger 9 migration #520](https://github.com/midnightntwrk/midnight-did/issues/520).

## Previous promotion

The initial promotion used the DID RC3 source at `008a8aba`. PR #543
refreshed it to `develop` at `fc421590` with dependency, workflow, ORAS
recovery, and compatibility documentation updates. That promotion carried
the tested Ledger 9 source and protected `@midnightntwrk` publishing job
onto the existing `main` history.

The RC3 publication was verified against all five npm tarballs and the
12-circuit ZK bundle. Deploy and update passed with the published inputs.
The stable rehearsal on the refreshed source installed all five version
`1.0.0` tarballs in a clean consumer. All 36 prover, verifier, and ZKIR file
digests matched the published RC3 artifacts.

Complete exact-head CI and review before merging. Arrange independent
approval for the `npm-publish-stable` environment after dispatching the final
release from `main`.

## RC4 promotion refresh

The final promotion starts from the reviewed `main` history and applies the
source tree at `develop` commit `4fb86d6305c38845c22b9cc1e2eff4c8bb011d9a`.
The two branches had diverged through earlier promotions. A tree comparison
against the RC4 commit limits the additional differences to the release notes
and this record.

The [RC4 publication](https://github.com/midnightntwrk/midnight-did/actions/runs/46788780741)
verified five public npm tarballs in the new scope, matching GitHub Release
and GHCR bundles, and SLSA provenance from the expected source. The readback
loaded all 12 circuits through the published artifact provider. The
[published-input standalone check](https://github.com/midnightntwrk/midnight-did/actions/runs/46878879798)
passed deployment and update with those public inputs.

Default-branch scans still report the minimatch versions in the old lockfile.
The RC4 source resolves 11.0.8 on the affected paths. Recheck the promotion
head and the merged release commit to tie the security result to each source.

The [Ledger 9 migration issue](https://github.com/midnightntwrk/midnight-did/issues/520)
tracks stable publication, immutable registry and artifact readback, and the
downstream stable package upgrades.
