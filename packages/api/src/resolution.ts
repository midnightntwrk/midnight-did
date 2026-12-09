import {
  MidnightDIDDocument,
  type MidnightDIDRepresentationResult as ResolverDIDRepresentationResult,
  type MidnightDIDResolutionOptions as ResolverDIDResolutionOptions,
  type MidnightDIDResolutionResult as ResolverDIDResolutionResult,
  MidnightDIDResolver,
} from "@midnightntwrk/midnight-did";
import {
  type MidnightNetwork,
  parseContractAddress,
} from "@midnightntwrk/midnight-did/midnight";
import { type DIDDocumentMetadata } from "@midnightntwrk/midnight-did-domain";
import type {
  BlockHashConfig,
  BlockHeightConfig,
} from "@midnightntwrk/midnight-js-types";

import { getLogger } from "./api-logger.js";
import { getDidSubject, getProviderMidnightNetwork } from "./did-subject.js";
import { getMidnightDIDLedgerState } from "./ledger-state.js";
import { BigIntReplacer } from "./logger-utils.js";
import {
  type DeployedMidnightDIDContract,
  type MidnightDIDProviders,
} from "./types.js";

const createResolver = (
  providers: MidnightDIDProviders,
  network: MidnightNetwork,
): MidnightDIDResolver =>
  new MidnightDIDResolver({
    expectedNetwork: network,
    ledgerReader: async (ledgerContractAddress) =>
      await getMidnightDIDLedgerState(
        providers,
        parseContractAddress(ledgerContractAddress),
      ),
  });

export const resolve = async (
  providers: MidnightDIDProviders,
  didContract: DeployedMidnightDIDContract,
): Promise<{
  didDocument: MidnightDIDDocument;
  didDocumentMetadata: DIDDocumentMetadata;
} | null> => {
  const network = getProviderMidnightNetwork(providers);
  const contractAddress = didContract.deployTxData.public.contractAddress;
  const resolver = createResolver(providers, network);
  const result = await resolver.resolveResult(
    getDidSubject(didContract, network),
  );
  if (result === null) {
    getLogger().info(
      `There is no Midnight DID contract deployed at ${contractAddress}.`,
    );
    return null;
  }
  getLogger().info(
    `MidnightDID Resolution Result:\n      ${JSON.stringify(
      result,
      BigIntReplacer,
      2,
    )}`,
  );
  return result;
};

export type MidnightDIDResolutionResult = ResolverDIDResolutionResult;

export type MidnightDIDBlockSelector =
  | { readonly blockHash: string; readonly blockHeight?: never }
  | { readonly blockHeight: number; readonly blockHash?: never };

export type MidnightDIDResolutionAtResult = MidnightDIDResolutionResult & {
  readonly resolvedBlock?: { readonly hash: string; readonly height: number };
};

type HistoricalResolutionProviders = Pick<MidnightDIDProviders, "config"> & {
  readonly publicDataProvider: Pick<
    MidnightDIDProviders["publicDataProvider"],
    "queryBlock" | "queryContractState"
  >;
};

const normalizeBlockHash = (hash: unknown): string | null =>
  typeof hash === "string" && /^(?:0x)?[0-9a-f]{64}$/iu.test(hash)
    ? hash.replace(/^0x/iu, "").toLowerCase()
    : null;

// The Midnight indexer exposes BlockOffset.height as a GraphQL Int.
const MAX_INDEXER_BLOCK_HEIGHT = 2 ** 31 - 1;
const validBlockHeight = (height: number): boolean =>
  Number.isInteger(height) && height >= 0 && height <= MAX_INDEXER_BLOCK_HEIGHT;

const blockOffset = (
  selector: MidnightDIDBlockSelector,
): BlockHashConfig | BlockHeightConfig | null => {
  if (selector == null || typeof selector !== "object") return null;
  const { blockHash, blockHeight } = selector;
  if (blockHash !== undefined && blockHeight === undefined) {
    const hash = normalizeBlockHash(blockHash);
    return hash === null ? null : { type: "blockHash", blockHash: hash };
  }
  if (
    blockHeight !== undefined &&
    blockHash === undefined &&
    validBlockHeight(blockHeight)
  ) {
    return { type: "blockHeight", blockHeight };
  }
  return null;
};

/** Reads historical DID state through the configured trusted provider. */
export const resolveAt = async (
  providers: HistoricalResolutionProviders,
  did: string,
  selector: MidnightDIDBlockSelector,
): Promise<MidnightDIDResolutionAtResult> => {
  const offset = blockOffset(selector);
  if (offset === null) {
    return {
      didDocument: null,
      didDocumentMetadata: {},
      didResolutionMetadata: { error: "invalidOptions" },
    };
  }

  let resolvedBlock: MidnightDIDResolutionAtResult["resolvedBlock"];
  const resolver = new MidnightDIDResolver({
    expectedNetwork: getProviderMidnightNetwork(providers),
    ledgerReader: async (address) => {
      const block = await providers.publicDataProvider.queryBlock(offset);
      const hash = block === null ? null : normalizeBlockHash(block.hash);
      if (
        block === null ||
        hash === null ||
        !validBlockHeight(block.height) ||
        (offset.type === "blockHash" && hash !== offset.blockHash) ||
        (offset.type === "blockHeight" && block.height !== offset.blockHeight)
      ) {
        throw new Error(
          "The requested block is unavailable from the DID provider",
        );
      }

      const pinnedBlock: BlockHashConfig = {
        type: "blockHash",
        blockHash: hash,
      };
      const state = await getMidnightDIDLedgerState(
        providers,
        parseContractAddress(address),
        pinnedBlock,
      );
      if (state === null) {
        // A missing contract read also returns null after a block is dropped.
        const confirmedBlock =
          await providers.publicDataProvider.queryBlock(pinnedBlock);
        if (
          confirmedBlock === null ||
          normalizeBlockHash(confirmedBlock.hash) !== hash ||
          confirmedBlock.height !== block.height
        ) {
          throw new Error(
            "The requested block became unavailable during DID resolution",
          );
        }
      }
      resolvedBlock = { hash, height: block.height };
      return state;
    },
  });
  const result = await resolver.resolveDIDResolutionResult(did);
  return resolvedBlock === undefined ? result : { ...result, resolvedBlock };
};

export const resolveDIDResolutionResult = async (
  providers: MidnightDIDProviders,
  didContract: DeployedMidnightDIDContract,
): Promise<MidnightDIDResolutionResult> => {
  const network = getProviderMidnightNetwork(providers);
  const resolver = createResolver(providers, network);
  return await resolver.resolveDIDResolutionResult(
    getDidSubject(didContract, network),
  );
};

export type MidnightDIDRepresentationResult = ResolverDIDRepresentationResult;
export type MidnightDIDResolutionOptions = ResolverDIDResolutionOptions;

export const resolveRepresentation = async (
  providers: MidnightDIDProviders,
  didContract: DeployedMidnightDIDContract,
  options?: MidnightDIDResolutionOptions,
): Promise<MidnightDIDRepresentationResult> => {
  const network = getProviderMidnightNetwork(providers);
  const resolver = createResolver(providers, network);
  return await resolver.resolveRepresentation(
    getDidSubject(didContract, network),
    options,
  );
};
