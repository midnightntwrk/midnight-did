# DID 1.0 installation documentation

Related to [Ledger 9 migration #520](https://github.com/midnightntwrk/midnight-did/issues/520).

The Ledger 9 quickstart and package index sent consumers to the 0.6 adoption
guide. The 1.0 migration guide still listed the earlier Wallet SDK pins. The
consumer entry points now lead to the Ledger 9 install path, and the Wallet SDK
versions match the reviewed compatibility matrix.

The install instructions take a published package version from the matrix and
use that same version to retrieve the verified ZK bundle. Update the stable
matrix entry only after npm and artifact readback and the published-input smoke
pass. Keep the 0.6 and 0.7 guides available for their respective releases.

The method specification also contained an unqualified conformance claim.
Removed that wording and covered it in the documentation validation suite as
part of [#493](https://github.com/midnightntwrk/midnight-did/issues/493).
