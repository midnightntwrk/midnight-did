# Contributing

Thank you for contributing to `midnight-did`, the reference implementation of the `did:midnight` method.

This repository owns the DID Compact contract, shared Jubjub Schnorr helpers, DID document/domain model, ledger-to-domain mapping, and TypeScript API orchestration. Resolver services, DID manager service/UI, and reusable secret storage live in `midnight-did-resolver`; VC/VP packages and use cases live in `midnight-verifiable-credentials`.

## Getting Started

- **Check existing issues and PRs:** Before opening new work, search the issue tracker and pull requests for similar reports or proposals.
- **Read the project guidance:** Review `README.md` and `AGENT.md` for package boundaries, validation commands, and DID surface-change discipline.
- **Use the Nix development shell:** The supported local environment is `nix develop`, which provides Node.js, pnpm, Compact, and supporting tools.

## Submitting Issues

Use one of the templates in `.github/ISSUE_TEMPLATE/` when possible. A clear title, exact context, and concrete acceptance criteria help maintainers triage the issue.

Issue types:

- **Bug report:** Include versions, reproduction steps, actual behavior, and expected behavior.
- **Documentation improvement:** Link the affected documentation and describe the gap or suggested wording.
- **Feature request:** Explain the user need, expected benefit, alternatives considered, and any compatibility impact.

Please do not report suspected security vulnerabilities in public issues. Follow `SECURITY.md` and use GitHub private vulnerability reporting.

## Developer Certificate of Origin (DCO)

Sign off on each commit you author or rewrite to certify that you have the right to submit it under the project license. Add a `Signed-off-by` trailer with `git commit -s`. Use `-S` as well to add the verified commit signature required by this repository.

```
git commit -S -s -m "feat: your commit message"
```

This produces a commit message like:

```
feat: your commit message

Signed-off-by: Your Name <your@email.com>
```

By signing off, you agree to the [Developer Certificate of Origin (version 1.1)](https://developercertificate.org/).

If you have forgotten to sign off past commits in a PR, you can amend them:

```bash
# Amend the last commit
git commit --amend -S -s --no-edit

# Or rebase to sign off multiple commits (replace N with the number of commits)
git rebase --gpg-sign --signoff HEAD~N
```

The DCO GitHub App reports the required DCO check on every pull request. It evaluates GitHub-generated branch refresh merges and bot commits under its own rules.

### Automating sign-off

To avoid having to remember `-s` on every commit, install a `prepare-commit-msg` hook in your clone of this repo that appends the sign-off automatically:

```bash
cat > .git/hooks/prepare-commit-msg <<'EOF'
#!/bin/sh
NAME=$(git config user.name)
EMAIL=$(git config user.email)
grep -qs "^Signed-off-by: " "$1" || printf "\nSigned-off-by: %s <%s>\n" "$NAME" "$EMAIL" >> "$1"
EOF
chmod +x .git/hooks/prepare-commit-msg
```

After installing the hook, every `git commit` in this repo will include a `Signed-off-by` trailer automatically. Make sure your `user.name` and `user.email` are set correctly, since the hook certifies the DCO on your behalf for every commit.

## Code Contribution Process

- **Fork and branch:** Create a focused branch from `develop` unless a maintainer asks for a release or hotfix branch. When updating an existing PR, preserve its actual base.
- **Keep changes scoped:** Update the owning package and nearby docs/tests together.
- **Follow existing style:** Use the repository's TypeScript, Compact, linting, and formatting conventions.
- **Write tests:** Include unit tests, integration tests, or documented validation evidence appropriate to the change.
- **Use clear commits:** Prefer Conventional Commit style messages, for example `fix(api): handle invalid DID resolution`.
- **Sign and sign off your commits:** Use a GitHub-verifiable GPG or SSH signature and a terminal DCO trailer matching the author (`Signed-off-by: Name <email>`) on every commit you author or rewrite. GitHub's protected branches require a verified signature and a passing DCO status. That DCO status handles GitHub-generated branch refresh merges and bot commits under the DCO app's own rules.
- **Open a PR to the right branch:** Most PRs target `develop`; release-promotion PRs target `main`.
- **Respond to review:** Maintainers may request changes, additional tests, documentation updates, or downstream-impact notes.

Avoid force-pushing after review unless a maintainer asks for a rebase or history rewrite. A rewrite invalidates prior validation, signature, and review evidence: verify every rewritten commit, prove old/new tree identity for content-neutral rewrites, retain `git range-diff` output where applicable, rerun local/CI validation, and request fresh exact-head review.

## DID Surface Change Discipline

Run the surface guard before opening PRs that change public DID behavior:

```bash
pnpm run check:did-surface-discipline
```

Treat these as DID surface changes:

- Compact circuits, generated contract artifacts, or package export maps.
- Domain/API types or runtime behavior consumed by downstream applications.
- `./run.sh`, CI workflow, artifact packaging, or local tarball behavior.
- Documentation that defines how integrators consume the DID packages or services.

For these changes, update tests and documentation in the same PR. The PR template includes a DID Surface Checklist so reviewers can see which surface changed and how it was validated.

## Validation

For every source-changing PR, run the mandatory local gate:

```bash
nix develop --command pnpm run verify
```

This runs the core and API lanes in strict light mode, the integration report, and
`pnpm run coverage:all`, including protected API module thresholds.

For release-facing, contract/API, or integration-sensitive changes, run a broader gate such as:

```bash
nix develop --command ./run.sh --strict
nix develop --command ./run.sh check-integration
```

If you cannot run a required command locally, explain why in the PR body and include the closest successful focused validation.

## License Headers

All contributions must be compatible with the repository's Apache-2.0 license. New source files should use an SPDX header appropriate for the file type where practical, for example:

```text
// SPDX-License-Identifier: Apache-2.0
```

Do not add placeholder copyright holder text. If a generated or third-party file requires different licensing text, keep the required upstream notice and make the provenance clear.

## Support and Communication

For general Midnight questions, use the public community channels linked from the Midnight documentation and website. For repository-specific work, GitHub issues and pull requests are the authoritative coordination surface.

We appreciate your contributions.
