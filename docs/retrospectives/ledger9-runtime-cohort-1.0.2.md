# Ledger9 patch upgrade and WASM package identity

Related: [issue #520](https://github.com/midnightntwrk/midnight-did/issues/520)
and [Dependabot PR #533](https://github.com/midnightntwrk/midnight-did/pull/533).

The bot's Ledger9 change left Midnight JS Protocol 5.0.0 at its exact
Ledger 1.0.0 pin while other packages resolved Ledger 1.0.2. GitHub's API
integration run failed when WASM transcript partitioning received objects
created by the other package instance. The docs build separately caught an
outdated compatibility baseline.

Use the Midnight JS 5.0.1 release and its matching Compact JS 3.0.2 and
Ledger 1.0.2. Align the workspace's Compact runtime dependency with the
on-chain runtime at 4.0.2. The lockfile check catches a second WASM
version before the integration job. The compatibility page now comes
from the updated candidate data, and the replacement releases have
satisfied the standard release age policy.

The frozen install, Node import, browser bundle, and package contents
checks passed. In the isolated standalone API suite, DID deployment and
controller rotation both passed. The first attempt ran out of Docker's
default subnet pool before it reached the tests. The retry used an explicit
subnet for its disposable project. Hosted API integration covers the full
suite. Review future Ledger9 patch updates together with their Midnight JS
and Compact JS versions under #520.
