# DCO contribution guidance

Related to [PR #514](https://github.com/midnightntwrk/midnight-did/pull/514)
and [repository policy maintenance #442](https://github.com/midnightntwrk/midnight-did/issues/442).

The existing DCO App configuration was preserved during the refresh against
develop. The initial refresh passed native DCO and signature verification.
GitHub still dispatched the retired integrity workflow from the default
branch, where it flagged a prior GitHub-generated branch refresh merge.
The duplicate workflow was disabled with native protection in place.

The examples now add both the author sign-off and a verified signature.
The guidance describes the DCO App's treatment of generated merges and bot
commits. Use #514 to record fresh CI, code-owner review, and the existing
legal and SRE review gates.
