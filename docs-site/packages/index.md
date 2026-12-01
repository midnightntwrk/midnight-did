# Libs

Use these packages when integrating or extending the Midnight DID reference
implementation. Follow the [1.0 installation
guide](/guide/migrating-to-1.0#install-the-packages-and-matching-zk-bundle) for
the published packages and matching ZK bundle. See the [compatibility
matrix](/guide/compatibility) for tested toolchain and runtime versions.

| Package                                       | Use when                                                        | Responsibility                                                    |
| --------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------- |
| `@midnightntwrk/midnight-did-api`            | You need wallet/provider setup and DID lifecycle operations.    | High-level runtime facade over contract calls and resolution.     |
| `@midnightntwrk/midnight-did`                | You already have ledger state and need a DID Resolution Result. | Ledger-to-domain mapping and in-process resolver helpers.         |
| `@midnightntwrk/midnight-did-domain`         | You need runtime-agnostic DID validation and canonicalization.  | DID schemas, method ids, DID URL normalization, and domain types. |
| `@midnightntwrk/midnight-did-contract`       | You need Compact runtime artifacts or generated contract types. | Compact DID contract and generated runtime package.               |
| `@midnightntwrk/midnight-did-jubjub-schnorr` | You need Midnight-native SchnorrJubjub signing helpers.         | Shared Jubjub Schnorr transcript and signing helpers.             |

Secret storage moved to
[`midnight-did-resolver`](https://github.com/midnightntwrk/midnight-did-resolver)
because it is service/runtime key-custody infrastructure, not DID method state.

See the [API Reference](/api/) for the main exported API surface.
