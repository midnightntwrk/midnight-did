import { isUsableJubjubPoint } from "@midnightntwrk/midnight-did-jubjub-schnorr";
import { z } from "zod/v4-mini";

import {
  decodeBase64UrlBytes,
  decodeJubjubJwkCoordinate,
} from "./crypto-codecs.js";
import { resolveDIDURLReference } from "./did-url.js";

/** DID URL schema */
export const DIDURLSchema = z
  .string()
  .check(
    z.startsWith("did:"),
    z.minLength(5),
    z.refine((val) => val.split(":").length >= 3, "Invalid DID URL format"),
  )
  .brand("DIDURL");
export type DIDURL = z.infer<typeof DIDURLSchema>;

export const KeyIDSchema = z
  .string()
  .check(
    z.regex(/^[a-zA-Z0-9.\-_:%]+$/), // conservative URI fragment charset
    z.minLength(1),
  )
  .brand("KeyID");

export type KeyID = z.infer<typeof KeyIDSchema>;

const hasUriScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

const isRelativeReference = (value: string) => {
  if (typeof value !== "string") return false;
  if (value.length === 0) return false;
  if (value.trim() !== value) return false;
  if (hasUriScheme.test(value)) return false;
  if (value.startsWith("//")) return false;
  try {
    new URL(value, "https://example.org");
    return true;
  } catch {
    return false;
  }
};

export const RelativeURLSchema = z
  .string()
  .check(
    z.refine(
      isRelativeReference,
      "Relative URL must be relative to the DID subject",
    ),
  )
  .brand("RelativeURL");
export type RelativeURL = z.infer<typeof RelativeURLSchema>;

const isUri = (value: string) => {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
};

export const URIStringSchema = z
  .string()
  .check(z.refine(isUri, "Invalid URI (must conform to RFC3986)"));
export type URIString = z.infer<typeof URIStringSchema>;

const extractKeyFragment = (value: string) => {
  const fragmentIndex = value.indexOf("#");
  return fragmentIndex >= 0 ? value.slice(fragmentIndex + 1) : "";
};

const isPathVerificationMethodReference = (value: string): boolean => {
  if (value.includes("#")) return false;
  if (value.startsWith("/") || value.startsWith(".")) {
    return RelativeURLSchema.safeParse(value).success;
  }
  if (!value.startsWith("did:")) return false;
  const didSubjectBoundary = value.search(/[/?#]/u);
  return didSubjectBoundary >= 0 && value[didSubjectBoundary] === "/";
};

/**
 * DID verification-method identifier.
 *
 * Fragment identifiers are preferred. Path and dot-relative references without
 * fragments remain accepted for compatibility with historical Midnight DID
 * Documents; bare labels, query-only references, and network-path references
 * are still rejected.
 */
export const DIDKeyIDSchema = z
  .union([DIDURLSchema, URIStringSchema, RelativeURLSchema])
  .check(
    z.refine((val) => {
      const fragment = extractKeyFragment(val);
      return (
        (fragment.length > 0 && KeyIDSchema.safeParse(fragment).success) ||
        isPathVerificationMethodReference(val)
      );
    }, "Invalid DID Key ID format: expected a fragment or path reference"),
  )
  .brand("DIDKeyID");

export type DIDKeyID = z.infer<typeof DIDKeyIDSchema>;

/** DID schema (no path/query/fragment) */
export const DIDStringSchema = z
  .string()
  .check(
    z.startsWith("did:"),
    z.minLength(5),
    z.refine((val) => val.split(":").length >= 3 && !/[/?#]/.test(val), {
      error: "Invalid DID format",
    }),
  )
  .brand("DID");
export type DIDString = z.infer<typeof DIDStringSchema>;

/** Verification Method Types */
export enum VerificationMethodType {
  Undefined = "Undefined",
  JsonWebKey = "JsonWebKey",
}
export const VerificationMethodTypeSchema = z.enum(VerificationMethodType);

export enum KeyType {
  EC = "EC",
  RSA = "RSA",
  oct = "oct",
  OKP = "OKP",
}
export const KeyTypeSchema = z.enum(KeyType);

export enum CurveType {
  Ed25519 = "Ed25519",
  X25519 = "X25519",
  Jubjub = "Jubjub",
  P256 = "P-256",
  Secp256k1 = "secp256k1",
  BLS12381G1 = "BLS12381G1",
  BLS12381G2 = "BLS12381G2",
}
export const CurveTypeSchema = z.enum(CurveType);

export type PublicKeyJwkCoordinate = "x" | "y";
export type PublicKeyJwkProfile = {
  readonly kty: KeyType;
  readonly crv: CurveType;
};

export const publicKeyJwkCoordinateByteLength = (
  profile: PublicKeyJwkProfile,
  coordinate: PublicKeyJwkCoordinate,
): number | undefined => {
  if (coordinate === "x") {
    if (
      profile.crv === CurveType.Ed25519 ||
      profile.crv === CurveType.X25519 ||
      profile.crv === CurveType.Jubjub ||
      profile.crv === CurveType.P256 ||
      profile.crv === CurveType.Secp256k1
    ) {
      return 32;
    }
    if (profile.kty === KeyType.OKP && profile.crv === CurveType.BLS12381G1) {
      return 48;
    }
    if (profile.kty === KeyType.OKP && profile.crv === CurveType.BLS12381G2) {
      return 96;
    }
    return undefined;
  }

  if (profile.kty === KeyType.EC) {
    return 32;
  }
  return undefined;
};

// Base64url-encoded string (no padding). Conservative charset check only.
const Base64UrlStringSchema = z.string().check(
  z.regex(/^[A-Za-z0-9_-]*$/),
  z.refine((value) => value.length % 4 !== 1, "Invalid base64url length"),
);

const isBase64UrlCoordinate = (
  profile: PublicKeyJwkProfile,
  coordinate: PublicKeyJwkCoordinate,
  value: string,
): boolean => {
  const expectedLength = publicKeyJwkCoordinateByteLength(profile, coordinate);
  if (expectedLength === undefined) return false;
  try {
    decodeBase64UrlBytes(value, expectedLength);
    if (profile.crv === CurveType.Jubjub) {
      decodeJubjubJwkCoordinate(value);
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * Structural JWK encoding rules for the MOD1 wire codec.
 * Use PublicKeyJwkSchema to validate a verification key for a DID Document.
 * @internal
 */
export const PublicKeyJwkEncodingSchema = z
  .looseObject({
    kty: KeyTypeSchema,
    crv: CurveTypeSchema,
    x: Base64UrlStringSchema,
    y: z.optional(Base64UrlStringSchema),
  })
  .check(
    z.refine(
      (value) => !("d" in value),
      "publicKeyJwk must not include private key material",
    ),
  )
  .check(
    z.refine(
      (value) =>
        value.kty !== KeyType.OKP ||
        value.crv === CurveType.Ed25519 ||
        value.crv === CurveType.X25519 ||
        value.crv === CurveType.BLS12381G1 ||
        value.crv === CurveType.BLS12381G2,
      "OKP keys must use the Ed25519, X25519, BLS12381G1, or BLS12381G2 curve",
    ),
  )
  .check(
    z.refine(
      (value) =>
        value.kty !== KeyType.EC ||
        value.crv === CurveType.Jubjub ||
        value.crv === CurveType.P256 ||
        value.crv === CurveType.Secp256k1,
      "EC keys must use Jubjub, P-256, or secp256k1 curve",
    ),
  )
  .check(
    z.refine(
      (value) => value.kty !== KeyType.OKP || value.y === undefined,
      "OKP keys must not include a y coordinate",
    ),
  )
  .check(
    z.refine(
      (value) => value.kty === KeyType.OKP || value.y !== undefined,
      "Non-OKP keys must include a y coordinate",
    ),
  )
  .check(
    z.refine(
      (value) => isBase64UrlCoordinate(value, "x", value.x),
      "publicKeyJwk.x must be canonical base64url for the supported curve length and value range",
    ),
  )
  .check(
    z.refine(
      (value) =>
        value.y === undefined || isBase64UrlCoordinate(value, "y", value.y),
      "publicKeyJwk.y must be canonical base64url for the supported curve length and value range",
    ),
  );

export const PublicKeyJwkSchema = PublicKeyJwkEncodingSchema.check(
  z.refine((value) => {
    if (value.crv !== CurveType.Jubjub) return true;
    if (value.y === undefined) return false;
    try {
      return isUsableJubjubPoint({
        x: decodeJubjubJwkCoordinate(value.x),
        y: decodeJubjubJwkCoordinate(value.y),
      });
    } catch {
      return false;
    }
  }, "Jubjub public key must be a non-identity point in the prime-order subgroup"),
);

export type PublicKeyJwk = z.infer<typeof PublicKeyJwkSchema>;

/** Verification Method */
export const VerificationMethodSchema = z.object({
  id: DIDKeyIDSchema,
  type: VerificationMethodTypeSchema,
  controller: DIDStringSchema,
  publicKeyJwk: PublicKeyJwkSchema,
});

export type VerificationMethod = z.infer<typeof VerificationMethodSchema>;

/** Verification Method Relation */
export enum VerificationMethodRelationType {
  Undefined = "Undefined",
  Authentication = "Authentication",
  AssertionMethod = "AssertionMethod",
  KeyAgreement = "KeyAgreement",
  CapabilityInvocation = "CapabilityInvocation",
  CapabilityDelegation = "CapabilityDelegation",
}

export const VerificationMethodRelationTypeSchema = z.enum(
  VerificationMethodRelationType,
);

export type VerificationMethodRelation = z.infer<
  typeof VerificationMethodRelationTypeSchema
>;

export const SigningVerificationMethodRelations = Object.freeze([
  VerificationMethodRelationType.Authentication,
  VerificationMethodRelationType.AssertionMethod,
  VerificationMethodRelationType.CapabilityInvocation,
  VerificationMethodRelationType.CapabilityDelegation,
] as const satisfies readonly VerificationMethodRelationType[]);

export const isVerificationMethodRelationCompatibleWithCurve = (
  relation: VerificationMethodRelationType,
  curve: CurveType,
): boolean => {
  if (relation === VerificationMethodRelationType.KeyAgreement) {
    return curve === CurveType.X25519;
  }
  if (
    SigningVerificationMethodRelations.some(
      (signingRelation) => signingRelation === relation,
    )
  ) {
    return curve !== CurveType.X25519;
  }
  return false;
};

export const assertVerificationMethodRelationCompatibleWithCurve = (
  relation: VerificationMethodRelationType,
  curve: CurveType,
  methodId: string,
): void => {
  if (!isVerificationMethodRelationCompatibleWithCurve(relation, curve)) {
    throw new Error(
      `verification method ${methodId} with curve ${curve} cannot be used for relation ${relation}`,
    );
  }
};

/** Service Endpoint */
export const ServiceEndpointObjectSchema = z.record(z.string(), z.unknown());

export type ServiceEndpointObject = z.infer<typeof ServiceEndpointObjectSchema>;

export const ServiceEndpointArrayEntrySchema = z.union([
  URIStringSchema,
  ServiceEndpointObjectSchema,
]);

export type ServiceEndpointArrayEntry = z.infer<
  typeof ServiceEndpointArrayEntrySchema
>;

export const ServiceEndpointSchema = z.union([
  URIStringSchema,
  ServiceEndpointObjectSchema,
  z
    .array(ServiceEndpointArrayEntrySchema)
    .check(z.minLength(1, "serviceEndpoint must contain at least one value")),
]);
export type ServiceEndpoint =
  | z.infer<typeof URIStringSchema>
  | ServiceEndpointObject
  | Array<ServiceEndpointArrayEntry>;

const isDefaultPort = (protocol: string, port: string) =>
  (protocol === "http:" && port === "80") ||
  (protocol === "https:" && port === "443") ||
  (protocol === "ws:" && port === "80") ||
  (protocol === "wss:" && port === "443");

const normalizeUriString = (value: string): string => {
  const schemeMatch = value.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!schemeMatch) return value;
  const scheme = schemeMatch[1].toLowerCase();
  if (!["http", "https", "ws", "wss"].includes(scheme)) return value;
  try {
    const url = new URL(value);
    const protocol = url.protocol.toLowerCase();
    const username = url.username;
    const password = url.password;
    const auth = username
      ? `${username}${password ? `:${password}` : ""}@`
      : "";
    const hostname = url.hostname.toLowerCase();
    const port =
      url.port && !isDefaultPort(protocol, url.port) ? `:${url.port}` : "";
    let pathname = url.pathname;
    const hadTrailingSlash = value.endsWith("/");
    if (!hadTrailingSlash && pathname === "/") pathname = "";
    const search = url.search;
    const hash = url.hash;
    return `${protocol}//${auth}${hostname}${port}${pathname}${search}${hash}`;
  } catch {
    return value;
  }
};

const normalizeEndpointValue = (value: unknown): unknown => {
  if (typeof value === "string") return normalizeUriString(value);
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeEndpointValue(entry));
  }
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>,
    )) {
      result[key] = normalizeEndpointValue(entry);
    }
    return result;
  }
  return value;
};

export function normalizeServiceEndpoint(
  endpoint: ServiceEndpoint,
): ServiceEndpoint {
  if (typeof endpoint === "string") return normalizeUriString(endpoint);
  if (Array.isArray(endpoint))
    return endpoint.map((entry) => normalizeEndpointValue(entry)) as Array<
      string | Record<string, unknown>
    >;
  return normalizeEndpointValue(endpoint) as Record<string, unknown>;
}

const canonicalJsonValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalJsonValue(entry)]),
    );
  }
  return value;
};

const serviceEndpointIdentity = (endpoint: ServiceEndpointArrayEntry): string =>
  JSON.stringify(canonicalJsonValue(endpoint));

export const normalizeAndValidateServiceEndpoint = (
  endpoint: ServiceEndpoint,
): ServiceEndpoint => {
  const normalized = normalizeServiceEndpoint(endpoint);
  if (Array.isArray(normalized)) {
    const identities = normalized.map(serviceEndpointIdentity);
    if (new Set(identities).size !== identities.length) {
      throw new Error("serviceEndpoint values must be unique");
    }
  }
  return normalized;
};

export const ServiceIdSchema = z.union([
  DIDURLSchema,
  URIStringSchema,
  RelativeURLSchema,
]);
export type ServiceId = z.infer<typeof ServiceIdSchema>;

/** Service */
export const ServiceSchema = z
  .object({
    id: ServiceIdSchema,
    type: z.union([z.string(), z.array(z.string())]),
    serviceEndpoint: ServiceEndpointSchema,
  })
  .check(
    z.refine((service) => {
      try {
        normalizeAndValidateServiceEndpoint(service.serviceEndpoint);
        return true;
      } catch {
        return false;
      }
    }, "serviceEndpoint values must be unique"),
  );
export type Service = z.infer<typeof ServiceSchema>;

/** DID Document (W3C DID Core 1.0 compliant - generic) */
export const DIDDocumentSchema = z.looseObject({
  "@context": z.union([z.string(), z.array(z.string())]),
  id: DIDStringSchema,
  alsoKnownAs: z.optional(z.array(URIStringSchema)),
  controller: z.optional(z.union([DIDStringSchema, z.array(DIDStringSchema)])),
  verificationMethod: z.optional(z.array(VerificationMethodSchema)),
  authentication: z.optional(
    z
      .array(DIDKeyIDSchema)
      .check(z.minLength(1, "authentication must contain at least one entry")),
  ),
  assertionMethod: z.optional(
    z
      .array(DIDKeyIDSchema)
      .check(z.minLength(1, "assertionMethod must contain at least one entry")),
  ),
  keyAgreement: z.optional(
    z
      .array(DIDKeyIDSchema)
      .check(z.minLength(1, "keyAgreement must contain at least one entry")),
  ),
  capabilityInvocation: z.optional(
    z
      .array(DIDKeyIDSchema)
      .check(
        z.minLength(1, "capabilityInvocation must contain at least one entry"),
      ),
  ),
  capabilityDelegation: z.optional(
    z
      .array(DIDKeyIDSchema)
      .check(
        z.minLength(1, "capabilityDelegation must contain at least one entry"),
      ),
  ),
  service: z.optional(z.array(ServiceSchema)),
});

export type DIDDocumentConsistencyIssue = {
  code:
    | "duplicateVerificationMethod"
    | "duplicateRelationship"
    | "danglingRelationship"
    | "duplicateService"
    | "duplicateServiceEndpoint";
  message: string;
  path: (string | number)[];
};

export class DIDDocumentConsistencyError extends Error {
  readonly issues: DIDDocumentConsistencyIssue[];

  constructor(issues: DIDDocumentConsistencyIssue[]) {
    super(
      issues
        .map((issue) =>
          issue.path.length > 0
            ? `${issue.message} at ${issue.path.join(".")}`
            : issue.message,
        )
        .join("; "),
    );
    this.name = "DIDDocumentConsistencyError";
    this.issues = issues;
  }
}

export function validateDIDDocumentConsistency(
  doc: DIDDocument,
  options: { normalizeServiceEndpoints?: boolean } = {},
): DIDDocument {
  const normalizedDoc: DIDDocument =
    options.normalizeServiceEndpoints === false || doc.service == null
      ? doc
      : {
          ...doc,
          service: doc.service.map((service) => ({
            ...service,
            serviceEndpoint: normalizeServiceEndpoint(service.serviceEndpoint),
          })),
        };

  const issues: DIDDocumentConsistencyIssue[] = [];
  const verificationMethods = normalizedDoc.verificationMethod ?? [];
  const seenVerificationMethodIds = new Map<string, number>();
  const canonicalizeKeyReference = (value: string): string =>
    resolveDIDURLReference(value, normalizedDoc.id, {
      allowExternalDID: true,
      allowExternalURL: true,
    });
  const canonicalizeServiceReference = (value: string): string =>
    resolveDIDURLReference(value, normalizedDoc.id, {
      allowExternalDID: true,
      allowExternalURL: true,
    });

  verificationMethods.forEach((vm, index) => {
    const canonicalId = canonicalizeKeyReference(vm.id);
    if (seenVerificationMethodIds.has(canonicalId)) {
      issues.push({
        code: "duplicateVerificationMethod",
        message: "verificationMethod ids must be unique",
        path: ["verificationMethod", index, "id"],
      });
    } else {
      seenVerificationMethodIds.set(canonicalId, index);
    }
  });

  const ensureRelationConsistency = (
    relationName:
      | "authentication"
      | "assertionMethod"
      | "keyAgreement"
      | "capabilityInvocation"
      | "capabilityDelegation",
  ) => {
    const relationValues = normalizedDoc[relationName];
    if (relationValues == null) return;
    const seen = new Set<string>();
    relationValues.forEach((value, index) => {
      const canonicalValue = canonicalizeKeyReference(value);
      if (seen.has(canonicalValue)) {
        issues.push({
          code: "duplicateRelationship",
          message: `${relationName} must not contain duplicate entries`,
          path: [relationName, index],
        });
        return;
      }
      seen.add(canonicalValue);
      if (!seenVerificationMethodIds.has(canonicalValue)) {
        issues.push({
          code: "danglingRelationship",
          message: `${relationName} references a verificationMethod id that does not exist`,
          path: [relationName, index],
        });
      }
    });
  };

  ensureRelationConsistency("authentication");
  ensureRelationConsistency("assertionMethod");
  ensureRelationConsistency("keyAgreement");
  ensureRelationConsistency("capabilityInvocation");
  ensureRelationConsistency("capabilityDelegation");

  const services = normalizedDoc.service ?? [];
  const seenServiceIds = new Set<string>();
  services.forEach((service, index) => {
    const canonicalServiceId = canonicalizeServiceReference(service.id);
    if (seenServiceIds.has(canonicalServiceId)) {
      issues.push({
        code: "duplicateService",
        message: "service ids must be unique",
        path: ["service", index, "id"],
      });
    } else {
      seenServiceIds.add(canonicalServiceId);
    }

    const endpoints = Array.isArray(service.serviceEndpoint)
      ? service.serviceEndpoint
      : [service.serviceEndpoint];
    const seenEndpoints = new Set<string>();
    endpoints.forEach((endpoint, endpointIndex) => {
      const identity = serviceEndpointIdentity(endpoint);
      if (seenEndpoints.has(identity)) {
        issues.push({
          code: "duplicateServiceEndpoint",
          message: "serviceEndpoint values must be unique",
          path: ["service", index, "serviceEndpoint", endpointIndex],
        });
      } else {
        seenEndpoints.add(identity);
      }
    });
  });

  if (issues.length > 0) {
    throw new DIDDocumentConsistencyError(issues);
  }
  return normalizedDoc;
}
export type DIDDocument = z.infer<typeof DIDDocumentSchema>;

/** DID Document Metadata */
const DateTimeStringSchema = z.iso.datetime({ offset: true, precision: 0 });

export const DIDDocumentMetadataSchema = z.looseObject({
  created: z.nullish(DateTimeStringSchema),
  updated: z.nullish(DateTimeStringSchema),
  deactivated: z.nullish(z.boolean()),
  versionId: z.nullish(z.string()),
  nextUpdate: z.nullish(z.string()),
  nextVersionId: z.nullish(z.string()),
  equivalentId: z.nullish(z.array(z.string())),
  canonicalId: z.nullish(z.string()),
});
export type DIDDocumentMetadata = z.infer<typeof DIDDocumentMetadataSchema>;

export const DIDDocumentRepresentationMediaTypesSchema = z.enum([
  "application/did+ld+json",
  "application/did+json",
]);

/** DID Document representation media types allowed in DID resolution metadata. */
export type DIDDocumentRepresentationMediaTypes = z.infer<
  typeof DIDDocumentRepresentationMediaTypesSchema
>;

export const DIDResolutionEnvelopeMediaTypesSchema = z.enum([
  "application/ld+json",
  "application/json",
]);

/** Media types for envelopes that carry DID Resolution Result objects. */
export type DIDResolutionEnvelopeMediaTypes = z.infer<
  typeof DIDResolutionEnvelopeMediaTypesSchema
>;

export const KnownDIDMediaTypesSchema = z.enum([
  "application/did+ld+json",
  "application/did+json",
  "application/ld+json",
  "application/json",
]);

/** Known DID Document representation and resolution envelope media types. */
export type KnownDIDMediaTypes = z.infer<typeof KnownDIDMediaTypesSchema>;

export const KnownDIDResolutionErrorCodeSchema = z.enum([
  "invalidDid",
  "internalError",
  "invalidPublicKey",
  "invalidPublicKeyLength",
  "invalidPublicKeyType",
  "methodNotSupported",
  "notAllowedCertificate",
  "notAllowedGlobalDuplicateKey",
  "notAllowedKeyType",
  "notAllowedLocalDerivedKey",
  "notAllowedLocalDuplicateKey",
  "notAllowedMethod",
  "notAllowedVerificationMethodType",
  "notFound",
  "representationNotSupported",
  "unsupportedPublicKeyType",
]);

/**
 * Known registered DID resolution metadata error codes.
 *
 * This enum is exported for callers that want registry-only validation. The
 * resolution result schema below uses the generic keyword schema instead so
 * resolver-specific extension keywords remain valid.
 *
 * Source: https://www.w3.org/TR/2024/NOTE-did-spec-registries-20240701/#error
 */
export type KnownDIDResolutionErrorCode = z.infer<
  typeof KnownDIDResolutionErrorCodeSchema
>;

export const DIDResolutionErrorCodeSchema = z.string().check(
  z.regex(/^[A-Za-z][A-Za-z0-9]*$/, {
    message: "DID resolution error must match [A-Za-z][A-Za-z0-9]*",
  }),
);

/**
 * DID resolution error keyword, including registered extension values.
 *
 * The resolution result schema intentionally validates this generic keyword
 * shape instead of the known enum so resolver-specific extension keywords remain
 * valid.
 */
export type DIDResolutionErrorCode = z.infer<
  typeof DIDResolutionErrorCodeSchema
>;

/** DID Resolution Result */
export const DIDResolutionResultSchema = z.looseObject({
  "@context": z.nullish(z.union([z.string(), z.array(z.string())])),
  didDocument: z.nullish(DIDDocumentSchema),
  didDocumentMetadata: DIDDocumentMetadataSchema,
  didResolutionMetadata: z.looseObject({
    contentType: z.nullish(DIDDocumentRepresentationMediaTypesSchema),
    error: z.nullish(DIDResolutionErrorCodeSchema),
  }),
});
export type DIDResolutionResult = z.infer<typeof DIDResolutionResultSchema>;

/** Parsing Helpers */
export const parseDIDDocument = (input: unknown) =>
  validateDIDDocumentConsistency(DIDDocumentSchema.parse(input));
export const parseDIDURL = (input: unknown) => DIDURLSchema.parse(input);
export const parseDIDKeyID = (input: unknown) => DIDKeyIDSchema.parse(input);
export const parseDID = (input: unknown) => DIDStringSchema.parse(input);
export const parseVerificationMethod = (input: unknown) =>
  VerificationMethodSchema.parse(input);
export const parseService = (input: unknown) => {
  const service = ServiceSchema.parse(input);
  return {
    ...service,
    serviceEndpoint: normalizeAndValidateServiceEndpoint(
      service.serviceEndpoint,
    ),
  };
};
export const parseDIDResolutionResult = (input: unknown) =>
  DIDResolutionResultSchema.parse(input);
export const parseVerificationMethodType = (input: unknown) =>
  VerificationMethodTypeSchema.parse(input);
export const parseVerificationMethodRelation = (input: unknown) =>
  VerificationMethodRelationTypeSchema.parse(input);

/** Creation Helpers */
export function createVerificationMethod(params: {
  id: string;
  type: VerificationMethodType;
  controller: string;
  publicKeyJwk: PublicKeyJwk;
}): VerificationMethod {
  return VerificationMethodSchema.parse(params);
}

export function createService(params: {
  id: string;
  type: string | string[];
  serviceEndpoint: ServiceEndpoint;
}): Service {
  const service = ServiceSchema.parse(params);
  return {
    ...service,
    serviceEndpoint: normalizeAndValidateServiceEndpoint(
      service.serviceEndpoint,
    ),
  };
}

export function createDIDDocument(params: {
  id: string;
  context?: string | string[];
  alsoKnownAs?: URIString[];
  controller?: string | string[];
  verificationMethod?: VerificationMethod[];
  authentication?: string[];
  assertionMethod?: string[];
  keyAgreement?: string[];
  capabilityInvocation?: string[];
  capabilityDelegation?: string[];
  service?: Service[];
}): DIDDocument {
  const doc = DIDDocumentSchema.parse({
    "@context": params.context ?? "https://www.w3.org/ns/did/v1",
    id: params.id,
    ...(params.alsoKnownAs === undefined
      ? {}
      : { alsoKnownAs: params.alsoKnownAs }),
    ...(params.controller === undefined
      ? {}
      : { controller: params.controller }),
    ...(params.verificationMethod === undefined
      ? {}
      : { verificationMethod: params.verificationMethod }),
    ...(params.authentication === undefined
      ? {}
      : { authentication: params.authentication }),
    ...(params.assertionMethod === undefined
      ? {}
      : { assertionMethod: params.assertionMethod }),
    ...(params.keyAgreement === undefined
      ? {}
      : { keyAgreement: params.keyAgreement }),
    ...(params.capabilityInvocation === undefined
      ? {}
      : { capabilityInvocation: params.capabilityInvocation }),
    ...(params.capabilityDelegation === undefined
      ? {}
      : { capabilityDelegation: params.capabilityDelegation }),
    ...(params.service === undefined ? {} : { service: params.service }),
  });
  return validateDIDDocumentConsistency(doc);
}
