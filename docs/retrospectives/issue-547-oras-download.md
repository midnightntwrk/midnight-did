# ORAS release download retries

The [DID RC3 first attempt](https://github.com/midnightntwrk/midnight-did/actions/runs/46436906219/attempts/1)
published and smoke-tested the npm packages. The ORAS installer then exited
on HTTP 618 before the non-npm job reached its 45-minute timeout. A retry of
the failed jobs passed the ORAS step and published the prerelease.

[Issue #547](https://github.com/midnightntwrk/midnight-did/issues/547) tracks
bounded retries for both ORAS downloads and the 60-minute job timeout.
Installer checks exercised a single HTTP 618 on each asset, a persistent
HTTP 618, and a checksum mismatch. The allowed release refs, package
publisher and checksum verification retain their existing behavior.
