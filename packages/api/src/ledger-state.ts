import { ContractState } from "@midnight-ntwrk/compact-runtime";
import {
  type ContractAddress,
  parseContractAddress,
} from "@midnightntwrk/midnight-did/midnight";
import { DIDContract } from "@midnightntwrk/midnight-did-contract";
import type { BlockHashConfig } from "@midnightntwrk/midnight-js-types";
import { assertIsContractAddress } from "@midnightntwrk/midnight-js-utils";

import { getLogger } from "./api-logger.js";
import {
  type DeployedMidnightDIDContract,
  type MidnightDIDProviders,
} from "./types.js";

export const getMidnightDIDLedgerState = async (
  providers: {
    readonly publicDataProvider: Pick<
      MidnightDIDProviders["publicDataProvider"],
      "queryContractState"
    >;
  },
  contractAddress: ContractAddress,
  block?: BlockHashConfig,
): Promise<DIDContract.Ledger | null> => {
  assertIsContractAddress(contractAddress);
  getLogger().info("Checking MidnightDID contract ledger state...");
  const read =
    block === undefined
      ? await providers.publicDataProvider.queryContractState(contractAddress)
      : await providers.publicDataProvider.queryContractState(
          contractAddress,
          block,
        );
  if (read == null) return null;
  const contractState = read.contractState.deserialize({ v9: ContractState });
  return DIDContract.ledger(contractState.data);
};

export const requireMidnightDIDLedgerState = async (
  providers: MidnightDIDProviders,
  contractAddress: ContractAddress,
): Promise<DIDContract.Ledger> => {
  const didState = await getMidnightDIDLedgerState(providers, contractAddress);
  if (!didState) {
    throw new Error("Cannot query DID state");
  }
  return didState;
};

export const requireDeployedMidnightDIDLedgerState = async (
  providers: MidnightDIDProviders,
  didContract: DeployedMidnightDIDContract,
): Promise<DIDContract.Ledger> =>
  await requireMidnightDIDLedgerState(
    providers,
    parseContractAddress(didContract.deployTxData.public.contractAddress),
  );
