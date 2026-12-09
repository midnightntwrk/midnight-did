import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { unshieldedToken } from "@midnightntwrk/ledger-v9";
import type { Logger } from "pino";
import * as Rx from "rxjs";
import {
  DockerComposeEnvironment,
  GenericContainer,
  type StartedDockerComposeEnvironment,
  type StartedTestContainer,
  Wait,
} from "testcontainers";
import { expect } from "vitest";

import {
  type Config,
  currentDir,
  StandaloneConfig,
  TestnetRemoteConfig,
} from "../config.js";
import * as api from "../index.js";

const GENESIS_MINT_WALLET_SEED =
  "0000000000000000000000000000000000000000000000000000000000000001";
const PROOF_SERVER_IMAGE =
  process.env.PROOF_SERVER_IMAGE ?? "midnightntwrk/proof-server:9.0.1";

export interface TestConfiguration {
  seed: string;
  entrypoint: string;
  dappConfig: Config;
  psMode: string;
  cacheFileName: string;
}

export class LocalTestConfig implements TestConfiguration {
  seed = GENESIS_MINT_WALLET_SEED;
  entrypoint = "dist/standalone.js";
  psMode = "undeployed";
  cacheFileName = "";
  dappConfig = new StandaloneConfig();
}

export function parseArgs(required: string[]): TestConfiguration {
  let entry = "";
  if (required.includes("entry")) {
    if (process.env.TEST_ENTRYPOINT !== undefined) {
      entry = process.env.TEST_ENTRYPOINT;
    } else {
      throw new Error("TEST_ENTRYPOINT environment variable is not defined.");
    }
  }

  let seed = "";
  if (required.includes("seed")) {
    if (process.env.TEST_WALLET_SEED !== undefined) {
      seed = process.env.TEST_WALLET_SEED;
    } else {
      throw new Error("TEST_WALLET_SEED environment variable is not defined.");
    }
  }

  let cfg: Config = new TestnetRemoteConfig();
  let env = "";
  let psMode = "undeployed";
  let cacheFileName = "";
  if (required.includes("env")) {
    if (process.env.TEST_ENV !== undefined) {
      env = process.env.TEST_ENV;
    } else {
      throw new Error("TEST_ENV environment variable is not defined.");
    }
    switch (env) {
      case "testnet":
        cfg = new TestnetRemoteConfig();
        psMode = "testnet";
        cacheFileName = `${seed.substring(0, 7)}-${psMode}.state`;
        break;
      default:
        throw new Error(`Unknown env value=${env}`);
    }
  }

  return {
    seed,
    entrypoint: entry,
    dappConfig: cfg,
    psMode,
    cacheFileName,
  };
}

export class TestEnvironment {
  private readonly logger: Logger;
  private env: StartedDockerComposeEnvironment | undefined;
  private container: StartedTestContainer | undefined;
  private walletCtx: api.MidnightDIDWalletContext | undefined;
  private testConfig: TestConfiguration;
  private composeFile = "standalone.yml";
  private composeProjectName = "";
  private composeResolved = path.join(currentDir, "standalone.yml");
  private privateStateRoot: string | undefined;

  constructor(logger: Logger) {
    this.logger = logger;
    this.testConfig = new LocalTestConfig();
  }

  start = async (): Promise<TestConfiguration> => {
    if (process.env.RUN_ENV_TESTS === "true") {
      this.testConfig = parseArgs(["seed", "env"]);
      this.logger.info("Proof server starting...");
      this.container = await TestEnvironment.getProofServerContainer(
        this.testConfig.psMode,
      );
      this.testConfig.dappConfig = {
        ...this.testConfig.dappConfig,
        proofServer: `http://${this.container.getHost()}:${this.container.getMappedPort(6300).toString()}`,
      };
    } else {
      this.testConfig = new LocalTestConfig();
      this.logger.info("Test containers starting...");
      const resolvedCompose = this.resolveComposeFile(process.env.COMPOSE_FILE);
      this.composeFile = resolvedCompose.relativePath;
      this.composeResolved = resolvedCompose.absolutePath;
      this.composeProjectName = `did-api-test-${randomUUID()}`;
      this.logger.info(
        {
          projectName: this.composeProjectName,
          composeFile: this.composeResolved,
        },
        "Starting isolated DID API test project",
      );
      if (this.composeResolved !== path.resolve(currentDir, this.composeFile)) {
        this.logger.warn(
          {
            requestedComposeFile: process.env.COMPOSE_FILE,
            resolvedComposeFile: this.composeResolved,
            currentDir,
          },
          "Resolved COMPOSE_FILE to a valid absolute path",
        );
      }
      const dockerEnv = new DockerComposeEnvironment(
        currentDir,
        this.composeResolved,
      )
        .withProjectName(this.composeProjectName)
        .withWaitStrategy(
          "proof-server-1",
          Wait.forHttp("/version", 6300).withStartupTimeout(180000),
        )
        .withWaitStrategy(
          "indexer-1",
          Wait.forHealthCheck().withStartupTimeout(180000),
        );
      if (process.env.COMPOSE_FILE) {
        dockerEnv
          .withWaitStrategy(
            "did-proof-server",
            Wait.forHttp("/version", 6300).withStartupTimeout(180000),
          )
          .withWaitStrategy(
            "did-indexer",
            Wait.forHealthCheck().withStartupTimeout(180000),
          );
      }
      this.env = await dockerEnv.up();

      this.testConfig.dappConfig = {
        ...this.testConfig.dappConfig,
        indexer: TestEnvironment.mapContainerPort(
          this.env,
          this.testConfig.dappConfig.indexer,
          "indexer",
        ),
        indexerWS: TestEnvironment.mapContainerPort(
          this.env,
          this.testConfig.dappConfig.indexerWS,
          "indexer",
        ),
        node: TestEnvironment.mapContainerPort(
          this.env,
          this.testConfig.dappConfig.node,
          "node",
        ),
        proofServer: TestEnvironment.mapContainerPort(
          this.env,
          this.testConfig.dappConfig.proofServer,
          "proof-server",
        ),
      };
    }
    this.privateStateRoot = mkdtempSync(
      path.join(tmpdir(), "midnight-did-api-"),
    );
    this.testConfig.dappConfig = {
      ...this.testConfig.dappConfig,
      midnightDbName: path.join(this.privateStateRoot, "state"),
    };
    this.logger.info("Test containers started");
    return this.testConfig;
  };

  static mapContainerPort = (
    env: StartedDockerComposeEnvironment,
    url: string,
    serviceName: string,
  ) => {
    const mappedUrl = new URL(url);
    let container: StartedTestContainer;
    try {
      container = env.getContainer(`${serviceName}-1`);
    } catch (error) {
      if (!process.env.COMPOSE_FILE) throw error;
      container = env.getContainer(`did-${serviceName}`);
    }
    mappedUrl.port = String(container.getFirstMappedPort());
    return mappedUrl.toString().replace(/\/+$/, "");
  };

  static getProofServerContainer = async (env: string) =>
    await new GenericContainer(PROOF_SERVER_IMAGE)
      .withExposedPorts(6300)
      .withCommand([`midnight-proof-server --network ${env}`])
      .withEnvironment({ RUST_BACKTRACE: "full" })
      .withWaitStrategy(
        Wait.forHttp("/version", 6300).withStartupTimeout(180000),
      )
      .start();

  shutdown = async () => {
    try {
      if (this.walletCtx !== undefined) {
        await this.walletCtx.wallet.stop();
      }
      if (this.env !== undefined) {
        this.logger.info("Test containers closing");
        await this.env.down({ removeVolumes: false, timeout: 30_000 });
        this.composeProjectName = "";
      }
      if (this.container !== undefined) {
        this.logger.info("Test container closing");
        await this.container.stop();
      }
    } finally {
      if (this.composeProjectName !== "") {
        const result = spawnSync(
          "bash",
          [
            path.resolve(currentDir, "../../scripts/cleanup-test-infra.sh"),
            this.composeProjectName,
            this.composeResolved,
          ],
          {
            cwd: currentDir,
            encoding: "utf8",
            timeout: 30_000,
            killSignal: "SIGKILL",
          },
        );
        if (result.status !== 0) {
          this.logger.warn(
            {
              projectName: this.composeProjectName,
              composeFile: this.composeFile,
              status: result.status,
              error: result.error?.message,
              stderr: result.stderr,
              stdout: result.stdout,
            },
            "Best-effort docker compose cleanup failed",
          );
        }
      }
      if (this.privateStateRoot !== undefined) {
        rmSync(this.privateStateRoot, { recursive: true, force: true });
        this.privateStateRoot = undefined;
      }
    }
  };

  private resolveComposeFile = (requestedComposeFile?: string) => {
    const defaultFile = path.join(currentDir, "standalone.yml");

    const candidates = [];
    if (
      requestedComposeFile !== undefined &&
      requestedComposeFile.trim() !== ""
    ) {
      candidates.push(requestedComposeFile.trim());
    }
    candidates.push("standalone.yml");

    for (const candidate of candidates) {
      const resolved = path.isAbsolute(candidate)
        ? candidate
        : path.resolve(currentDir, candidate);
      if (existsSync(resolved)) {
        return {
          absolutePath: resolved,
          relativePath: path.relative(currentDir, resolved),
        };
      }
      if (candidate === "standalone.yml" && !requestedComposeFile) {
        continue;
      }
      this.logger.warn(
        {
          requestedComposeFile: candidate,
          expectedPath: resolved,
          workingDirectory: currentDir,
        },
        "Ignoring missing compose file; falling back to standalone.yml",
      );
    }

    if (existsSync(defaultFile)) {
      return {
        absolutePath: defaultFile,
        relativePath: "standalone.yml",
      };
    }

    throw new Error(
      `Unable to locate DID API compose file. Tried: ${candidates.join(", ")}.`,
    );
  };

  getWallet = async () => {
    this.logger.info("Setting up wallet");
    this.walletCtx = await api.buildWalletAndWaitForFunds(
      this.testConfig.dappConfig,
      this.testConfig.seed,
    );
    expect(this.walletCtx).not.toBeNull();

    const state = await Rx.firstValueFrom(this.walletCtx.wallet.state());
    const balance = state.unshielded.balances[unshieldedToken().raw] ?? 0n;
    expect(balance).toBeGreaterThan(0n);

    // Register for dust generation
    await api.registerForDustGeneration(
      this.walletCtx.wallet,
      this.walletCtx.unshieldedKeystore,
      {
        indexedBlockTime: api.createIndexerIndexedBlockTime(
          this.testConfig.dappConfig.indexer,
        ),
        timeoutMs: 120_000,
      },
    );

    return this.walletCtx;
  };
}
