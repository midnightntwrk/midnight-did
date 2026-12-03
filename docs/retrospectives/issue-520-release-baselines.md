# DID package scopes in release documentation

The migration tracked in [issue #520](https://github.com/midnightntwrk/midnight-did/issues/520)
changed the scope of the current workspaces. The compatibility generator used
those current names for every release, which gave all fifteen historical
package coordinates a scope where those versions never shipped. The README
release badge also hardcoded 0.6.0 after GitHub made 0.7.0 the latest stable
release.

The historical rows now use their recorded npm scopes. The package names were
checked against npm and the GitHub Release tarballs for 0.5.0, 0.6.0, and 0.7.0.
The new RC3 row uses the source and artifact set verified in the
[publication run](https://github.com/midnightntwrk/midnight-did/actions/runs/46436906219)
and the [published-input standalone smoke](https://github.com/midnightntwrk/midnight-did/actions/runs/46623034379).
The planned stable 1.0.0 row continues to check the current workspace pins.

Record the final 1.0.0 tag, package and ZK evidence in the matrix after stable
publication and readback. Track promotion in
[PR #543](https://github.com/midnightntwrk/midnight-did/pull/543).

The draft gate caught a gap for later historical and prerelease rows. A
missing or malformed npm package scope now stops generation, with regression
coverage on a historical release and RC3.

## Published 1.0.0 baseline

[Release v1.0.0](https://github.com/midnightntwrk/midnight-did/releases/tag/v1.0.0)
shipped from `main` at `1a8142ef572990c61235186f59d7820d74085501` on
2026-12-02. Release verification matched five npm tarballs, verified SLSA
provenance for the 24 release subjects, and matched the GHCR archive and
manifest to the GitHub Release. All 36 circuit file hashes matched RC4.

The [published-input standalone run](https://github.com/midnightntwrk/midnight-did/actions/runs/46899220184)
passed deploy and update with Node 24.22.3. An unauthenticated GHCR lookup
confirmed that the GitHub Release archive is the public download path.
The earlier candidate wording and missing release coordinates made the
current matrix stale. The stable row and install guide now use verified
publication evidence. Keep candidate and historical rows on their recorded
package and runtime versions for future updates tracked in #520.
