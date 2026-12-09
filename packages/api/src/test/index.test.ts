import { describe, expect, expectTypeOf, it, vi } from "vitest";

import type {
  DIDContractDeploymentSetupStage,
  RuntimeToDomainNetworkMap,
} from "../index.js";
import type { RuntimeToDomainNetworkMap as InternalRuntimeToDomainNetworkMap } from "../network-mapping.js";

vi.mock("@midnightntwrk/midnight-js-http-client-proof-provider", () => {
  throw new Error(
    "Barrel import loaded provider adapter @midnightntwrk/midnight-js-http-client-proof-provider",
  );
});

vi.mock("@midnightntwrk/midnight-js-indexer-public-data-provider", () => {
  throw new Error(
    "Barrel import loaded provider adapter @midnightntwrk/midnight-js-indexer-public-data-provider",
  );
});

vi.mock("@midnightntwrk/midnight-js-node-zk-config-provider", () => {
  throw new Error(
    "Barrel import loaded provider adapter @midnightntwrk/midnight-js-node-zk-config-provider",
  );
});

describe("api package barrel", () => {
  it("re-exports public mapping helpers without loading provider adapters", async () => {
    const api = await import("../index.js");

    expect(api.DomainToRuntime).toBeDefined();
    expect(api.RuntimeToDomain).toBeDefined();
    expectTypeOf<RuntimeToDomainNetworkMap>().toEqualTypeOf<InternalRuntimeToDomainNetworkMap>();
    expectTypeOf<DIDContractDeploymentSetupStage>().toEqualTypeOf<
      | "target_reservation"
      | "private_state_persistence"
      | "signing_key_persistence"
      | "contract_handle_construction"
    >();
  });

  it("keeps public lib runtime exports available through the package barrel", async () => {
    const [api, lib] = await Promise.all([
      import("../index.js"),
      import("../lib.js"),
    ]);
    // Intentional tripwire: adding or removing a lib runtime export requires
    // updating the public barrel and this list together.
    const libRuntimeExportNames = [
      "addAlsoKnownAs",
      "addSchnorrJubjubVerificationMethod",
      "addService",
      "addVerificationMethod",
      "addVerificationMethodRelation",
      "buildFreshWallet",
      "buildWallet",
      "buildWalletAndWaitForFunds",
      "configureProviders",
      "createDID",
      "createIndexerIndexedBlockTime",
      "createWalletAndMidnightProvider",
      "deactivate",
      "deploy",
      "deriveUnshieldedAddressFromSeed",
      "DIDContractDeploymentFinalizedPrivateStateIncompleteError",
      "discardPendingControllerPrivateState",
      "getMidnightDIDLedgerState",
      "getMidnightNetwork",
      "getWalletBalances",
      "initPrivateState",
      "joinContract",
      "midnightDIDContractInstance",
      "MidnightDidApiError",
      "PendingControllerPrivateStateBusyError",
      "PendingControllerPrivateStateExistsError",
      "PendingControllerPrivateStateUnavailableError",
      "PrivateStateProviderContractMismatchError",
      "recoverControllerKey",
      "recoverPendingControllerPrivateState",
      "registerForDustGeneration",
      "removeAlsoKnownAs",
      "removeSchnorrJubjubVerificationMethod",
      "removeService",
      "removeVerificationMethod",
      "removeVerificationMethodRelation",
      "resolve",
      "resolveAt",
      "resolveDIDResolutionResult",
      "resolveRepresentation",
      "restoreWalletFromState",
      "requirePrivateState",
      "rotateControllerKey",
      "serializeWalletState",
      "setLogger",
      "restorePrivateState",
      "updateSchnorrJubjubVerificationMethod",
      "updateService",
      "updateVerificationMethod",
      "VerificationMethodReferencedError",
      "verifySchnorrJubjubDigestSignature",
      "waitForWalletFunds",
      "waitForWalletSync",
    ];

    expect(Object.keys(lib).sort()).toEqual([...libRuntimeExportNames].sort());
    for (const exportName of libRuntimeExportNames) {
      expect(api[exportName as keyof typeof api]).toBe(
        lib[exportName as keyof typeof lib],
      );
    }
  });

  it("keeps the package root runtime export surface explicit", async () => {
    const api = await import("../index.js");
    // Intentional package-root catalog: update this list when adding or
    // removing runtime exports from the public API package entry point.
    const apiRuntimeExportNames = [
      "BigIntReplacer",
      "DomainToRuntime",
      "MainnetConfig",
      "MIDNIGHT_DID_API_VERSION",
      "MIDNIGHT_DID_GHCR_ARTIFACT_REPOSITORY",
      "MIDNIGHT_DID_GITHUB_REPOSITORY",
      "MIDNIGHT_DID_NPM_REGISTRY",
      "MIDNIGHT_DID_PACKAGE_NAME",
      "MIDNIGHT_DID_ZK_ARTIFACT_LOCATIONS",
      "MIDNIGHT_NETWORK_PROFILES",
      "MIDNIGHT_NETWORK_PROFILE_NAMES",
      "MidnightDIDPrivateStateId",
      "MidnightDidZkArtifactError",
      "NetworkMapping",
      "PreprodConfig",
      "ProfileConfig",
      "RuntimeToDomain",
      "StandaloneConfig",
      "TestnetLocalConfig",
      "TestnetRemoteConfig",
      "addAlsoKnownAs",
      "addSchnorrJubjubVerificationMethod",
      "addService",
      "addVerificationMethod",
      "addVerificationMethodRelation",
      "applyMidnightNetworkProfile",
      "buildFreshWallet",
      "buildWallet",
      "buildWalletAndWaitForFunds",
      "classifyMidnightDidReleaseVersion",
      "configureProviders",
      "contractConfig",
      "createDID",
      "createIndexerIndexedBlockTime",
      "createLogger",
      "createMidnightDidZkArtifactFetchBaseUrl",
      "createMidnightDidZkArtifactFetchUrls",
      "createMidnightDidZkArtifactLocations",
      "createWalletAndMidnightProvider",
      "currentDir",
      "deactivate",
      "deploy",
      "deriveUnshieldedAddressFromSeed",
      "DIDContractDeploymentFinalizedPrivateStateIncompleteError",
      "downloadMidnightDidGithubReleaseZkArtifacts",
      "discardPendingControllerPrivateState",
      "getMidnightDIDLedgerState",
      "getMidnightNetwork",
      "getMidnightNetworkProfile",
      "getWalletBalances",
      "initPrivateState",
      "isMidnightNetworkProfileName",
      "joinContract",
      "midnightDIDContractInstance",
      "MidnightDIDPendingControllerPrivateStateId",
      "MidnightDidApiError",
      "PendingControllerPrivateStateBusyError",
      "PendingControllerPrivateStateExistsError",
      "PendingControllerPrivateStateUnavailableError",
      "PrivateStateProviderContractMismatchError",
      "pullMidnightDidGhcrZkArtifacts",
      "recoverControllerKey",
      "recoverPendingControllerPrivateState",
      "registerForDustGeneration",
      "removeAlsoKnownAs",
      "removeSchnorrJubjubVerificationMethod",
      "removeService",
      "removeVerificationMethod",
      "removeVerificationMethodRelation",
      "resolve",
      "resolveAt",
      "resolveDIDResolutionResult",
      "resolveRepresentation",
      "resolveMidnightNetworkConfig",
      "restoreWalletFromState",
      "requirePrivateState",
      "rotateControllerKey",
      "safeMidnightDidArtifactVersion",
      "serializeWalletState",
      "setLogger",
      "restorePrivateState",
      "unpackMidnightDidZkArtifactArchive",
      "updateSchnorrJubjubVerificationMethod",
      "updateService",
      "updateVerificationMethod",
      "VerificationMethodReferencedError",
      "verifySchnorrJubjubDigestSignature",
      "verifyMidnightDidZkArtifactManifest",
      "waitForWalletFunds",
      "waitForWalletSync",
    ];

    expect(Object.keys(api).sort()).toEqual([...apiRuntimeExportNames].sort());
  });
});
