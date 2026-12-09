import { createConstructorContext } from "@midnight-ntwrk/compact-runtime";
import { LedgerParameters } from "@midnightntwrk/ledger-v9";
import { DIDContract, witnesses } from "@midnightntwrk/midnight-did-contract";
import {
  type PublicDataProvider,
  SerializedContractState,
  SerializedLedgerParameters,
} from "@midnightntwrk/midnight-js-types";
import { describe, expect, it, vi } from "vitest";

import { type MidnightDIDBlockSelector, resolveAt } from "../resolution.js";

const address = "a".repeat(64);
const did = `did:midnight:devnet:${address}`;
const block = { hash: "b".repeat(64), height: 29, protocolVersion: 200 };
const offset = { type: "blockHash", blockHash: block.hash } as const;
const resolvedBlock = { hash: block.hash, height: block.height };

const setup = () => {
  const queryBlock = vi
    .fn<PublicDataProvider["queryBlock"]>()
    .mockResolvedValue(block);
  const queryContractState = vi
    .fn<PublicDataProvider["queryContractState"]>()
    .mockResolvedValue(null);
  return {
    config: { networkId: "devnet", ttlSeconds: 30 },
    publicDataProvider: { queryBlock, queryContractState },
  };
};

describe("resolveAt", () => {
  it("uses the observed hash for a height-pinned read and decodes the DID document", async () => {
    const providers = setup();
    const contract = new DIDContract.Contract(witnesses);
    const { currentContractState } = await contract.initialState(
      createConstructorContext(
        {
          secretKey: new Uint8Array(32).fill(1),
          recoverySecretKey: new Uint8Array(32).fill(2),
        },
        "0".repeat(64),
      ),
    );
    providers.publicDataProvider.queryContractState.mockResolvedValue({
      protocolVersion: block.protocolVersion,
      contractState: SerializedContractState.fromBytes(
        "v9",
        currentContractState.serialize(),
      ),
      ledgerParameters: SerializedLedgerParameters.fromBytes(
        "v9",
        LedgerParameters.initialParameters().serialize(),
      ),
    });

    const result = await resolveAt(providers, did, {
      blockHeight: block.height,
    });

    expect(result.didDocument?.id).toBe(did);
    expect(result.didResolutionMetadata).toEqual({});
    expect(result.resolvedBlock).toEqual(resolvedBlock);
    expect(
      providers.publicDataProvider.queryBlock,
    ).toHaveBeenCalledExactlyOnceWith({
      type: "blockHeight",
      blockHeight: block.height,
    });
    expect(
      providers.publicDataProvider.queryContractState,
    ).toHaveBeenCalledExactlyOnceWith(address, offset);
  });

  it("normalizes the requested hash and reports absence only at a confirmed indexed block", async () => {
    const providers = setup();

    const result = await resolveAt(providers, did, {
      blockHash: `0x${block.hash.toUpperCase()}`,
    });

    expect(result.didResolutionMetadata.error).toBe("notFound");
    expect(result.resolvedBlock).toEqual(resolvedBlock);
    expect(providers.publicDataProvider.queryBlock.mock.calls).toEqual([
      [offset],
      [offset],
    ]);
    expect(
      providers.publicDataProvider.queryContractState,
    ).toHaveBeenCalledExactlyOnceWith(address, offset);
  });

  it.each([null, { ...block, hash: "c".repeat(64) }])(
    "rejects a missing or mismatched block without reading state (%j)",
    async (response) => {
      const providers = setup();
      providers.publicDataProvider.queryBlock.mockResolvedValue(response);

      const result = await resolveAt(providers, did, { blockHash: block.hash });

      expect(result.didResolutionMetadata.error).toBe("internalError");
      expect(result.resolvedBlock).toBeUndefined();
      expect(
        providers.publicDataProvider.queryContractState,
      ).not.toHaveBeenCalled();
    },
  );

  it("treats a block dropped during a missing contract read as unavailable", async () => {
    const providers = setup();
    providers.publicDataProvider.queryBlock
      .mockResolvedValueOnce(block)
      .mockResolvedValueOnce(null);

    const result = await resolveAt(providers, did, {
      blockHeight: block.height,
    });

    expect(result.didResolutionMetadata.error).toBe("internalError");
    expect(result.resolvedBlock).toBeUndefined();
    expect(providers.publicDataProvider.queryBlock).toHaveBeenLastCalledWith(
      offset,
    );
  });

  it("maps provider failures to an inconclusive resolution error", async () => {
    const providers = setup();
    providers.publicDataProvider.queryContractState.mockRejectedValue(
      new Error("Index query unavailable"),
    );

    const result = await resolveAt(providers, did, { blockHash: block.hash });

    expect(result.didResolutionMetadata.error).toBe("internalError");
    expect(result.resolvedBlock).toBeUndefined();
  });

  it.each([
    undefined,
    {},
    { blockHash: "b" },
    { blockHeight: 2 ** 31 },
    { blockHeight: Number.MAX_SAFE_INTEGER + 1 },
    { blockHeight: -1 },
    { blockHeight: 0.5 },
    { blockHeight: 0, blockHash: block.hash },
  ])(
    "rejects invalid selectors before reaching the provider (%j)",
    async (selector) => {
      const providers = setup();

      const result = await resolveAt(
        providers,
        did,
        selector as MidnightDIDBlockSelector,
      );

      expect(result.didResolutionMetadata.error).toBe("invalidOptions");
      expect(providers.publicDataProvider.queryBlock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["did:bad", "invalidDid"],
    [`did:midnight:preview:${address}`, "methodNotSupported"],
  ])(
    "rejects unsupported DID requests before reaching the provider (%s)",
    async (subject, error) => {
      const providers = setup();

      const result = await resolveAt(providers, subject, {
        blockHash: block.hash,
      });

      expect(result.didResolutionMetadata.error).toBe(error);
      expect(providers.publicDataProvider.queryBlock).not.toHaveBeenCalled();
    },
  );
});
