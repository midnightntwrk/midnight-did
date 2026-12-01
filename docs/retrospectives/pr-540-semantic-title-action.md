# Semantic pull request action update

Related to [PR #540](https://github.com/midnightntwrk/midnight-did/pull/540)
and [CI maintenance #442](https://github.com/midnightntwrk/midnight-did/issues/442).

The action update pins v6.1.3, which fixes anchoring of the accepted title
patterns. The immutable SHA was verified against the upstream release tag.
The annotation now names the same exact release instead of a moving major
tag, resolving the automated review finding. The workflow's permission
declarations and accepted title patterns are unchanged.

The branch was refreshed after #514 merged. Track current CI and review in
#540. Future Dependabot updates should advance the SHA and tag annotation
together.
