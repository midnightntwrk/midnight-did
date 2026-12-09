# AGENT

This file is the authoritative repository constitution for branch roles, worktree discipline, validation, review, commit integrity, and package boundaries. Bundled Codex/Claude skills link here and must not redefine these invariants.

Engineering guide for agents and engineers working in `midnight-did`.

This repository can be cloned independently.

## Purpose

`midnight-did` is the reference implementation of the `did:midnight` method. It owns the DID Compact contract, shared JubJub Schnorr helpers, DID document/domain model, ledger-to-domain mapping, and TypeScript API orchestration.

Resolver services, DID manager service/UI, and reusable secret storage live in `midnight-did-resolver`. VC/VP packages and use cases live in `midnight-verifiable-credentials`. Do not add those components back into this repository.

## Quick Start

Prerequisites:

- Nix with flakes enabled
- Docker for API integration tests

Standalone setup:

```bash
nix develop
```

Then run repository setup from inside the Nix shell:

```bash
pnpm install
compact update 0.36.0
```

The Nix development shell is the expected local environment. It provides the
repository baseline for Node.js, pnpm, the Compact toolchain, the pinned Pi
CLI, supporting CLI dependencies, and the Chromium executable used by docs
visual checks. The project-local Pi settings provide the pinned dev-loop,
subagent, and agent-peer-review packages; `nix develop` provisions them before
using Pi. When changing tool versions or environment dependencies, update
`flake.nix` / `flake.lock` and the setup documentation in the same PR.

Fast validation:

```bash
./run.sh --light --strict
```

For docs-site or Nix/browser changes, also run from `nix develop`:

```bash
pnpm run docs:build
pnpm run docs:visual
```

Current baseline: this repository is pnpm/Turbo-native and long-running API
integration remains opt-in through the full runner.

Full validation:

```bash
PROOF_SERVER_IMAGE=proof-server-bootstrap:9.0.1 ./run.sh --strict
```

Prefer the bootstrapped proof-server image for local full validation when it is
available; it avoids most proof-server startup cost and keeps feedback loops
shorter.

## Midnight MCP Configuration

For Codex or another MCP-capable client, configure the Midnight MCP server at user level. Do not commit personal MCP config or tokens.

```toml
[mcp_servers.midnight]
command = "pnpm"
args = ["dlx", "midnight-mcp@latest"]
```

Use it to inspect Compact entry points, generated `src/managed` outputs, TypeScript exports, and package wiring. Always confirm changes with local scripts and tests.

## Package Map

| Path                      | Package                                       | Responsibility                                                                                        |
| ------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `packages/contract`       | `@midnightntwrk/midnight-did-contract`       | Compact contract for on-ledger DID state and circuit rules.                                           |
| `packages/jubjub-schnorr` | `@midnightntwrk/midnight-did-jubjub-schnorr` | Shared Compact/TS JubJub Schnorr transcript, digest, signature, and verification helpers.             |
| `packages/domain`         | `@midnightntwrk/midnight-did-domain`         | DID document schemas, validation, canonicalization, field encoding, and method-specific domain types. |
| `packages/did`            | `@midnightntwrk/midnight-did`                | Ledger-to-domain mapping, DID resolution helpers, and method-specific conversion logic.               |
| `packages/api`            | `@midnightntwrk/midnight-did-api`            | Runtime orchestration for wallets, providers, contracts, network profiles, and DID operations.        |
| `docs-site`               | `docs-site`                                   | VitePress documentation site for DID-owned packages and specifications.                               |

## Architecture Boundaries

Core dependency direction:

```text
contract -> generated runtime artifacts
jubjub-schnorr -> shared Compact/TS Schnorr implementation
domain -> DID document and method data model
did -> domain + contract mapping and resolver helpers
api -> did/domain/contract + wallet/provider/runtime orchestration
```

Rules:

- Keep DID method semantics in `packages/contract`, `packages/domain`, `packages/did`, and `packages/api`.
- Keep resolver service, manager service, and local secret custody in `midnight-did-resolver`.
- Keep VC/VP semantics in `midnight-verifiable-credentials`.
- Keep Passport/product flows in examples/product repos.
- Keep `jubjub-schnorr` as the single source of truth for JubJub Schnorr transcript logic.
- Keep `.codex/skills/midnight-identity/SKILL.md` and
  `.claude/skills/midnight-identity/SKILL.md` synchronized when editing either
  bundled agent skill.
- Keep repository guidance public-safe: do not add private tracker, private
  infrastructure, internal repository paths, or local-machine paths to committed
  docs, skills, scripts, or PR templates.

Current key-storage model:

- Ed25519, X25519, P-256, secp256k1, BLS12381G1, and BLS12381G2 `publicKeyJwk` material is stored as opaque canonical strings in `verificationMethods`.
- BLS12-381 JWK keys are OKP compressed public keys (`x` only): 48 bytes for G1 and 96 bytes for G2.
- `publicKeyMultibase` / `Multikey` is not a current ledger profile; add it through an explicit storage/API path if future W3C Data Integrity suites require it.
- SchnorrJubjub keys are stored as native `JubjubPoint` values in `schnorrJubjubVerificationMethods`.
- Resolver/API code merges both maps into DID Document `verificationMethod` output.
- Do not store the same key in both maps; relation sets share the normalized method-id namespace.
- `verifySchnorrJubjubDigestSignature` must stay ledger-bound by method id so verification uses the key currently stored in DID state.
- The DID method spec's trusted proof server appendix documents the current wallet-local controller signature model: proof servers receive authorization signatures and public operation inputs, not the controller secret.

## Compact and TypeScript Source Rules

Important source files:

- `packages/contract/src/did.compact`: DID contract source of truth.
- `packages/jubjub-schnorr/src/schnorr.compact`: shared Schnorr Compact module.
- `packages/jubjub-schnorr/src/jubjub-schnorr.compact`: managed-wrapper contract used for TS `pureCircuits`.
- `packages/jubjub-schnorr/src/signing.ts`: TypeScript signer/verifier helper source of truth.

Generated outputs:

- `src/managed/**`
- `dist/**`
- `*.tsbuildinfo`
- local runtime/test state such as `.midnight-db/`, `.midnight-test/`, and
  `midnight-level-db/`
- disposable historical top-level package/service shells created before the
  `packages/` layout

Generated outputs are build artifacts. Do not manually edit them. Use
`./run.sh clean-artifacts` when old root-level package or service shells remain
after refactors; in addition to the usual generated artifacts, the cleaner
deletes only disposable historical shells and preserves tracked or
non-disposable contents. When a historical shell is reported as tracked or
non-disposable, the cleaner preserves the whole shell, including generated
children such as `dist/`, so inspect and remove it manually if it is safe.

When changing Compact circuits:

1. Update the Compact source.
2. Run the package build that regenerates managed artifacts.
3. Run package tests that exercise the generated runtime.
4. Verify downstream imports still use package names rather than deep repository-relative source paths.

For shared Schnorr changes, run:

```bash
pnpm --filter ./packages/contract test
```

## PR review dispatch

Run every dev-loop, gate, and review command from an entered repository Nix
shell or prefix it with `nix develop --command`; do not inherit host `gh` for
these workflows.

Every PR workflow—dev-loop or standalone—must run
`scripts/review/request-pr-reviews.mjs` after PR creation and after every push.
The caller must supply the exact current head SHA. The helper validates that SHA
before and after routing, records only `requested`, and never claims review
completion. Local Claude/Agy review is advisory and runs only when explicitly
selected with `--local-agents`; it is not approval evidence.

Before dispatch, record the retrospective under `docs/retrospectives/` and
write its ignored completion checkpoint with:

```bash
node scripts/harness/complete-retrospective.mjs --record docs/retrospectives/<file>.md --repo midnightntwrk/midnight-did --issue <issue> --pr <n> --head-sha <full-sha>
```

After dispatch, run `scripts/review/audit-pr-feedback.mjs` against the same
full head SHA. The audit combines formal GitHub reviews, unresolved inline
threads, and structured `agentflow-pr-review` issue comments. Routed Pat
evidence is a deterministic external precondition from
`.github/review-policy.json`; an LLM persona must never impersonate it. Stale,
missing, empty, timed-out, findings, mixed, truncated, or head-raced evidence
fails closed. Green CI or dispatch success does not satisfy review acceptance.

The routed CLI uses the pinned project-local package installed by `nix develop`
and the user-owned `~/.agent-peer-review/config.json`. If configuration is
missing, initialize it through the pinned local CLI (never ambiguous `npx`):

```bash
node .pi/npm/node_modules/@input-output-hk/agent-review/dist/cli/index.js init --repo midnightntwrk/midnight-did
```

## Development Cycle

1. Use `origin/develop` as the normal feature integration base. `main` remains GitHub's default and the release branch. Release-promotion work targets `main`; existing PR work always uses the PR's authoritative actual base.
2. Create a focused branch, normally with `codex/` prefix, in a dedicated worktree rather than the main checkout.
3. Change the owning package and nearby docs/tests together.
4. Run a focused package lane.
5. Keep public behavior, package exports, documentation, and tests in the same
   PR when they describe one change.
6. Run `pnpm run verify` as the mandatory local source-change gate. It runs
   the core and API lanes through `./run.sh --light --strict`, then runs
   `./run.sh integration-report` and `pnpm run coverage:all`.
7. Run full `./run.sh --strict` for release-facing or integration-heavy changes.
8. Use clear conventional commit and PR titles, for example
   `fix: omit empty DID relations` or `docs: clarify release artifacts`.
9. Write PR descriptions that explain what changed, why it changed, how it was
   validated, and which issues are closed.
10. Keep the worktree clean before creating a draft PR; unrelated local edits
    must remain outside the branch.
11. Create PRs as drafts first and do not mark them ready until the draft gate
    and validation evidence are complete.
12. Commit with DCO and a GitHub-verifiable GPG or SSH signature for repository-facing work.

Commit form:

```bash
git commit -S --signoff -m "<type>: <subject>"
```

Before pushing, check commits you authored or rewrote for a valid
GitHub-verifiable GPG or SSH signature and a terminal `Signed-off-by` trailer.
GitHub branch protection enforces verified signatures and the required DCO
status on `main` and `develop`. GitHub's web **Update branch** action generates
its own signed merge commit and manages its merge eligibility through those
checks.

Use the local all-commit verifier to diagnose source commit signing and
sign-off problems. Its strict terminal-trailer check can flag GitHub-generated
branch refresh commits even when GitHub's required DCO status passes.

```bash
git log --show-signature --pretty=fuller origin/<actual-base>..HEAD
node scripts/review/verify-pr-commits.mjs --repo midnightntwrk/midnight-did --pr <n> --head-sha <full-sha>
```

Any amend, rebase, or force-push invalidates prior commit, validation, and review
evidence. Verify every rewritten commit, confirm old/new tree identity when the
rewrite is meant to be content-neutral, and retain `git range-diff` evidence
where histories are comparable.

## Dev-loop and retrospective discipline

The pinned dev-loop configuration is schema-validated. From an entered Nix
shell, run these checks before starting or resuming a loop and treat
configuration errors as blockers (otherwise use `nix develop --command` for
each command):

```bash
node .pi/npm/node_modules/dev-loops/cli/index.mjs doctor
node .pi/npm/node_modules/dev-loops/cli/index.mjs gates
node scripts/harness/diagnose.mjs
```

GitHub uses `main` as the release/default branch. Normal feature work integrates
through `develop`; release-promotion PRs target `main`; existing PRs always keep
their authoritative actual base. Pi/dev-loop sessions must start in the clean,
authoritative worktree so project-local settings match the code being changed.
The `.devloops` file contains only keys supported by the pinned package; command
validation, coverage policy, docs visual checks, and CI triage remain in this
file and the synchronized repository skills.

For every retrospective, record what worked, what failed, configuration drift,
process gaps, and one or more tracked follow-up actions. Do not treat a green
aggregate result as proof that critical modules, warnings, or runtime assets
were covered.

## pnpm and Turbo Notes

This repository uses pnpm 10 with a strict package layout and Turbo for package-level orchestration. Do not reintroduce `package-lock.json`, `npm ci`, or npm commands for package orchestration.

Practical rules from the 2026-05-26 migration:

- Run package-manager, Compact, and validation commands from the Nix
  development shell unless CI is executing the equivalent setup steps.
- In CI, run `corepack enable` before `actions/setup-node` uses `cache: pnpm`; otherwise setup-node cannot find pnpm.
- Every package that imports a tool or runtime helper must declare it directly. Strict pnpm does not let package-local ESLint configs or Vitest setup files rely on root hoisting. Examples: `globals` for package-local `eslint.config.mjs`, and `protobufjs`/`long` for `packages/api/vitest.setup.ts`.
- `packages/api` must directly declare runtime dependencies it imports or exposes through its TypeScript build, including Midnight SDK packages, `@midnight-ntwrk/compact-js`, and `rxjs`.
- Rollup's optional native package repair cannot assume `rollup/dist/native.js` is root-resolvable under pnpm. Treat a non-root-resolvable Rollup install as a skip unless the native optional package name is actually present in the error.
- After manifest changes, refresh with `pnpm install --lockfile-only`, verify with `pnpm install --frozen-lockfile`, then run the focused lane and `./run.sh --light --strict`.

## Runner Targets

Main runner:

```bash
./run.sh [target] [--light] [--strict] [--metrics] [--metrics-json <file>] [--skip-coverage]
```

Useful forms:

```bash
./run.sh targets
./run.sh --light --strict
./run.sh core --strict
./run.sh api --light --strict
./run.sh docs
./run.sh clean-artifacts
./run.sh artifact-status
./run.sh check-managed-artifacts
./run.sh integration-report
./run.sh integration-report-schema
./run.sh check-integration
```

Target catalog check:

```bash
pnpm run check:run-target-catalog
```

Lane scripts:

| Target          | Script          | Purpose                            |
| --------------- | --------------- | ---------------------------------- |
| `./run.sh core` | `./run-core.sh` | Core package lint/build/test path. |
| `./run.sh api`  | `./run-api.sh`  | DID API lane.                      |
| `./run.sh docs` | `./run-docs.sh` | Docs generation/build lane.        |

## NPM Scripts

Common root scripts:

```bash
pnpm run lint
pnpm run lint:core
pnpm run build:all
pnpm run typecheck:all
pnpm run test:all
pnpm run ci:core
pnpm run check:did-surface-discipline
pnpm run test:workspace-manifests
pnpm run check:workspace-manifests
pnpm run test:did-surface-discipline
pnpm run check:run-target-catalog
pnpm run test:integration-report
pnpm run check:managed-artifacts
pnpm run artifacts:status
pnpm run clean:artifacts
pnpm run report:integration
pnpm run report:integration:schema
pnpm run check:integration
pnpm run artifacts:pack
```

Package examples:

```bash
pnpm --filter ./packages/contract build
pnpm --filter ./packages/contract test:ci
pnpm --filter ./packages/domain build
pnpm --filter ./packages/domain test:ci
pnpm --filter ./packages/did build
pnpm --filter ./packages/did test:ci
pnpm --filter ./packages/api build
pnpm --filter ./packages/api test:ci
pnpm --filter ./packages/api typecheck:examples
```

## Services and Manual Testing

Start docs:

```bash
./start-docs.sh
```

Resolver and manager service manual testing moved to `midnight-did-resolver`.

## Packaging and Distribution

Pack unpublished DID packages into a stable local artifact directory:

```bash
pnpm run artifacts:pack
```

Refresh a downstream repo or vendor directory:

```bash
./upgrade-libs.sh --destination /path/to/downstream-repo
```

Packed packages:

- `@midnightntwrk/midnight-did-api`
- `@midnightntwrk/midnight-did-domain`
- `@midnightntwrk/midnight-did`
- `@midnightntwrk/midnight-did-jubjub-schnorr`
- `@midnightntwrk/midnight-did-contract`

The five DID packages are publishable to npmjs. Keep the repository root
package and `docs-site` private, and keep package `publishConfig.registry`
pointing at `https://registry.npmjs.org/` with `publishConfig.access: "public"`.
Publication order is owned by `scripts/did-workspace-catalog.mjs
--publish-workspaces`.

npmjs package publication uses npm Trusted Publishing (GitHub Actions OIDC)
with npm CLI `>=11.5.1`; no npm publication secret is required. Configure one
npmjs Trusted Publisher for each of the five packages with organization
`midnightntwrk`, repository `midnight-did`, workflow `publish.yml`, and GitHub
environment `npm-publish-stable`. Build, dependency installation, packing, signing,
and GHCR publication stay outside that environment; only the minimal npm job
has its OIDC subject. That job sparsely checks out immutable publisher scripts,
downloads the package artifact by ID, verifies producer and inventory digests,
and installs no dependencies or lifecycle hooks. The normal workflow rejects
alternate credentials, runtime injection, and registry redirects, rechecks the
npm minimum at the publication boundary, publishes prepacked tarballs with a
narrowly allowlisted environment, disabled lifecycle scripts, provenance, and
public access, and never runs
npm access or dist-tag mutations. After a successful `npm publish`, exact-version
metadata and the requested dist-tag are allowed up to fifteen minutes per package to converge,
with read-only checks every 30 seconds; the mutation itself is never retried and
the next dependent package remains blocked until immutable payload and tag
verification succeeds. Existing exact versions are recoverable only when their
immutable payload and requested tag already match; tag/access repair belongs to
a separately authorized npm-administration process.

The release workflow is on-demand only: pushes and merges never start
publication. Manual `workflow_dispatch` runs may publish snapshot versions only
from the exact ref `refs/heads/develop`, RC versions from `refs/heads/main`,
`refs/heads/develop`, or top-level `refs/heads/milestone-<nonempty>` branch refs
(with no `/` in the suffix), and final releases only from `refs/heads/main`.
Tags, bare `milestone-`, lookalikes, and nested milestone refs are ineligible.
Before any milestone RC dispatch, an environment administrator must attest that
`npm-publish-stable` permits the selected branch without weakening required reviewers;
source eligibility alone does not grant environment access. See
`docs-site/development/publishing.md` for the external prerequisites.
ZK artifacts are
distributed as a separate validated archive with the provider layout
`keys/*.prover`, `keys/*.verifier`, and `zkir/*.bzkir`; do not rely on package
consumers to discover proving keys by walking arbitrary generated directories.
Publish CI smoke-tests the exact package version from npmjs and fetches
pulled/downloaded ZK bundles through `FetchZkConfigProvider`. RC and final GitHub
Release bodies are extracted before the privileged boundary from exactly one
reviewed Keep-a-Changelog section matching the stable base version. The body is
canonical raw UTF-8 with LF line endings and exactly one terminal newline;
reruns do not normalize CRLF. Initial creation accepts only that generated notes
file; reruns require byte-identical body content and the exact canonical asset
multiset, including exactly one `multiple.intoto.jsonl`, and never edit or
upload into an existing release. Creation is allowed only after an exact bounded
`release not found` result; ambiguous provider failures stop. Generated
provenance is cryptographically and semantically verified before creation.
Reuse downloads and verifies the canonical provenance before any remote package
or archive is parsed. Both paths bind the commit-pinned SLSA reusable-workflow
identity, GitHub OIDC issuer, exact source SHA/ref, workflow inputs, resolved
tag target, material, and every non-provenance subject, then reverify the
downloaded byte set before parsing it. After a partial release, rerun the same
channel, base version, and RC index from the exact original source SHA and ref:
reruns skip npm packages only when the exact immutable payload and
requested dist-tag already match, then publish the still-absent packages in
dependency order. Do not create a replacement version, mutate an existing
release, or repair tags through the normal workflow.

GHCR publication uses ORAS because the ZK bundle is a generic OCI artifact
rather than a container image or npm package. The publish workflow installs the
configured `ORAS_VERSION`, verifies the ORAS release checksum, pushes the
archive/manifest to GHCR, pulls it back, and validates the pulled bundle.
Local ORAS is needed only for manual GHCR artifact testing. The reusable SLSA
workflow remains pinned to an exact commit and must set
`compile-generator: true`: its release-binary mode accepts only a tag ref, while
repository policy forbids replacing the immutable action pin with a movable tag.

The API package exports `MIDNIGHT_DID_API_VERSION` and
`createMidnightDidZkArtifactLocations()` so downstream services can derive the
matching GHCR reference or GitHub Release asset URLs from the installed package
version. `scripts/prepare-release-version.mjs` must keep that embedded source
version aligned with package manifest rewrites during publish jobs.

Package consumers must use the published package surfaces and published ZK
artifact locations. Do not restore cross-repository source imports, copied
`dist/` trees, or copied generated key directories as a dependency mechanism.

## CI Shape

GitHub Actions target `main` and `develop`.

Main jobs:

- `Core (Lint + Contract/Domain/DID)`: core package validation.
- `API pipeline`: API integration and example validation.
- `Build, Lint, Test, and Coverage`: aggregate CI gate for `core` and `api`.
- `Build Docs Site`: docs-site build.
- `Deploy Docs Site`: GitHub Pages deployment from `develop` pushes only.
- `Scan / build`: security scanning.
- `Check PR`: semantic PR title and non-empty PR body checks.

## Docs

Docs entry points:

- `README.md`: repository overview and command matrix.
- `docs-site/guide/local-development.md`: local development guide.
- `docs-site/guide/github-pages.md`: GitHub Pages publishing guide.
- `docs-site/guide/testing-strategy.md`: testing strategy.
- `docs-site/guide/did-surface-change-discipline.md`: discipline for DID surface changes.
- `w3c-spec/midnight-method.md`: canonical method specification.
- `w3c-spec/midnight-did-traits.md`: canonical method traits matrix.
- `docs-site/spec/index.md`: docs-site index for generated specification pages.

The VitePress specification pages under `docs-site/spec/` are generated from
`w3c-spec/` during docs preparation and are intentionally not committed.

Update docs and the method specification when changing public APIs, contract
behavior, package distribution, runner behavior, output shapes, key handling,
or DID method semantics. Keep generated docs as build outputs unless the owning
documentation file is intentionally tracked.

## Cross-Repository Boundaries

Use `midnight-did-resolver` for resolver service, DID manager, secret storage, service docs, and service runtime scripts.
Use `midnight-verifiable-credentials` for VC/VP packages, credential families, university BDD, status/revocation, and standalone VC integration.
Use `midnight-trust-registry` for trust-registry and governance integration work.

When a DID package change is needed downstream, land it in DID first, pack artifacts, then consume tarballs downstream.

## Troubleshooting

The API integration launcher logs its Compose project and file. To clean up
an abandoned run you own, pass that project and its Compose file. Omit the
file argument for the default `packages/api/standalone.yml`.

```bash
./scripts/cleanup-test-infra.sh PROJECT COMPOSE_FILE
```

Common fixes:

- `EADDRINUSE`: identify the conflicting process or Compose project and
  coordinate with its owner before stopping it.
- Slow proof server startup: use `PROOF_SERVER_IMAGE=proof-server-bootstrap:9.0.1` if available.
