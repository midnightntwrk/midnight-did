# DID 1.0.0 dependency polish

[Ledger 9 rollout #520](https://github.com/midnightntwrk/midnight-did/issues/520)

Dependabot proposed the Midnight JS runtime family, TypeScript ESLint, and
semantic PR title action updates separately. The Midnight JS PR failed docs
validation because the candidate 1.0.0 baseline still pinned 5.0.1. Dependabot
refreshed the proposed runtime from 5.0.2 to 5.0.3 during review. The newer
patch cleared the seven-day release-age policy. The consolidation updates
the candidate baseline and generates the published compatibility table. The
historical RC3 entry retains 5.0.1. Review also caught an unsupported GraphQL
17 peer pairing. Taking the bot's graphql-tag 2.12.7 lockfile resolution
restores declared compatibility.

The TypeScript ESLint upgrade replaces the parent of a scoped minimatch
override. Moving the override to the new parser family preserves the patched
11.0.8 resolution alongside the existing glob and TypeDoc resolutions from
#556. A frozen pnpm install and dependency audit passed on the combined tree.

The Ledger 9 rollout in #520 tracks the subsequent RC validation with the new
Midnight JS family. It includes running the API integration pipeline and
verifying the published packages and proving artifacts with downstream consumers.
