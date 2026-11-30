# pnpm toolchain refresh

Related to [PR #537](https://github.com/midnightntwrk/midnight-did/pull/537)
and [repository policy maintenance #442](https://github.com/midnightntwrk/midnight-did/issues/442).

Renovate's grouped overrides did not match the retained lockfile, so
frozen installation failed. This refresh takes the mature pnpm 10.34.9
update with consistent pins in the root manifest, the current docs
baseline, and the W3C external conformance toolchain. The existing
dependency lockfile and release-age and trust policies are retained.

Track the remaining updates in #442. The proposed brace-expansion and
fast-copy versions still need to meet the minimum release age. The glob
and minimatch parent overrides need separate review and tests. The
proposed KaTeX version falls outside Mermaid's supported range. PR #466
carries protobufjs and the corrected override for the active Mermaid
parent.
