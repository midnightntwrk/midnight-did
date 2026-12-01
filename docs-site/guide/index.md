# Guide

Midnight DID lets an application publish DID method state to a Midnight smart
contract, resolve that state into a W3C DID Document, and use the published keys
for authentication, credentials, services, and Midnight-native SchnorrJubjub
verification.

```mermaid
flowchart LR
  Create["Create DID contract"]
  Add["Add keys and services"]
  Resolve["Resolve DID Document"]
  Use["Use keys in app flows"]

  Create --> Add --> Resolve --> Use
```

## Choose Your Path

| Goal | Start here |
| --- | --- |
| Try the main flow in a standalone environment | [Quickstart](/guide/quickstart) |
| Choose network endpoint defaults | [Network Endpoints](/guide/network-endpoints) |
| Bootstrap an issuer DID with real Ed25519 and SchnorrJubjub keys | [API Examples](/packages/api-examples#bootstrap-an-issuer-did) |
| Understand supported keys and signing paths | [Key Model](/guide/key-model) |
| Install the Ledger 9 packages or migrate existing DIDs | [Migrating to 1.0](/guide/migrating-to-1.0) |
| Migrate Jubjub JWK consumers from 0.6 to 0.7 | [Migrating to 0.7](/guide/migrating-to-0.7) |
| Learn the DID method rules | [DID Method](/spec/midnight-method) |
| Work on Compact circuits | [Compact Contract Surface](/compact/) |
| Pick the right TypeScript package | [Libs](/packages/) |
| Contribute to this repository | [Development](/development/) |

## What Lives Here

This repository owns the DID method implementation:

- Compact DID contract and generated runtime package.
- TypeScript domain validation and DID Document normalization.
- Ledger-to-domain mapping and in-process resolver helpers.
- API helpers for DID contract lifecycle and updates.

Deployable resolver services, DID manager UI/backend, reusable secret storage,
and local key-custody workflows live in
[`midnight-did-resolver`](https://github.com/midnightntwrk/midnight-did-resolver).
VC/VP protocol work lives in
[`midnight-verifiable-credentials`](https://github.com/midnightntwrk/midnight-verifiable-credentials).

## Security Note

Controller-gated DID updates use wallet-local Jubjub Schnorr signatures over a
domain-separated digest containing the DID contract id, current version,
operation name, and operation arguments. A delegated proof server receives
signature material, not the controller secret.
See [Key Model](/guide/key-model#controller-authorization-signature-model), the [DID Method security considerations](/spec/midnight-method#8-security-considerations), and the repository [`SECURITY.md`](https://github.com/midnightntwrk/midnight-did/blob/main/SECURITY.md) for the current trust boundary and threat model.
