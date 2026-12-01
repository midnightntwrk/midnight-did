import { DIDContract } from "@midnightntwrk/midnight-did-contract";
import {
  VerificationMethod,
  VerificationMethodRelationType,
} from "@midnightntwrk/midnight-did-domain";
import {
  isCanonicalJubjubResponse,
  isUsableJubjubPoint,
} from "@midnightntwrk/midnight-did-jubjub-schnorr";
import { type Ledger9FinalizedCallTxPublicData } from "@midnightntwrk/midnight-js-contracts";

import { registeredContractProviders } from "./contract-provider-registry.js";
import {
  asSchnorrJubjubDigest,
  createControllerAuthorization,
} from "./controller-authorization.js";
import {
  getMidnightNetwork,
  getProviderMidnightNetwork,
  normalizeBoundFragmentId,
} from "./did-subject.js";
import {
  findExistingVerificationMethodLedgerIdentifier,
  ledgerIdentifier,
  requireExistingVerificationMethodLedgerId,
} from "./ledger-identifier-keys.js";
import {
  LedgerVerificationMethodRelationMap,
  schnorrJubjubVerificationMethodToLedger,
  verificationMethodToLedger,
} from "./ledger-mappers.js";
import { requireDeployedMidnightDIDLedgerState } from "./ledger-state.js";
import {
  type DeployedMidnightDIDContract,
  type MidnightDIDProviders,
  type SchnorrJubjubDigest,
  type SchnorrJubjubSignature,
  type SchnorrJubjubVerificationMethod,
} from "./types.js";
import {
  assertExistingVerificationMethodRelationsCompatible,
  assertVerificationMethodIsNotReferenced,
  assertVerificationMethodRelationAbsent,
  assertVerificationMethodRelationCompatible,
  assertVerificationMethodRelationPresent,
} from "./verification-method-relations.js";

export const addVerificationMethod = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  verificationMethod: VerificationMethod,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const ledgerVerificationMethod = verificationMethodToLedger(
    didContract,
    verificationMethod,
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  if (
    findExistingVerificationMethodLedgerIdentifier(
      didState,
      ledgerIdentifier(didContract, ledgerVerificationMethod.id, network),
    ) !== null
  ) {
    throw new Error(
      `verification method ${ledgerVerificationMethod.id} already exists`,
    );
  }
  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.setVerificationMethodAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          ledgerVerificationMethod,
          DIDContract.MapMutation.Insert,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.setVerificationMethod(
    ledgerVerificationMethod,
    DIDContract.MapMutation.Insert,
    signature,
    expectedVersion,
  );
  return result.public;
};

export const updateVerificationMethod = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  verificationMethod: VerificationMethod,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const canonicalVerificationMethod = verificationMethodToLedger(
    didContract,
    verificationMethod,
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  const existingMethodId = requireExistingVerificationMethodLedgerId(
    didState,
    ledgerIdentifier(didContract, canonicalVerificationMethod.id, network),
    "opaque",
  );
  const ledgerVerificationMethod = {
    ...canonicalVerificationMethod,
    id: existingMethodId,
  };
  assertExistingVerificationMethodRelationsCompatible(
    didState,
    verificationMethod.publicKeyJwk.crv,
    existingMethodId,
  );
  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.setVerificationMethodAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          ledgerVerificationMethod,
          DIDContract.MapMutation.Update,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.setVerificationMethod(
    ledgerVerificationMethod,
    DIDContract.MapMutation.Update,
    signature,
    expectedVersion,
  );
  return result.public;
};

/**
 * Removes one unreferenced opaque JWK verification method.
 *
 * This helper never removes verification relationships implicitly.
 * @throws {VerificationMethodReferencedError} when any relationship still
 * references the selected physical ledger id.
 */
export const removeVerificationMethod = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  methodId: string,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const canonicalMethodId = normalizeBoundFragmentId(
    didContract,
    methodId,
    "methodId",
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  const normalizedMethodId = requireExistingVerificationMethodLedgerId(
    didState,
    ledgerIdentifier(didContract, canonicalMethodId, network),
    "opaque",
  );
  assertVerificationMethodIsNotReferenced(didState, normalizedMethodId);

  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.removeVerificationMethodAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          normalizedMethodId,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.removeVerificationMethod(
    normalizedMethodId,
    signature,
    expectedVersion,
  );
  return result.public;
};

export const addSchnorrJubjubVerificationMethod = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  verificationMethod: SchnorrJubjubVerificationMethod,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const ledgerVerificationMethod = schnorrJubjubVerificationMethodToLedger(
    didContract,
    verificationMethod,
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  if (
    findExistingVerificationMethodLedgerIdentifier(
      didState,
      ledgerIdentifier(didContract, ledgerVerificationMethod.id, network),
    ) !== null
  ) {
    throw new Error(
      `verification method ${ledgerVerificationMethod.id} already exists`,
    );
  }
  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.setSchnorrJubjubVerificationMethodAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          ledgerVerificationMethod,
          DIDContract.MapMutation.Insert,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.setSchnorrJubjubVerificationMethod(
    ledgerVerificationMethod,
    DIDContract.MapMutation.Insert,
    signature,
    expectedVersion,
  );
  return result.public;
};

export const updateSchnorrJubjubVerificationMethod = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  verificationMethod: SchnorrJubjubVerificationMethod,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const canonicalVerificationMethod = schnorrJubjubVerificationMethodToLedger(
    didContract,
    verificationMethod,
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  const existingMethodId = requireExistingVerificationMethodLedgerId(
    didState,
    ledgerIdentifier(didContract, canonicalVerificationMethod.id, network),
    "schnorrJubjub",
  );
  const ledgerVerificationMethod = {
    ...canonicalVerificationMethod,
    id: existingMethodId,
  };
  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.setSchnorrJubjubVerificationMethodAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          ledgerVerificationMethod,
          DIDContract.MapMutation.Update,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.setSchnorrJubjubVerificationMethod(
    ledgerVerificationMethod,
    DIDContract.MapMutation.Update,
    signature,
    expectedVersion,
  );
  return result.public;
};

/**
 * Removes one unreferenced native SchnorrJubjub verification method.
 *
 * This helper never removes verification relationships implicitly.
 * @throws {VerificationMethodReferencedError} when any relationship still
 * references the selected physical ledger id.
 */
export const removeSchnorrJubjubVerificationMethod = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  methodId: string,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const canonicalMethodId = normalizeBoundFragmentId(
    didContract,
    methodId,
    "methodId",
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  const normalizedMethodId = requireExistingVerificationMethodLedgerId(
    didState,
    ledgerIdentifier(didContract, canonicalMethodId, network),
    "schnorrJubjub",
  );
  assertVerificationMethodIsNotReferenced(didState, normalizedMethodId);

  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.removeSchnorrJubjubVerificationMethodAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          normalizedMethodId,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.removeSchnorrJubjubVerificationMethod(
    normalizedMethodId,
    signature,
    expectedVersion,
  );
  return result.public;
};

/**
 * Submits the ledger-bound SchnorrJubjub verification circuit.
 *
 * This is a transaction-backed proof rather than an off-chain verifier so the
 * proof is tied to the current DID ledger state while the digest and signature
 * remain private circuit inputs.
 */
type VerifySchnorrJubjubDigestSignature = {
  (
    didContract: DeployedMidnightDIDContract,
    providers: MidnightDIDProviders,
    methodId: string,
    digest: SchnorrJubjubDigest,
    signature: SchnorrJubjubSignature,
  ): Promise<Ledger9FinalizedCallTxPublicData>;
  /**
   * @deprecated Pass `providers` as the second argument. Contract handles
   * created by `deploy`, `createDID`, or `joinContract` retain their providers
   * and resolve canonical/legacy keys from current state; unregistered handles
   * preserve the historical fragment-keyed fallback.
   */
  (
    didContract: DeployedMidnightDIDContract,
    methodId: string,
    digest: SchnorrJubjubDigest,
    signature: SchnorrJubjubSignature,
  ): Promise<Ledger9FinalizedCallTxPublicData>;
};

export const verifySchnorrJubjubDigestSignature: VerifySchnorrJubjubDigestSignature =
  async (
    didContract: DeployedMidnightDIDContract,
    providersOrMethodId: MidnightDIDProviders | string,
    methodIdOrDigest: string | SchnorrJubjubDigest,
    digestOrSignature: SchnorrJubjubDigest | SchnorrJubjubSignature,
    maybeSignature?: SchnorrJubjubSignature,
  ): Promise<Ledger9FinalizedCallTxPublicData> => {
    const stateAware = typeof providersOrMethodId !== "string";
    const methodId = stateAware
      ? (methodIdOrDigest as string)
      : providersOrMethodId;
    const digest = stateAware
      ? (digestOrSignature as SchnorrJubjubDigest)
      : (methodIdOrDigest as SchnorrJubjubDigest);
    const signature = stateAware
      ? (maybeSignature as SchnorrJubjubSignature)
      : (digestOrSignature as SchnorrJubjubSignature);
    const providers = stateAware
      ? providersOrMethodId
      : registeredContractProviders(didContract);
    // Only truly unregistered legacy handles retain construction-default semantics.
    const network =
      providers === undefined
        ? getMidnightNetwork()
        : getProviderMidnightNetwork(providers);
    const canonicalMethodId = normalizeBoundFragmentId(
      didContract,
      methodId,
      "methodId",
      network,
    );
    const identifier = ledgerIdentifier(
      didContract,
      canonicalMethodId,
      network,
    );
    let normalizedMethodId: string;
    if (providers !== undefined) {
      const didState = await requireDeployedMidnightDIDLedgerState(
        providers,
        didContract,
      );
      normalizedMethodId = requireExistingVerificationMethodLedgerId(
        didState,
        identifier,
        "schnorrJubjub",
      );
      const method =
        didState.schnorrJubjubVerificationMethods.lookup(normalizedMethodId);
      if (!isUsableJubjubPoint(method.publicKey)) {
        throw new Error("Invalid on-ledger SchnorrJubjub public key");
      }
    } else {
      normalizedMethodId = identifier.legacy ?? identifier.canonical;
    }
    if (!isUsableJubjubPoint(signature.announcement)) {
      throw new Error("Invalid Jubjub Schnorr announcement point");
    }
    if (!isCanonicalJubjubResponse(signature.response)) {
      throw new Error("Non-canonical Jubjub Schnorr response");
    }
    const result = await didContract.callTx.verifySchnorrJubjubDigestSignature(
      normalizedMethodId,
      digest,
      signature,
    );
    return result.public;
  };

export const addVerificationMethodRelation = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  relation: VerificationMethodRelationType,
  methodId: string,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const canonicalMethodId = normalizeBoundFragmentId(
    didContract,
    methodId,
    "methodId",
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  const normalizedMethodId = requireExistingVerificationMethodLedgerId(
    didState,
    ledgerIdentifier(didContract, canonicalMethodId, network),
  );
  assertVerificationMethodRelationAbsent(
    didState,
    relation,
    normalizedMethodId,
  );
  assertVerificationMethodRelationCompatible(
    didState,
    relation,
    normalizedMethodId,
  );
  const ledgerRelation = LedgerVerificationMethodRelationMap[relation];
  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.setVerificationMethodRelationAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          ledgerRelation,
          normalizedMethodId,
          DIDContract.SetMutation.Insert,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.setVerificationMethodRelation(
    ledgerRelation,
    normalizedMethodId,
    DIDContract.SetMutation.Insert,
    signature,
    expectedVersion,
  );
  return result.public;
};

export const removeVerificationMethodRelation = async (
  didContract: DeployedMidnightDIDContract,
  providers: MidnightDIDProviders,
  relation: VerificationMethodRelationType,
  methodId: string,
): Promise<Ledger9FinalizedCallTxPublicData> => {
  const network = getProviderMidnightNetwork(providers);
  const canonicalMethodId = normalizeBoundFragmentId(
    didContract,
    methodId,
    "methodId",
    network,
  );
  const didState = await requireDeployedMidnightDIDLedgerState(
    providers,
    didContract,
  );
  const normalizedMethodId = requireExistingVerificationMethodLedgerId(
    didState,
    ledgerIdentifier(didContract, canonicalMethodId, network),
  );
  assertVerificationMethodRelationPresent(
    didState,
    relation,
    normalizedMethodId,
  );
  const ledgerRelation = LedgerVerificationMethodRelationMap[relation];
  const [signature, expectedVersion] = await createControllerAuthorization(
    didContract,
    providers,
    (ledgerState) =>
      asSchnorrJubjubDigest(
        DIDContract.pureCircuits.setVerificationMethodRelationAuthorizationDigest(
          ledgerState.id,
          ledgerState.version,
          ledgerRelation,
          normalizedMethodId,
          DIDContract.SetMutation.Remove,
        ),
      ),
    didState,
  );
  const result = await didContract.callTx.setVerificationMethodRelation(
    ledgerRelation,
    normalizedMethodId,
    DIDContract.SetMutation.Remove,
    signature,
    expectedVersion,
  );
  return result.public;
};
