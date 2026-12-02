import { DIDContract } from "@midnightntwrk/midnight-did-contract";
import {
  createService,
  createVerificationMethod,
  CurveType,
  DIDDocumentConsistencyError,
  DIDDocumentMetadata,
  encodeJubjubJwkCoordinate,
  KeyType,
  normalizeAndValidateServiceEndpoint,
  normalizeFragmentId,
  PublicKeyJwk,
  PublicKeyJwkSchema,
  resolveDIDURLReference,
  Service,
  ServiceEndpointSchema,
  VerificationMethod,
  VerificationMethodType,
} from "@midnightntwrk/midnight-did-domain";
import { isUsableJubjubPoint } from "@midnightntwrk/midnight-did-jubjub-schnorr";

import {
  createMidnightDIDString,
  MidnightNetwork,
  parseContractAddress,
} from "./midnight.js";
import {
  createMidnightDIDDocument,
  MidnightDIDDocument,
} from "./midnight-did-document.js";

const bytesToHex = (bytes: Iterable<number>): string => {
  let hex = "";
  for (const byte of bytes) {
    hex += Number(byte).toString(16).padStart(2, "0");
  }
  return hex;
};

const LedgerCurveType = DIDContract.CurveType;
const LedgerKeyType = DIDContract.KeyType;
const LedgerVerificationMethodType = DIDContract.VerificationMethodType;

type LedgerKeyTypeValue = (typeof LedgerKeyType)[keyof typeof LedgerKeyType];
type LedgerCurveTypeValue =
  (typeof LedgerCurveType)[keyof typeof LedgerCurveType];
type LedgerVerificationMethodTypeValue =
  (typeof LedgerVerificationMethodType)[keyof typeof LedgerVerificationMethodType];
type Ledger = DIDContract.Ledger;
type LedgerPublicKeyJwk = DIDContract.PublicKeyJwk;
type LedgerSchnorrJubjubVerificationMethod =
  DIDContract.SchnorrJubjubVerificationMethod;
type LedgerService = DIDContract.Service;

export type LedgerDocumentValidationCode =
  | "invalidDid"
  | "invalidPublicKey"
  | "notAllowedLocalDuplicateKey"
  | "notAllowedVerificationMethodType";

export class LedgerDocumentValidationError extends Error {
  readonly resolutionCode: LedgerDocumentValidationCode;

  constructor(
    error: unknown,
    resolutionCode: LedgerDocumentValidationCode = "invalidDid",
  ) {
    super(error instanceof Error ? error.message : String(error), {
      cause: error,
    });
    this.name = "LedgerDocumentValidationError";
    this.resolutionCode = resolutionCode;
  }
}

export class LedgerToDomain {
  private static readonly KeyTypeMap: Record<LedgerKeyTypeValue, KeyType> = {
    [LedgerKeyType.EC]: KeyType.EC,
    [LedgerKeyType.RSA]: KeyType.RSA,
    [LedgerKeyType.oct]: KeyType.oct,
    [LedgerKeyType.OKP]: KeyType.OKP,
  };

  private static readonly CurveTypeMap: Record<
    LedgerCurveTypeValue,
    CurveType
  > = {
    [LedgerCurveType.Ed25519]: CurveType.Ed25519,
    [LedgerCurveType.X25519]: CurveType.X25519,
    [LedgerCurveType.Jubjub]: CurveType.Jubjub,
    [LedgerCurveType.P256]: CurveType.P256,
    [LedgerCurveType.Secp256k1]: CurveType.Secp256k1,
    [LedgerCurveType.BLS12381G1]: CurveType.BLS12381G1,
    [LedgerCurveType.BLS12381G2]: CurveType.BLS12381G2,
  };

  private static readonly VerificationMethodTypeMap: Record<
    LedgerVerificationMethodTypeValue,
    VerificationMethodType
  > = {
    [LedgerVerificationMethodType.Undefined]: VerificationMethodType.Undefined,
    [LedgerVerificationMethodType.JsonWebKey]:
      VerificationMethodType.JsonWebKey,
  };

  static publicKeyJwk(publicKeyJwk: LedgerPublicKeyJwk): PublicKeyJwk {
    try {
      return this.parsePublicKeyJwk(publicKeyJwk);
    } catch (error) {
      if (error instanceof LedgerDocumentValidationError) throw error;
      throw new LedgerDocumentValidationError(error, "invalidPublicKey");
    }
  }

  private static parsePublicKeyJwk(
    publicKeyJwk: LedgerPublicKeyJwk,
  ): PublicKeyJwk {
    const kty = this.KeyTypeMap[publicKeyJwk.kty];
    const crv = this.CurveTypeMap[publicKeyJwk.crv];
    const x = this.ledgerOpaqueString(publicKeyJwk.x, "publicKeyJwk.x");
    const y = this.ledgerOpaqueString(publicKeyJwk.y, "publicKeyJwk.y");

    if (
      kty === KeyType.OKP &&
      (crv === CurveType.Ed25519 ||
        crv === CurveType.X25519 ||
        crv === CurveType.BLS12381G1 ||
        crv === CurveType.BLS12381G2)
    ) {
      if (y !== "") {
        throw new Error("OKP ledger publicKeyJwk.y must be empty");
      }
      return PublicKeyJwkSchema.parse({ kty, crv, x });
    }

    return PublicKeyJwkSchema.parse({ kty, crv, x, y });
  }

  static schnorrJubjubPublicKeyJwk(
    verificationMethod: LedgerSchnorrJubjubVerificationMethod,
  ): PublicKeyJwk {
    try {
      return PublicKeyJwkSchema.parse({
        kty: KeyType.EC,
        crv: CurveType.Jubjub,
        x: encodeJubjubJwkCoordinate(verificationMethod.publicKey.x),
        y: encodeJubjubJwkCoordinate(verificationMethod.publicKey.y),
      });
    } catch (error) {
      if (error instanceof LedgerDocumentValidationError) throw error;
      throw new LedgerDocumentValidationError(error, "invalidPublicKey");
    }
  }

  private static ledgerOpaqueString(value: unknown, label: string): string {
    if (typeof value === "string") return value;
    if (value instanceof Uint8Array) return new TextDecoder().decode(value);
    if (ArrayBuffer.isView(value)) {
      const view = value as ArrayBufferView;
      return new TextDecoder().decode(
        new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
      );
    }
    const shape =
      value === null
        ? "null"
        : typeof value === "object"
          ? (value.constructor?.name ?? "object")
          : typeof value;
    throw new Error(`${label} has an unsupported runtime shape: ${shape}`);
  }

  static service(service: LedgerService): Service {
    try {
      const serviceId = service.id.trim();
      if (serviceId.length === 0) {
        throw new Error("Invalid service id: empty value");
      }

      const serviceEndpoint = this.parseServiceEndpoint(
        service.serviceEndpoint,
      );
      const serviceType = this.parseServiceType(
        (service as { typ?: string; type?: string }).typ ??
          (service as { typ?: string; type?: string }).type ??
          "",
      );
      return {
        id: serviceId,
        type: serviceType,
        serviceEndpoint,
      } as Service;
    } catch (error) {
      if (error instanceof LedgerDocumentValidationError) throw error;
      throw new LedgerDocumentValidationError(error);
    }
  }

  private static parseServiceType(raw: string): Service["type"] {
    const value = raw.trim();
    if (value.length === 0) {
      throw new Error("Invalid service type: empty value");
    }
    if (value.startsWith("[")) {
      try {
        const parsed = JSON.parse(value);
        if (
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed.every(
            (entry) => typeof entry === "string" && entry.trim().length > 0,
          ) &&
          new Set(parsed.map((entry) => entry.trim())).size === parsed.length
        ) {
          return parsed.map((entry) => entry.trim());
        }
      } catch {
        throw new Error("Invalid service type: malformed JSON array");
      }
      throw new Error(
        "Invalid service type: expected non-empty unique strings",
      );
    }
    return value;
  }

  private static parseServiceEndpoint(
    endpoint: unknown,
  ): Service["serviceEndpoint"] {
    const normalize = (
      value: Service["serviceEndpoint"],
    ): Service["serviceEndpoint"] => normalizeAndValidateServiceEndpoint(value);

    if (Array.isArray(endpoint)) {
      const filtered = endpoint
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter((value) => value !== "");
      if (filtered.length === 0) {
        throw new Error("Invalid serviceEndpoint: empty legacy endpoint array");
      }
      if (filtered.length === 1) return normalize(filtered[0]);
      return normalize(filtered as Service["serviceEndpoint"]);
    }

    if (typeof endpoint === "string") {
      const raw = endpoint.trim();
      if (raw === "") {
        throw new Error("Invalid serviceEndpoint: empty value");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        const direct = ServiceEndpointSchema.safeParse(raw);
        if (direct.success) {
          return normalize(direct.data as Service["serviceEndpoint"]);
        }
        throw new Error("Invalid serviceEndpoint: malformed JSON payload");
      }
      return normalize(
        ServiceEndpointSchema.parse(parsed) as Service["serviceEndpoint"],
      );
    }

    const parsed = ServiceEndpointSchema.safeParse(endpoint);
    if (parsed.success) {
      return normalize(parsed.data as Service["serviceEndpoint"]);
    }
    throw new Error("Invalid serviceEndpoint: unsupported endpoint shape");
  }

  static verificationMethodId(id: string): string {
    const rawId = id.trim();
    const legacyBareLabel =
      !rawId.includes("#") &&
      !rawId.startsWith("/") &&
      !rawId.startsWith(".") &&
      !rawId.startsWith("?") &&
      !/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(rawId);
    return legacyBareLabel ? normalizeFragmentId(rawId) : rawId;
  }

  static absoluteDidUrlReference(did: string, id: string): string {
    id = id.trim();
    // Reject malformed network-path keys through the ledger diagnostic type so
    // resolver callers receive invalidDid instead of a raw URL-resolution error.
    if (id.startsWith("//")) {
      throw new LedgerDocumentValidationError(
        new Error(
          `Verification method id '${id}' must not be a network-path reference`,
        ),
      );
    }
    // Ledger verification-method keys historically stored bare fragments.
    // Preserve that method-level key convention while retaining any explicit
    // path/query/fragment DID URL supplied by newer entries.
    const legacyBareLabel =
      !id.includes("#") &&
      !id.startsWith("/") &&
      !id.startsWith(".") &&
      !id.startsWith("?") &&
      !id.startsWith("did:") &&
      !/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(id);
    const reference = legacyBareLabel ? `#${id}` : id;
    return resolveDIDURLReference(reference, did);
  }

  static absoluteServiceUrlReference(did: string, id: string): string {
    const trimmed = id.trim();
    if (trimmed.startsWith("//")) return `${did}#${trimmed}`;
    const legacyBareLabel =
      !trimmed.includes("#") &&
      !trimmed.startsWith("/") &&
      !trimmed.startsWith(".") &&
      !trimmed.startsWith("?") &&
      !trimmed.startsWith("did:") &&
      !/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(trimmed);
    const reference = legacyBareLabel ? `#${trimmed}` : trimmed;
    return resolveDIDURLReference(reference, did, {
      allowExternalDID: true,
      allowExternalURL: true,
    });
  }

  private static assertAuthorizationKeys(ledger: Ledger): void {
    if (
      !isUsableJubjubPoint(ledger.controllerPublicKey) ||
      !isUsableJubjubPoint(ledger.recoveryAuthorityPublicKey)
    ) {
      throw new LedgerDocumentValidationError(
        new Error("Invalid DID controller or recovery authority public key"),
        "invalidPublicKey",
      );
    }
  }

  static toJSON(ledger: Ledger): object {
    this.assertAuthorizationKeys(ledger);
    const created = this.timestampToIsoString(ledger.created);
    const updated = this.timestampToIsoString(ledger.updated);
    const opaqueVerificationMethods = Array.from(
      ledger.verificationMethods,
      ([id, method]) => ({
        id: this.verificationMethodId(id),
        type: this.VerificationMethodTypeMap[method.typ],
        publicKeyJwk: this.publicKeyJwk(method.publicKeyJwk),
      }),
    );
    const schnorrJubjubVerificationMethods = Array.from(
      ledger.schnorrJubjubVerificationMethods,
      ([id, method]) => ({
        id: this.verificationMethodId(id),
        type: VerificationMethodType.JsonWebKey,
        publicKeyJwk: this.schnorrJubjubPublicKeyJwk(method),
      }),
    );

    return {
      id: bytesToHex(ledger.id.bytes),
      version: Number(ledger.version.toString()),
      active: ledger.active,
      operationCount: Number(ledger.operationCount.toString()),
      created,
      updated,
      deactivated: ledger.deactivated,
      alsoKnownAs: Array.from(ledger.alsoKnownAs),
      verificationMethods: [
        ...opaqueVerificationMethods,
        ...schnorrJubjubVerificationMethods,
      ],
      authenticationRelation: Array.from(
        ledger.authenticationRelation,
        (value) => this.verificationMethodId(value),
      ),
      assertionMethodRelation: Array.from(
        ledger.assertionMethodRelation,
        (value) => this.verificationMethodId(value),
      ),
      keyAgreementRelation: Array.from(ledger.keyAgreementRelation, (value) =>
        this.verificationMethodId(value),
      ),
      capabilityInvocationRelation: Array.from(
        ledger.capabilityInvocationRelation,
        (value) => this.verificationMethodId(value),
      ),
      capabilityDelegationRelation: Array.from(
        ledger.capabilityDelegationRelation,
        (value) => this.verificationMethodId(value),
      ),
      services: Array.from(ledger.services, ([, service]) =>
        this.service(service),
      ),
    };
  }

  static ledgerStateToDIDDocument(
    ledger: Ledger,
    network: MidnightNetwork,
    contractAddress: ReturnType<typeof parseContractAddress>,
  ): MidnightDIDDocument {
    this.assertAuthorizationKeys(ledger);
    const did = createMidnightDIDString(contractAddress, network);

    const verificationMethod: VerificationMethod[] = [];
    const verificationMethodIds = new Set<string>();
    const registerVerificationMethodId = (id: string): string => {
      let normalizedId: string;
      try {
        normalizedId = this.absoluteDidUrlReference(did, id);
      } catch (error) {
        if (error instanceof LedgerDocumentValidationError) throw error;
        throw new LedgerDocumentValidationError(error, "invalidDid");
      }
      if (verificationMethodIds.has(normalizedId)) {
        throw new LedgerDocumentValidationError(
          new Error(`Duplicate verification method id '${normalizedId}'`),
          "notAllowedLocalDuplicateKey",
        );
      }
      verificationMethodIds.add(normalizedId);
      return normalizedId;
    };

    for (const [id, method] of ledger.verificationMethods) {
      const verificationMethodType =
        LedgerToDomain.VerificationMethodTypeMap[method.typ];
      if (verificationMethodType !== VerificationMethodType.JsonWebKey) {
        throw new LedgerDocumentValidationError(
          new Error(
            `Unsupported verification method type for id '${id}': ${verificationMethodType}`,
          ),
          "notAllowedVerificationMethodType",
        );
      }
      const normalizedId = registerVerificationMethodId(id);
      verificationMethod.push(
        createVerificationMethod({
          id: normalizedId,
          type: verificationMethodType,
          controller: did,
          publicKeyJwk: this.publicKeyJwk(method.publicKeyJwk),
        }),
      );
    }

    for (const [id, method] of ledger.schnorrJubjubVerificationMethods) {
      const normalizedId = registerVerificationMethodId(id);
      verificationMethod.push(
        createVerificationMethod({
          id: normalizedId,
          type: VerificationMethodType.JsonWebKey,
          controller: did,
          publicKeyJwk: this.schnorrJubjubPublicKeyJwk(method),
        }),
      );
    }

    const assertRelationTargetsExist = (
      relationName: string,
      relation: Iterable<string> & { isEmpty(): boolean },
    ) => {
      if (relation.isEmpty()) return;
      for (const methodId of relation) {
        if (
          !verificationMethodIds.has(
            this.absoluteDidUrlReference(did, methodId),
          )
        ) {
          throw new LedgerDocumentValidationError(
            new Error(
              `${relationName} references missing verification method '${this.absoluteDidUrlReference(did, methodId)}'`,
            ),
            "invalidDid",
          );
        }
      }
    };

    assertRelationTargetsExist("authentication", ledger.authenticationRelation);
    assertRelationTargetsExist(
      "assertionMethod",
      ledger.assertionMethodRelation,
    );
    assertRelationTargetsExist("keyAgreement", ledger.keyAgreementRelation);
    assertRelationTargetsExist(
      "capabilityInvocation",
      ledger.capabilityInvocationRelation,
    );
    assertRelationTargetsExist(
      "capabilityDelegation",
      ledger.capabilityDelegationRelation,
    );

    const mapRelation = (
      relation: Iterable<string> & { isEmpty(): boolean },
    ): string[] | undefined =>
      relation.isEmpty()
        ? undefined
        : Array.from(relation, (value) =>
            this.absoluteDidUrlReference(did, value),
          );

    const assertionMethod = mapRelation(ledger.assertionMethodRelation);
    const authentication = mapRelation(ledger.authenticationRelation);
    const capabilityDelegation = mapRelation(
      ledger.capabilityDelegationRelation,
    );
    const capabilityInvocation = mapRelation(
      ledger.capabilityInvocationRelation,
    );
    const keyAgreement = mapRelation(ledger.keyAgreementRelation);
    const service = ledger.services.isEmpty()
      ? undefined
      : Array.from(ledger.services, ([, s]) => {
          const parsed = this.service(s);
          return createService({
            id: this.absoluteServiceUrlReference(did, parsed.id),
            type: parsed.type,
            serviceEndpoint: parsed.serviceEndpoint,
          });
        });
    const alsoKnownAs = ledger.alsoKnownAs.isEmpty()
      ? undefined
      : Array.from(ledger.alsoKnownAs);

    try {
      return createMidnightDIDDocument(
        {
          id: did,
          verificationMethod,
          authentication,
          assertionMethod,
          keyAgreement,
          capabilityInvocation,
          capabilityDelegation,
          service,
          alsoKnownAs,
        },
        { allowLegacyForeignDIDServiceIds: true },
      );
    } catch (error) {
      if (
        error instanceof LedgerDocumentValidationError ||
        error instanceof DIDDocumentConsistencyError
      ) {
        throw error;
      }
      throw new LedgerDocumentValidationError(error);
    }
  }

  static ledgerStateToMetadata(ledger: Ledger): DIDDocumentMetadata {
    const created = this.timestampToIsoString(ledger.created);
    const updated = this.timestampToIsoString(ledger.updated);
    const deactivatedAt = ledger.deactivated
      ? this.timestampToIsoString(ledger.updated)
      : undefined;

    const isDeactivated = ledger.deactivated || !ledger.active;
    const metadata: DIDDocumentMetadata = {
      created,
      updated,
      deactivated: isDeactivated ? true : undefined,
      versionId: ledger.version.toString(),
    };

    if (isDeactivated && deactivatedAt !== undefined) {
      metadata.updated = deactivatedAt;
    }

    return metadata;
  }

  private static timestampToIsoString(timestamp: bigint): string | undefined {
    if (timestamp === 0n) return undefined;
    const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
    if (timestamp > maxSafe || timestamp < 0n) return undefined;
    const milliseconds = Number(timestamp);
    if (Number.isNaN(milliseconds)) return undefined;
    const iso = new Date(milliseconds).toISOString();
    return iso.replace(/\.\d{3}Z$/, "Z");
  }
}
