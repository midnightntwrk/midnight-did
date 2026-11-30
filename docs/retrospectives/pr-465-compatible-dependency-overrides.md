# Compatible dependency overrides

Related to [PR #465](https://github.com/midnightntwrk/midnight-did/pull/465)
and [repository policy maintenance #442](https://github.com/midnightntwrk/midnight-did/issues/442).

Renovate changed manifest overrides without updating the lockfile, so CI
failed during frozen installation. This refresh retains six mature overrides
for DOMPurify, Undici, gRPC, source-map-js, Vue, and Vue's shared package.
The regenerated lockfile passed frozen installation and the parent
compatibility and repository contract suites.

The proposed brace-expansion and fast-copy versions are below the seven-day
release-age floor. Track those through Renovate after they mature. The pnpm
pin coordinates the repository's conformance toolchain and needs a separate
update. Upgrading the archiver/TypeDoc matcher overrides needs its own
parent-range validation. The KaTeX 0.19 proposal exceeds Mermaid's supported
range. PR #466 carries the protobufjs update and the Mermaid override for
the current parent. Follow remaining changes in #442.
