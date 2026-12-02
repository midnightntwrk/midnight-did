import assert from "node:assert/strict";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  assertCurrentBaselineMatchesEvidence,
  buildCompatibilityPage,
  generateCompatibilityMarkdown,
  loadCompatibilityBaselines,
  readCurrentCompatibilityEvidence,
} from "./sync-compatibility.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const evidenceFixturePaths = [
  ".nvmrc",
  ".github/workflows/ci.yml",
  ".github/workflows/publish.yml",
  ".github/workflows/quality.yml",
  "package.json",
  "packages/api/package.json",
  "packages/api/src/test/commons.ts",
  "packages/api/standalone-latest.yml",
  "packages/api/standalone.yml",
  "packages/contract/package.json",
  "packages/contract/src/did.compact",
  "packages/did/package.json",
  "packages/domain/package.json",
  "packages/jubjub-schnorr/package.json",
  "packages/jubjub-schnorr/src/jubjub-schnorr.compact",
  "proof-server-bootstrap/bootstrap.py",
];

const evidenceFixture = async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "did-compatibility-test-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  await Promise.all(
    evidenceFixturePaths.map(async (relativePath) => {
      const target = path.join(root, relativePath);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(repoRoot, relativePath), target);
    }),
  );
  return root;
};

const updateManifest = async (root, relativePath, update) => {
  const filePath = path.join(root, relativePath);
  const manifest = JSON.parse(await readFile(filePath, "utf8"));
  update(manifest);
  await writeFile(filePath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
};

const replaceFixtureText = async (root, relativePath, before, after) => {
  const filePath = path.join(root, relativePath);
  const source = await readFile(filePath, "utf8");
  assert.ok(
    source.includes(before),
    `Expected ${relativePath} to contain fixture text`,
  );
  await writeFile(filePath, source.replace(before, after), "utf8");
};

test("extracts the current compatibility row from repository evidence", async () => {
  const evidence = await readCurrentCompatibilityEvidence();

  assert.equal(evidence.version, "0.6.0");
  assert.equal(evidence.nodeMajor, "24");
  assert.equal(evidence.pnpm, "10.34.9");
  assert.equal(evidence.compactCompiler, "0.36.0");
  assert.equal(evidence.didLanguagePragma, ">= 0.20");
  assert.equal(evidence.jubjubLanguagePragma, ">= 0.22");
  assert.equal(evidence.compactRuntime, "0.21.0");
  assert.equal(evidence.compactJs, "3.0.2");
  assert.equal(evidence.ledger, "@midnightntwrk/ledger-v9@1.0.2");
  assert.equal(evidence.midnightJsFamily, "5.0.3");
  assert.equal(evidence.proofServer, "midnightntwrk/proof-server:9.0.1");
  assert.equal(evidence.nodeImage, "midnightntwrk/midnight-node:2.1.101");
  assert.equal(
    evidence.indexerImage,
    "midnightntwrk/indexer-standalone:4.4.101",
  );
  assert.deepEqual(
    new Set(Object.values(evidence.packageVersions)),
    new Set(["0.6.0"]),
  );
});

test("fails when duplicated authoritative current pins disagree", async (t) => {
  const cases = [
    {
      name: "Compact compiler workflow constants",
      mutate: (root) =>
        replaceFixtureText(
          root,
          ".github/workflows/quality.yml",
          "COMPACT_COMPILER_VERSION: 0.36.0",
          "COMPACT_COMPILER_VERSION: 0.36.1",
        ),
      error: /Compact compiler pins disagree/u,
    },
    {
      name: "ledger package manifests",
      mutate: (root) =>
        updateManifest(root, "packages/api/package.json", (manifest) => {
          manifest.dependencies["@midnightntwrk/ledger-v9"] = "1.0.1";
        }),
      error: /dependency @midnightntwrk\/ledger-v9 pins disagree/u,
    },
    {
      name: "Midnight JS package manifests",
      mutate: (root) =>
        updateManifest(root, "packages/api/package.json", (manifest) => {
          manifest.dependencies["@midnightntwrk/midnight-js-contracts"] =
            "4.0.3";
        }),
      error: /Midnight JS package family pins disagree/u,
    },
    {
      name: "wallet SDK package manifests",
      mutate: (root) =>
        updateManifest(root, "packages/api/package.json", (manifest) => {
          manifest.dependencies["@midnightntwrk/wallet-sdk-dust-wallet"] =
            "3.0.1";
        }),
      error:
        /wallet SDK dependency @midnightntwrk\/wallet-sdk-dust-wallet pins disagree/u,
    },
    {
      name: "Compact runtime package manifests",
      mutate: (root) =>
        updateManifest(root, "packages/domain/package.json", (manifest) => {
          manifest.dependencies["@midnight-ntwrk/compact-runtime"] = "0.16.1";
        }),
      error: /dependency @midnight-ntwrk\/compact-runtime pins disagree/u,
    },
    {
      name: "midnight node runtime defaults",
      mutate: (root) =>
        replaceFixtureText(
          root,
          "packages/api/standalone-latest.yml",
          "midnightntwrk/midnight-node:2.1.101",
          "midnightntwrk/midnight-node:2.1.102",
        ),
      error: /Midnight node defaults pins disagree/u,
    },
    {
      name: "indexer runtime defaults",
      mutate: (root) =>
        replaceFixtureText(
          root,
          "packages/api/standalone.yml",
          "midnightntwrk/indexer-standalone:4.4.101",
          "midnightntwrk/indexer-standalone:4.4.102",
        ),
      error: /indexer defaults pins disagree/u,
    },
    {
      name: "proof-server runtime defaults",
      mutate: (root) =>
        replaceFixtureText(
          root,
          "packages/api/standalone-latest.yml",
          "midnightntwrk/proof-server:9.0.1",
          "midnightntwrk/proof-server:9.0.2",
        ),
      error: /proof-server defaults pins disagree/u,
    },
    {
      name: "proof-server bootstrap source",
      mutate: (root) =>
        replaceFixtureText(
          root,
          "proof-server-bootstrap/bootstrap.py",
          "midnightntwrk/proof-server:9.0.1",
          "midnightntwrk/proof-server:9.0.2",
        ),
      error: /proof-server defaults pins disagree/u,
    },
  ];

  for (const fixtureCase of cases) {
    await t.test(fixtureCase.name, async (subtest) => {
      const root = await evidenceFixture(subtest);
      await fixtureCase.mutate(root);
      await assert.rejects(
        () => readCurrentCompatibilityEvidence(root),
        fixtureCase.error,
      );
    });
  }
});

test("loads the reviewed baseline from its repository-relative data file", async () => {
  const source = await loadCompatibilityBaselines();

  assert.equal(source.currentRelease, "1.0.0");
  assert.equal(source.baselines.at(-1).version, source.currentRelease);
  assert.equal(source.baselines[0].nodeTestedVersion, null);
  const stable = source.baselines.at(-1);
  assert.equal(stable.releaseTag, "v1.0.0");
  assert.equal(stable.sourceCommit, "1a8142ef572990c61235186f59d7820d74085501");
  assert.equal(stable.nodeTestedVersion, "24.22.3");
  assert.equal(stable.nodeTestedRun, "46899220184");
  assert.equal(stable.sourceManifestVersion, "0.6.0");
  assert.match(stable.status, /^Published stable release — /u);
  assert.equal(
    source.baselines.at(-1).nodeImage,
    "midnightntwrk/midnight-node:2.1.101",
  );
  assert.equal(
    source.baselines.at(-1).indexerImage,
    "midnightntwrk/indexer-standalone:4.4.101",
  );
  assert.equal(
    source.baselines.at(-1).testedTopology,
    "Disposable GitHub-hosted standalone (node + indexer + proof server)",
  );
  assert.equal(source.baselines.at(-1).testedNetwork, "undeployed");
  assert.equal(stable.nodeLocalTestedVersion, null);
  assert.equal(source.baselines[0].nodeImage, null);
  assert.equal(source.baselines[0].indexerImage, null);
});

test("fails closed when a current repository pin drifts from reviewed baseline data", async () => {
  const evidence = await readCurrentCompatibilityEvidence();
  const source = await loadCompatibilityBaselines();
  const current = source.baselines.find(
    ({ version }) => version === source.currentRelease,
  );
  const drifted = structuredClone(evidence);
  drifted.compactCompiler = "0.31.2";

  assert.throws(
    () => assertCurrentBaselineMatchesEvidence(drifted, current),
    /stale for: compactCompiler/u,
  );
});

test("generated compatibility page records status semantics and 0.5 manifest caveat", async () => {
  const { content } = await buildCompatibilityPage();

  assert.match(
    content,
    /\*\*published historical baseline\*\*\s+records the exact DID package/u,
  );
  assert.match(
    content,
    /Compatibility reference\*\* records a\s+legacy release/u,
  );
  assert.match(content, /no continuing-support implication/u);
  assert.match(content, /v0\.5\.0.*a14267cec3c1ab7e00bb0f058a54267d913a321b/u);
  assert.match(content, /v0\.6\.0.*8f788e2ef5652fa7f9cfdc71a3cac40d5f3683bf/u);
  assert.match(content, /@midnight-ntwrk\/midnight-did@0\.5\.0/u);
  assert.match(content, /@midnight-ntwrk\/midnight-did@0\.6\.0/u);
  assert.match(content, /@midnight-ntwrk\/midnight-did@0\.7\.0/u);
  assert.doesNotMatch(content, /@midnightntwrk\/midnight-did@0\.[567]\.0/u);
  assert.match(
    content,
    /v0\.7\.0.*commit\/4e7f6b0f69bf4e2c8506a9693f8d0c3dfe68e550/u,
  );
  assert.doesNotMatch(content, /\/commit\/v0\.7\.0/u);
  assert.match(content, /source tag reports version\n`0\.4\.0`/u);
  assert.match(content, /does not infer\nsupport for newer Node/u);
  assert.match(content, /Node CI selector/u);
  assert.match(
    content,
    /Published stable release — .*\/actions\/runs\/46899220184/u,
  );
  assert.match(content, /@midnightntwrk\/midnight-did@1\.0\.0`/u);
  assert.match(
    content,
    /v1\.0\.0.*commit\/1a8142ef572990c61235186f59d7820d74085501/u,
  );
  assert.match(
    content,
    /releases\/download\/v1\.0\.0\/midnight-did-zk-artifacts-1\.0\.0\.tar\.gz/u,
  );
  assert.match(content, /@midnightntwrk\/midnight-did@1\.0\.0-rc3/u);
  assert.match(
    content,
    /v1\.0\.0-rc3.*commit\/008a8aba720d6e973bb318958c84b6676f689271/u,
  );
  assert.match(
    content,
    /releases\/download\/v1\.0\.0-rc3\/midnight-did-zk-artifacts-1\.0\.0-rc3\.tar\.gz/u,
  );
  assert.match(
    content,
    /standalone deploy and update verified.*\/actions\/runs\/46623034379/u,
  );
  assert.match(content, /Exact patch not retained/u);
  assert.match(content, /24\.20\.0.*35322501440/u);
  assert.match(content, /major-only Node CI selector is not an exact/u);
  assert.match(content, /MIDNIGHT_DID_API_VERSION.*0\.7\.0/su);
  assert.match(content, /Midnight node image/u);
  assert.match(content, /midnightntwrk\/midnight-node:2\.1\.101/u);
  assert.match(content, /Indexer source image/u);
  assert.match(content, /midnightntwrk\/indexer-standalone:4\.4\.101/u);
  assert.match(content, /Tested topology/u);
  assert.match(content, /Disposable GitHub-hosted standalone/u);
  assert.match(content, /Tested network/u);
  assert.match(content, /Local Node runtime evidence/u);
  assert.match(content, /Not retained/u);
});

test("rejects missing and malformed scopes in historical and prerelease rows", async () => {
  const source = await loadCompatibilityBaselines();
  for (const version of ["0.6.0", "1.0.0-rc3"]) {
    for (const packageScope of [
      undefined,
      null,
      "",
      "midnightntwrk",
      "@midnightntwrk/extra",
    ]) {
      const baselines = source.baselines.map((baseline) =>
        baseline.version === version ? { ...baseline, packageScope } : baseline,
      );
      assert.throws(
        () => generateCompatibilityMarkdown(baselines, source.currentRelease),
        { message: `Invalid npm package scope for baseline ${version}` },
      );
    }
  }
});

test("committed compatibility page matches generated repository evidence", async () => {
  const [{ content }, committed] = await Promise.all([
    buildCompatibilityPage(),
    readFile("docs-site/guide/compatibility.md", "utf8"),
  ]);

  assert.equal(committed, content);
});
