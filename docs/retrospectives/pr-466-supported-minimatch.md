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
