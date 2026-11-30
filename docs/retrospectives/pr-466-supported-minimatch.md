# TypeScript ESLint's supported minimatch range

Related to [CI and policy maintenance #442](https://github.com/midnightntwrk/midnight-did/issues/442)
and [development tooling PR #466](https://github.com/midnightntwrk/midnight-did/pull/466).

The protobufjs patch from [Dependabot PR #529](https://github.com/midnightntwrk/midnight-did/pull/529)
belongs to the API development tooling and is included here. The other
direct upgrades in that group are covered by #466 and the docs update #511.

The tooling refresh moves TypeScript ESLint to 8.73.0. That release declares
`minimatch ^11.0.1`, making the override for the previous parent redundant.
The refreshed lockfile keeps the same selected versions. The regression
checks now allow the parser to use its supported range while retaining the
exact existing checks for TypeDoc, glob, and legacy matcher lines.

The frozen install, all 27 parent compatibility tests, and the harness
contract suite passed. Follow up under #442 if another parent upgrade
no longer needs its temporary override.

The Ledger 9 update in #536 changed the same manifest and lockfile. Resolving
against that baseline and regenerating the lockfile preserved Ledger 1.0.2,
on-chain runtime 4.0.2, and the fetch provider 5.0.1. The KaTeX override now
matches the Mermaid 12.3.0 parent in #511 and stays within its declared range.
Frozen installation, parent compatibility, repository policy, and docs
validation passed after the refresh.

GitHub still ran the retired integrity workflow from the default branch.
The workflow was disabled after confirming native DCO and verified-signature
protection on both branches. Track fresh CI and routed review on #466.
