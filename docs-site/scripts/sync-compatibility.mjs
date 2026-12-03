import { mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repoRoot = resolve(dirname(scriptPath), "..", "..");
const currentPackageScope = "@midnightntwrk";
const packageWorkspaces = [
  ["api", "midnight-did-api"],
  ["domain", "midnight-did-domain"],
  ["did", "midnight-did"],
  ["jubjub-schnorr", "midnight-did-jubjub-schnorr"],
  ["contract", "midnight-did-contract"],
];

const readJson = async (filePath) =>
  JSON.parse(await readFile(filePath, "utf8"));

const requiredMatch = (source, pattern, label) => {
  const match = pattern.exec(source);
  if (!match) throw new Error(`Cannot extract ${label}`);
  return match[1];
};

const dependencySections = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

const dependencyPins = (manifests, predicate) =>
  manifests.flatMap(({ manifest, source }) =>
    dependencySections.flatMap((section) =>
      Object.entries(manifest[section] ?? {})
        .filter(([name]) => predicate(name))
        .map(([name, version]) => ({
          name,
          source: `${source}:${section}`,
          version,
        })),
    ),
  );

const consistentPin = (pins, label) => {
  if (pins.length === 0) throw new Error(`Cannot find ${label}`);
  if (new Set(pins.map(({ version }) => version)).size !== 1) {
    throw new Error(
      `${label} pins disagree: ${pins
        .map(({ name, source, version }) => `${source} ${name}=${version}`)
        .join(", ")}`,
    );
  }
  return pins[0].version;
};

const exactDependency = (manifests, packageName) =>
  consistentPin(
    dependencyPins(manifests, (name) => name === packageName),
    `dependency ${packageName}`,
  );

const exactDependencyFamily = (manifests, prefix, label) =>
  consistentPin(
    dependencyPins(manifests, (name) => name.startsWith(prefix)),
    label,
  );

const exactDependencyMap = (manifests, prefix, label) => {
  const pins = dependencyPins(manifests, (name) => name.startsWith(prefix));
  if (pins.length === 0) throw new Error(`Cannot find ${label}`);
  const names = [...new Set(pins.map(({ name }) => name))].sort();
  return Object.fromEntries(
    names.map((name) => [
      name.slice(prefix.length),
      consistentPin(
        pins.filter((pin) => pin.name === name),
        `${label} dependency ${name}`,
      ),
    ]),
  );
};

const readCurrentCompatibilityEvidence = async (root = repoRoot) => {
  const rootPackage = await readJson(resolve(root, "package.json"));
  const workspaceManifests = await Promise.all(
    packageWorkspaces.map(async ([workspace, name]) => {
      const expectedName = `${currentPackageScope}/${name}`;
      const source = `packages/${workspace}/package.json`;
      const manifest = await readJson(resolve(root, source));
      if (manifest.name !== expectedName) {
        throw new Error(
          `Expected ${expectedName} at packages/${workspace}, found ${manifest.name}`,
        );
      }
      return { manifest, source };
    }),
  );
  const manifests = [
    { manifest: rootPackage, source: "package.json" },
    ...workspaceManifests,
  ];
  const workspacePackages = workspaceManifests.map(({ manifest }) => ({
    name: manifest.name,
    version: manifest.version,
  }));
  const coordinatedVersions = new Set(
    workspacePackages.map(({ version }) => version),
  );
  if (
    coordinatedVersions.size !== 1 ||
    !coordinatedVersions.has(rootPackage.version)
  ) {
    throw new Error(
      `DID package versions must all match root version ${rootPackage.version}`,
    );
  }

  const [
    ciWorkflow,
    publishWorkflow,
    qualityWorkflow,
    didCompact,
    jubjubCompact,
    nodeVersion,
    standaloneCompose,
    standaloneLatestCompose,
    apiTestCommons,
    proofServerBootstrap,
  ] = await Promise.all([
    readFile(resolve(root, ".github/workflows/ci.yml"), "utf8"),
    readFile(resolve(root, ".github/workflows/publish.yml"), "utf8"),
    readFile(resolve(root, ".github/workflows/quality.yml"), "utf8"),
    readFile(resolve(root, "packages/contract/src/did.compact"), "utf8"),
    readFile(
      resolve(root, "packages/jubjub-schnorr/src/jubjub-schnorr.compact"),
      "utf8",
    ),
    readFile(resolve(root, ".nvmrc"), "utf8"),
    readFile(resolve(root, "packages/api/standalone.yml"), "utf8"),
    readFile(resolve(root, "packages/api/standalone-latest.yml"), "utf8"),
    readFile(resolve(root, "packages/api/src/test/commons.ts"), "utf8"),
    readFile(resolve(root, "proof-server-bootstrap/bootstrap.py"), "utf8"),
  ]);

  const compactCompiler = consistentPin(
    [
      ["CI", ciWorkflow],
      ["publish", publishWorkflow],
      ["quality", qualityWorkflow],
    ].map(([name, workflow]) => ({
      name: "COMPACT_COMPILER_VERSION",
      source: `.github/workflows/${name === "CI" ? "ci" : name}.yml`,
      version: requiredMatch(
        workflow,
        /^\s*COMPACT_COMPILER_VERSION:\s*([^\s#]+)\s*$/mu,
        `${name} Compact compiler version`,
      ),
    })),
    "Compact compiler",
  );

  const midnightJsFamily = exactDependencyFamily(
    manifests,
    "@midnightntwrk/midnight-js-",
    "Midnight JS package family",
  );
  const walletSdk = exactDependencyMap(
    manifests,
    "@midnightntwrk/wallet-sdk-",
    "wallet SDK",
  );
  const proofServer = consistentPin(
    [
      {
        name: "PROOF_SERVER_IMAGE",
        source: ".github/workflows/ci.yml",
        version: requiredMatch(
          ciWorkflow,
          /['"](midnightntwrk\/proof-server:[^'"]+)['"]/u,
          "CI proof-server image",
        ),
      },
      ...[
        ["packages/api/standalone.yml", standaloneCompose],
        ["packages/api/standalone-latest.yml", standaloneLatestCompose],
      ].map(([source, compose]) => ({
        name: "PROOF_SERVER_IMAGE",
        source,
        version: requiredMatch(
          compose,
          /PROOF_SERVER_IMAGE:-([^}'"]+)/u,
          `${source} proof-server fallback`,
        ),
      })),
      {
        name: "PROOF_SERVER_IMAGE",
        source: "packages/api/src/test/commons.ts",
        version: requiredMatch(
          apiTestCommons,
          /process\.env\.PROOF_SERVER_IMAGE\s*\?\?\s*["']([^"']+)["']/u,
          "API test proof-server fallback",
        ),
      },
      {
        name: "PROOF_SERVER_IMAGE",
        source: "proof-server-bootstrap/bootstrap.py",
        version: requiredMatch(
          proofServerBootstrap,
          /^image_name\s*=\s*["'](midnightntwrk\/proof-server:[^"']+)["']$/mu,
          "proof-server bootstrap source image",
        ),
      },
    ],
    "proof-server defaults",
  );

  const nodeImage = consistentPin(
    [
      ["packages/api/standalone.yml", standaloneCompose],
      ["packages/api/standalone-latest.yml", standaloneLatestCompose],
    ].map(([source, compose]) => ({
      name: "MIDNIGHT_NODE_IMAGE",
      source,
      version: requiredMatch(
        compose,
        /image:\s*["']?(midnightntwrk\/midnight-node:[^"'\s]+)["']?/u,
        `${source} node image`,
      ),
    })),
    "Midnight node defaults",
  );

  const indexerImage = consistentPin(
    [
      ["packages/api/standalone.yml", standaloneCompose],
      ["packages/api/standalone-latest.yml", standaloneLatestCompose],
    ].map(([source, compose]) => ({
      name: "INDEXER_IMAGE",
      source,
      version: requiredMatch(
        compose,
        /image:\s*["']?(midnightntwrk\/indexer-standalone:[^"'\s]+)["']?/u,
        `${source} indexer image`,
      ),
    })),
    "indexer defaults",
  );

  return {
    version: rootPackage.version,
    packageScope: currentPackageScope,
    nodeMajor: nodeVersion.trim(),
    pnpm: requiredMatch(
      rootPackage.packageManager ?? "",
      /^pnpm@(.+)$/u,
      "pnpm package-manager pin",
    ),
    compactCompiler,
    didLanguagePragma: requiredMatch(
      didCompact,
      /^pragma language_version\s+(.+);$/mu,
      "DID Compact language pragma",
    ),
    jubjubLanguagePragma: requiredMatch(
      jubjubCompact,
      /^pragma language_version\s+(.+);$/mu,
      "Jubjub Compact language pragma",
    ),
    compactRuntime: exactDependency(
      manifests,
      "@midnight-ntwrk/compact-runtime",
    ),
    compactJs: exactDependency(manifests, "@midnight-ntwrk/compact-js"),
    ledger: `@midnightntwrk/ledger-v9@${exactDependency(
      manifests,
      "@midnightntwrk/ledger-v9",
    )}`,
    midnightJsFamily,
    walletSdk,
    walletSdkScope: "@midnightntwrk",
    proofServer,
    nodeImage,
    indexerImage,
    packageVersions: Object.fromEntries(
      workspacePackages.map(({ name, version }) => [name, version]),
    ),
  };
};

const currentEvidenceFields = [
  "packageScope",
  "nodeMajor",
  "pnpm",
  "compactCompiler",
  "didLanguagePragma",
  "jubjubLanguagePragma",
  "compactRuntime",
  "compactJs",
  "ledger",
  "midnightJsFamily",
  "walletSdk",
  "walletSdkScope",
  "proofServer",
  "nodeImage",
  "indexerImage",
];

const assertCurrentBaselineMatchesEvidence = (evidence, baseline) => {
  const mismatches = currentEvidenceFields.filter(
    (field) => !isDeepStrictEqual(evidence[field], baseline[field]),
  );
  if (mismatches.length > 0) {
    throw new Error(
      `Current compatibility baseline ${baseline.version} is stale for: ${mismatches.join(
        ", ",
      )}. Update compatibility-baselines.json with reviewed release evidence.`,
    );
  }

  const expectedSourceManifestVersion =
    baseline.sourceManifestVersion ?? baseline.version;
  if (evidence.version !== expectedSourceManifestVersion) {
    throw new Error(
      `Current compatibility baseline ${baseline.version} expects source manifest version ${expectedSourceManifestVersion}, found ${evidence.version}.`,
    );
  }

  const packageVersionMismatches = Object.entries(evidence.packageVersions)
    .filter(([, version]) => version !== expectedSourceManifestVersion)
    .map(([name]) => name);
  if (packageVersionMismatches.length > 0) {
    throw new Error(
      `Published package baseline is not coordinated for: ${packageVersionMismatches.join(
        ", ",
      )}`,
    );
  }
};

const isCandidate = (baseline) =>
  typeof baseline.status === "string" &&
  baseline.status.startsWith("Candidate");

const coordinatedPackages = (baseline) => {
  const { packageScope } = baseline;
  if (
    typeof packageScope !== "string" ||
    !/^@[a-z0-9][a-z0-9._-]*$/u.test(packageScope)
  ) {
    throw new Error(`Invalid npm package scope for baseline ${baseline.version}`);
  }
  const version = isCandidate(baseline)
    ? `source ${baseline.sourceManifestVersion}`
    : baseline.version;
  return packageWorkspaces
    .map(([, name]) => `\`${packageScope}/${name}@${version}\``)
    .join("<br>");
};

const walletSdkCell = ({ walletSdk, walletSdkScope = "@midnight-ntwrk" }) =>
  Object.entries(walletSdk)
    .map(
      ([name, version]) =>
        `\`${walletSdkScope}/wallet-sdk-${name}@${version}\``,
    )
    .join("<br>");

const releaseCell = (baseline) => {
  const source = baseline.sourceCommit ?? baseline.sourceRef;
  if (typeof source !== "string" || source.length === 0) {
    throw new Error(`Missing source commit or ref for ${baseline.version}`);
  }
  if (isCandidate(baseline)) {
    return `Not released — candidate source \`${source}\``;
  }
  return `[\`${baseline.releaseTag}\`](https://github.com/midnightntwrk/midnight-did/releases/tag/${baseline.releaseTag}) → [\`${source}\`](https://github.com/midnightntwrk/midnight-did/commit/${source})`;
};

const nodeRuntimeCell = (baseline) => {
  const hasVersion = baseline.nodeTestedVersion != null;
  const hasRun = baseline.nodeTestedRun != null;
  if (hasVersion !== hasRun) {
    throw new Error(
      `Node release evidence is incomplete for ${baseline.version}`,
    );
  }
  return hasVersion
    ? `[\`${baseline.nodeTestedVersion}\`](https://github.com/midnightntwrk/midnight-did/actions/runs/${baseline.nodeTestedRun})`
    : "Exact patch not retained";
};

const zkReleaseCell = (baseline) =>
  isCandidate(baseline)
    ? "Not published (candidate artifacts only)"
    : `[\`v${baseline.version}\`](https://github.com/midnightntwrk/midnight-did/releases/tag/v${baseline.version}) / [\`midnight-did-zk-artifacts-${baseline.version}.tar.gz\`](https://github.com/midnightntwrk/midnight-did/releases/download/v${baseline.version}/midnight-did-zk-artifacts-${baseline.version}.tar.gz)`;

const retainedCell = (value) =>
  typeof value === "string" && value.length > 0
    ? `\`${value}\``
    : "Not retained";

const localNodeRuntimeCell = (baseline) =>
  typeof baseline.nodeLocalTestedVersion === "string" &&
  baseline.nodeLocalTestedVersion.length > 0
    ? `\`${baseline.nodeLocalTestedVersion}\` (local)`
    : "Not retained";

const matrixRow = (label, baselines, value) =>
  `| ${label} | ${baselines.map(value).join(" | ")} |`;

const generateCompatibilityMarkdown = (baselines, currentRelease) => {
  const current = baselines.find(({ version }) => version === currentRelease);
  if (!current) throw new Error(`Missing current release ${currentRelease}`);
  const previousRelease = baselines.find(({ version }) => version === "0.7.0");

  const rows = [
    matrixRow("Recommended status wording", baselines, (item) => item.status),
    matrixRow("Coordinated package set", baselines, coordinatedPackages),
    matrixRow("Release tag / source commit", baselines, releaseCell),
    matrixRow(
      "Node CI selector",
      baselines,
      (item) => `Major \`${item.nodeMajor}\``,
    ),
    matrixRow("Node release-tested runtime", baselines, nodeRuntimeCell),
    matrixRow("pnpm tested baseline", baselines, (item) => `\`${item.pnpm}\``),
    matrixRow(
      "Compact compiler",
      baselines,
      (item) => `\`${item.compactCompiler}\``,
    ),
    matrixRow(
      "DID Compact pragma",
      baselines,
      (item) => `\`${item.didLanguagePragma}\``,
    ),
    matrixRow(
      "Jubjub wrapper pragma",
      baselines,
      (item) => `\`${item.jubjubLanguagePragma}\``,
    ),
    matrixRow(
      "\`compact-runtime\`",
      baselines,
      (item) => `\`${item.compactRuntime}\``,
    ),
    matrixRow("\`compact-js\`", baselines, (item) => `\`${item.compactJs}\``),
    matrixRow(
      "Ledger generation/package",
      baselines,
      (item) => `\`${item.ledger}\``,
    ),
    matrixRow(
      "Midnight JS package family",
      baselines,
      (item) => `\`${item.midnightJsFamily}\``,
    ),
    matrixRow("Wallet SDK baseline", baselines, (item) => walletSdkCell(item)),
    matrixRow(
      "Proof-server source image",
      baselines,
      (item) => `\`${item.proofServer}\``,
    ),
    matrixRow("Midnight node image", baselines, (item) =>
      retainedCell(item.nodeImage),
    ),
    matrixRow("Indexer source image", baselines, (item) =>
      retainedCell(item.indexerImage),
    ),
    matrixRow("Tested topology", baselines, (item) =>
      retainedCell(item.testedTopology),
    ),
    matrixRow("Tested network", baselines, (item) =>
      retainedCell(item.testedNetwork),
    ),
    matrixRow("Local Node runtime evidence", baselines, localNodeRuntimeCell),
    matrixRow("Public ZK release", baselines, zkReleaseCell),
    matrixRow("GHCR coordinate", baselines, (item) =>
      isCandidate(item)
        ? "Not published"
        : `\`ghcr.io/midnightntwrk/midnight-did-zk-artifacts:${item.version}\``,
    ),
  ].join("\n");

  return `# Compatibility and Release Baselines

Use the exact DID package versions and matching ZK artifacts in one version's
column together. A **published stable release** records the final npm and ZK
artifacts with its validation evidence. A **published release candidate** records an installable prerelease and its
validation evidence. A **Candidate** row records the repository pins and local
validation for a planned stable version. A **published historical baseline**
records the exact DID package and ZK artifact set this repository release-tested
before the Ledger 9 migration. **Compatibility reference** records a
legacy release for migration comparison.

Published npm manifests and matching release artifacts are authoritative for
published package identities. Manifest \`engines\`, Compact language pragmas,
and similar constraints describe admissible inputs; this matrix does not infer
support for newer Node, pnpm, Compact, Midnight JS, wallet SDK, ledger, or
proof-server versions. A major-only Node CI selector is not an exact patch-level
runtime claim. Re-test the complete integration before moving any component
beyond its recorded baseline or selector below.

This page is generated from
[\`docs-site/data/compatibility-baselines.json\`](https://github.com/midnightntwrk/midnight-did/blob/develop/docs-site/data/compatibility-baselines.json)
and current repository pins. Edit the source data or owning manifests and run
\`pnpm --filter docs-site docs:sync-compatibility\`; do not edit this page by
hand.

## Compatibility matrix

<!-- prettier-ignore -->
| Evidence-backed baseline | ${baselines.map((item) => `DID ${item.version}`).join(" | ")} |
| --- | ${baselines.map(() => "---").join(" | ")} |
${rows}

The GHCR coordinates identify matching generic OCI artifacts. Registry access
requires Midnight organization access and GitHub Container Registry
authentication; the linked GitHub Release archives are the public download
path.

## Publication-manifest caveats

The \`v0.5.0\` source tag reports version
\`${baselines[0].sourceManifestVersion}\` in the root and workspace manifests,
while npm and the immutable GitHub Release artifacts identify all five packages
as \`0.5.0\`. The publication pipeline rewrites root/workspace versions before
packing without committing those rewrites. This matrix therefore uses npm
metadata and release artifacts as authority for the published \`0.5.0\` package
identities, and uses tagged source only for its release-tested toolchain and
runtime pins. Dependency similarity, \`engines\`, and language pragmas must not
be read as broader compatibility guarantees.

The \`v0.7.0\` source keeps version
\`${previousRelease.sourceManifestVersion}\` in the root and workspace manifests. The
manual publication pipeline rewrites the five package manifests and
\`MIDNIGHT_DID_API_VERSION\` to \`0.7.0\` before packing, then verifies the
coordinated tarball inventory without committing those release-only rewrites.
The immutable \`v0.7.0\` tag target and published manifests are therefore the
authority for 0.7 package identity; the tagged repository inputs remain the
authority for the toolchain and runtime pins in this matrix.

## Keeping the matrix current

The generator derives the ${current.version} row's repository-owned pins from
the \`.nvmrc\` CI selector, the exact pnpm package-manager pin,
root/workspace manifests, CI, quality, and publish workflow constants, both
Compact language pragmas, and every runtime-owned node, indexer, and
\`midnightntwrk/proof-server\` image pin in both standalone compose files. The
exact CI Node release runtime and local Node patch are retained separately as
evidence.
Generation fails when those inputs drift from the reviewed machine-readable
baseline. Add or
update a reviewed release baseline rather than silently carrying old evidence
forward.
`;
};

const loadCompatibilityBaselines = async (root = repoRoot) =>
  readJson(resolve(root, "docs-site/data/compatibility-baselines.json"));

const buildCompatibilityPage = async (root = repoRoot) => {
  const source = await loadCompatibilityBaselines(root);
  const evidence = await readCurrentCompatibilityEvidence(root);
  const current = source.baselines.find(
    ({ version }) => version === source.currentRelease,
  );
  if (!current) {
    throw new Error(`Missing current baseline ${source.currentRelease}`);
  }
  assertCurrentBaselineMatchesEvidence(evidence, current);
  return {
    content: generateCompatibilityMarkdown(
      source.baselines,
      source.currentRelease,
    ),
    evidence,
    source,
  };
};

const syncCompatibilityPage = async ({
  root = repoRoot,
  check = false,
} = {}) => {
  const targetPath = resolve(root, "docs-site/guide/compatibility.md");
  const result = await buildCompatibilityPage(root);
  if (check) {
    const existing = await readFile(targetPath, "utf8").catch(() => "");
    if (existing !== result.content) {
      throw new Error(
        "docs-site/guide/compatibility.md is stale; run pnpm --filter docs-site docs:sync-compatibility",
      );
    }
    return { ...result, targetPath };
  }
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, result.content, "utf8");
  return { ...result, targetPath };
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await syncCompatibilityPage({ check: process.argv.includes("--check") });
}

export {
  assertCurrentBaselineMatchesEvidence,
  buildCompatibilityPage,
  generateCompatibilityMarkdown,
  loadCompatibilityBaselines,
  readCurrentCompatibilityEvidence,
  syncCompatibilityPage,
};
