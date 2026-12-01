# Migrating to 1.0

Midnight DID 1.0 targets **Ledger 9** and the Midnight JS 5 family. Existing
Ledger 8 DIDs require a replacement deployment under a new DID.

## Install the packages and matching ZK bundle

Choose a published 1.0 version from the [compatibility matrix](./compatibility.md).
In your consumer project, [configure the SDK resolution](#temporary-sdk-resolution-for-consumer-applications)
before installing. Set `DID_VERSION` to the chosen version and use it for all
DID packages and the ZK bundle.

```bash
: "${DID_VERSION:?Set DID_VERSION to a published 1.0 version}"
pnpm add --save-exact "@midnightntwrk/midnight-did-api@$DID_VERSION" \
  "@midnightntwrk/midnight-did-domain@$DID_VERSION" \
  "@midnightntwrk/midnight-did@$DID_VERSION" \
  "@midnightntwrk/midnight-did-jubjub-schnorr@$DID_VERSION" \
  "@midnightntwrk/midnight-did-contract@$DID_VERSION"
```

To prepare the ZK bundle, run the bootstrap in a separate process:

```bash
zk_config_path="$(
  DID_VERSION="$DID_VERSION" node --input-type=module <<'EOF'
import { downloadMidnightDidGithubReleaseZkArtifacts } from "@midnightntwrk/midnight-did-api";

const version = process.env.DID_VERSION;
const bundle = await downloadMidnightDidGithubReleaseZkArtifacts({
  version,
  outputDir: `.midnight-did-zk/${version}`,
});
console.log(bundle.zkConfigPath);
EOF
)" && export MIDNIGHT_DID_ZK_CONFIG_PATH="$zk_config_path"
```

The helper verifies the release checksum and each circuit file. Set
`MIDNIGHT_DID_ZK_CONFIG_PATH` before your application first imports the API.

## Compatibility cohort

The table shows the Ledger 9 runtime cohort. The
[compatibility matrix](./compatibility.md) records package versions, artifact
locations, and the evidence for each version.

| Component                            | 1.0 cohort                                                                  |
| ------------------------------------ | --------------------------------------------------------------------------- |
| Compact compiler                     | `0.36.0`                                                                    |
| `compact-runtime`                    | `0.21.0`                                                                    |
| `compact-js`                         | `3.0.2`                                                                     |
| Ledger package                       | `@midnightntwrk/ledger-v9@1.0.2`                                            |
| Midnight JS family                   | `5.0.1`                                                                     |
| Wallet SDK facade family             | facade `5.0.1`, hd `4.0.0`, shielded/unshielded/address-format `4.0.1`, dust `5.1.0` |
| Proof server                         | `9.0.1`                                                                     |
| Node / indexer (standalone topology) | `2.1.101` / `4.4.101`                                                       |

Compact `0.36.0` emits ZKIR v3 only. Recompiling the same Compact source
therefore produces **different verifier keys** from a Ledger8 deployment.
Artifacts are not interchangeable across the two toolchains.

### Temporary SDK resolution for consumer applications

**Repository-root overrides do not propagate when you install the DID
libraries.** The selected SDK includes `@midnight-ntwrk/platform-js@3.0.0`,
whose declared Effect-platform range does not include the security-fixed
`0.97.2`. Until a supported parent fix is adopted, an application needs an
explicit, temporary parent-scoped resolution in its own `package.json`.

Merge the applicable fields below with your existing application dependencies.
Keep `effect@3.22.5` and the SDK/runtime/wallet cohort above; do not replace the
SDK cohort or force unrelated Effect versions to silence an audit.

For pnpm:

```json
{
  "dependencies": {
    "effect": "3.22.5"
  },
  "pnpm": {
    "overrides": {
      "@midnight-ntwrk/platform-js@3.0.0>@effect/platform": "0.97.2"
    }
  }
}
```

For npm:

```json
{
  "dependencies": {
    "effect": "3.22.5"
  },
  "overrides": {
    "@midnight-ntwrk/platform-js@3.0.0": {
      "@effect/platform": "0.97.2"
    }
  }
}
```

Reinstall and inspect the application's actual lockfile: platform-js `3.0.0`
must resolve Effect-platform `0.97.2`, with compatible `effect@3.22.5`. Run the
application's audit and runtime/wallet tests against that graph. This is an
interim compatibility choice, not an automatic downstream fix, an audit
exemption, or a whole-application safety guarantee.

Remove the override after adopting an upstream-supported parent/cohort fix
that no longer needs this out-of-range resolution and passes application
validation. Reconsider it whenever the parent version changes; the selector
intentionally applies only to platform-js `3.0.0`. Detailed rationale and
removal obligations are retained in the repository's
`docs/security-compatibility-overrides.md`.

Do **not** copy the repository's TypeDoc, glob, lint or documentation-tooling
overrides into a runtime application as part of this SDK workaround. Manage
application tooling separately.

## Lifecycle-complete wallet backups

Current `MidnightWalletStateSnapshot` requires the opaque string
`transactionLifecycleState`. `serializeWalletState` saves the SDK lifecycle
service along with component state and separate shared history; both snapshot
entrypoints restore it using the SDK's resolved configuration and facade clock
before startup. This keeps live transaction records available to protect restored
NIGHT reservations when sync reaches tip.

Every supplied older snapshot without a nonempty lifecycle string is rejected
before initialization, **even if it appears settled**. This blanket incompatibility
is intentional: no history-based reconstruction, automatic conversion or silent
empty-lifecycle fallback is supported. Do not fabricate an empty store to make an
old backup pass. Fresh seed-only creation without a snapshot remains supported,
but is not a recovery procedure for missing lifecycle data. Preserve old backups
and use their matching software independently; this API cannot recover omitted
records. Corrupt or unknown SDK payloads fail before wallet start.

Protect snapshots as sensitive data and never log their contents. Keep the SDK
string exactly as emitted. Backup remains sequential, not atomic with concurrent
wallet activity; applications must coordinate it. Persistence does not guarantee
transaction inclusion or invent cancellation/rollback. Separate controller
private-state and secret backup obligations are unchanged. See
[Wallet snapshots](/api/#wallet-snapshots).

## Dust readiness uses indexed block time

`registerForDustGeneration(wallet, keystore, readinessOptions)` now requires a
third argument. Supply an indexed-block-time reader so SDK5 values Dust at the
chain time the wallet has indexed, not at wall-clock time:

```ts
import {
  createIndexerIndexedBlockTime,
  registerForDustGeneration,
} from "@midnightntwrk/midnight-did-api";

await registerForDustGeneration(wallet, unshieldedKeystore, {
  indexedBlockTime: createIndexerIndexedBlockTime(config.indexer),
  timeoutMs: 120_000,
});
```

The argument is part of the 1.0 breaking API. There is no implicit wall-clock or
existing-coin fallback: early genesis coins can have a zero initial Dust value
even when a wall-clock balance is positive. `timeoutMs`, `pollIntervalMs`, and
`signal` are optional bounded controls; readiness still requires a positive Dust
balance at the supplied indexed time.

## Existing Ledger8 DIDs: replacement deployment

There is no automatic in-place migration in this release.

1. Preserve any evidence you need from the old deployment independently. The
   1.0 API does not find or call a pre-Ledger9 contract through its Ledger8
   artifacts.
2. Deploy a new DID with the 1.0 artifacts and the new controller/recovery
   material.
3. Re-create the DID Document, services, aliases, verification methods, and
   relationships on the new DID.
4. Re-point resolvers, caches, credential bindings, and downstream references
   to the new DID.

The replacement has a **new DID identifier and contract address**. On-chain
state, `created`, `version`, `operationCount`, controller history, and recovery
authority are **not transferred automatically**. Do not assume continuity of
identifier, history, or signatures across the replacement.

Deploying at a replacement address requires controller-authorized creation of
the new state. It does not require modifying or re-keying the old contract.

## Contract Maintenance Authority

The on-chain Contract Maintenance Authority (CMA) and verifier-key refresh are
separate from this migration. Issue
[#244](https://github.com/midnightntwrk/midnight-did/issues/244) owns the
maintenance/export API and its custody model. Midnight DID 1.0 does not expose
`insertVerifierKey`, `removeVerifierKey`, `replaceAuthority`, or signing-key
export as part of this upgrade.

Losing the CMA signing key still removes future maintenance capability, but it
does not by itself deactivate the DID or prevent ordinary controller-authorized
operations. See the method specification for the current custody posture.

## Toolchain and validation

From a source checkout in the repository Nix shell, verify that the compiler
banner reports `0.36.0`. The shell already exports an immutable, pinned
`COMPACT_DIRECTORY`; do not update that toolchain or change the global manager
configuration from this recipe.

```bash
pnpm install --frozen-lockfile
compact compile --version
pnpm run verify
./run.sh --strict
pnpm run check:managed-artifacts
pnpm run packages-smoke-tests
pnpm run artifacts:pack
./run.sh check-integration
```

The Ledger9 integration gates use the standalone node, indexer, and proof-server
pins in `packages/api/standalone.yml`. Image availability alone is not evidence
that a topology is compatible; only the integration run is.

## Unsupported combinations

- Ledger8 DID artifacts or contracts operated through the 1.0 API.
- Compact `0.31`–`0.35` artifacts. The framework recognises only runtime `0.16`
  (Ledger8) and `0.21` (Ledger9); the 1.0 DID API is Ledger9-only.
- Operating a Ledger8 public API/contract path alongside Ledger9. SDK5 and
  `compact-js@3` may retain internal transitive Ledger8 packages in the same
  install; those copies are implementation details, not a supported Ledger8
  operation path. Do not mix objects or WASM from different ledger runtimes.
- Assuming that a recompiled 1.0 artifact set fits a contract deployed with
  earlier verifier keys.

## Deployments created with earlier 1.0 candidates

The Jubjub validation update changes the DID verifier keys. For a DID deployed
with earlier 1.0 candidate artifacts, use the matching packages and ZK bundle
when inspecting the previous deployment. Deploy with the updated package and
artifact set to use the new validation rules. The supported replacement
procedure above creates a new DID.

## Rollback

There is no in-place rollback. Keep the previous release's package/artifact set
and the old deployment evidence if you may need to operate or inspect the old
DID with the previous release. A rollback is a separate deployment decision, not
a state transition performed by 1.0.
