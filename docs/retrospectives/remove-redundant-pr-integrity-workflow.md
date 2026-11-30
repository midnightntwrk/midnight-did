# Commit checks for GitHub branch refreshes

Related: [CI simplification issue #442](https://github.com/midnightntwrk/midnight-did/issues/442).

GitHub's **Update branch** action added a verified merge commit to PR #511.
GitHub's required DCO check passed, while the independent workflow rejected the
same merge commit for lacking a terminal sign-off. A local Git merge tree
calculation matched the web-generated commit's tree.

The native GitHub signature requirement and DCO check are enabled on both
`main` and `develop`. Removing the duplicate workflow keeps those checks as
the gate for web merges. The DCO app applies its own merge-commit and bot
rules, and GitHub accepts more signature types than the standalone verifier.
Retain that verifier for diagnosis and continue signing and signing off
commits authored or rewritten by maintainers.
Follow up under #442 if a repository rules change makes either native check
optional.
