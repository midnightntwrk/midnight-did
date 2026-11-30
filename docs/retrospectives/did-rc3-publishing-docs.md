# DID RC3 publishing documentation

Related to [release and repository maintenance #442](https://github.com/midnightntwrk/midnight-did/issues/442).

The Ledger 9 release-note source still named the previous npm environment,
and the contributor guide described the earlier five-minute registry deadline.
The release workflow now uses the dedicated npm-publish-stable environment
and the publisher allows fifteen minutes per package after an accepted write.
The runbook now describes how to verify the exact deployment branch rules
before dispatch. This change leaves the workflow and protected settings
untouched.

Check the reviewed changelog section and verify the exact release environment
before dispatching the RC. Track operator evidence in the release run.
