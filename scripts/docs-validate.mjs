#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import {
  dirname,
  extname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { syncCompatibilityPage } from "../docs-site/scripts/sync-compatibility.mjs";
import { writeNetworkEndpointsPage } from "../docs-site/scripts/sync-network-endpoints.mjs";
import {
  latestPublishedReleaseVersion,
  releaseDocExamplesForVersion,
  releaseTrainVersionFromPackageVersion,
} from "./release-doc-examples.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const repoRoot = resolve(dirname(scriptPath), "..");
const docsRoot = resolve(repoRoot, "docs-site");

const toPosix = (value) => value.split(sep).join("/");

const isSubpath = (parent, child) => {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

const walkFiles = async (root, predicate) => {
  const entries = await readdir(root, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = resolve(root, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", "dist", ".vitepress"].includes(entry.name)) continue;
      files.push(...(await walkFiles(fullPath, predicate)));
    } else if (predicate(fullPath)) {
      files.push(fullPath);
    }
  }

  return files.sort();
};

const lineAt = (content, index) =>
  content.slice(0, index).split(/\r?\n/u).length;

const stripFenceBlocks = (content) =>
  content.replace(/^```[\s\S]*?^```/gmu, (block) =>
    "\n".repeat(block.split(/\n/u).length - 1),
  );

const stripInlineMarkdown = (value) =>
  value
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/gu, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
    .replace(/<[^>]+>/gu, "")
    .replace(/[*_~]/gu, "")
    .trim();

const slugify = (heading) =>
  stripInlineMarkdown(heading)
    .toLowerCase()
    .replace(/&[a-z0-9#]+;/giu, "")
    .replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~]/gu, "")
    .replace(/\s+/gu, "-");

const routeForMarkdownFile = (filePath, root = docsRoot) => {
  const rel = toPosix(relative(root, filePath));
  if (rel === "index.md") return "/";
  if (rel.endsWith("/index.md")) return `/${rel.slice(0, -"index.md".length)}`;
  return `/${rel.slice(0, -".md".length)}`;
};

const addAnchor = (anchors, rawHeading) => {
  const baseSlug = slugify(rawHeading);
  if (!baseSlug) return;

  const count = anchors.counts.get(baseSlug) ?? 0;
  const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
  anchors.counts.set(baseSlug, count + 1);
  anchors.values.add(slug);
};

const markdownAnchors = (content) => {
  const anchors = { values: new Set(), counts: new Map() };
  const withoutFences = stripFenceBlocks(content);
  const headingPattern = /^(#{1,6})\s+(.+?)\s*#*\s*$/gmu;

  for (const match of withoutFences.matchAll(headingPattern)) {
    addAnchor(anchors, match[2]);
  }

  return anchors.values;
};

const buildDocsIndex = async (root = docsRoot) => {
  const files = await walkFiles(
    root,
    (filePath) => extname(filePath) === ".md",
  );
  const byFile = new Map();
  const byRoute = new Map();

  for (const filePath of files) {
    const content = await readFile(filePath, "utf8");
    const route = routeForMarkdownFile(filePath, root);
    const entry = {
      filePath,
      content,
      anchors: markdownAnchors(content),
      route,
    };
    byFile.set(filePath, entry);
    byRoute.set(route, entry);
    if (route.endsWith("/") && route !== "/") {
      byRoute.set(route.slice(0, -1), entry);
    }
  }

  return { files, byFile, byRoute, root };
};

const decodeAnchor = (anchor) => {
  try {
    return decodeURIComponent(anchor);
  } catch {
    return anchor;
  }
};

const splitTarget = (target) => {
  const withoutQuery = target.split("?")[0];
  const hashIndex = withoutQuery.indexOf("#");
  if (hashIndex === -1) return { path: withoutQuery, anchor: "" };
  return {
    path: withoutQuery.slice(0, hashIndex),
    anchor: decodeAnchor(withoutQuery.slice(hashIndex + 1)),
  };
};

const isExternalTarget = (target) =>
  /^(?:[a-z][a-z0-9+.-]*:)?\/\//iu.test(target) ||
  /^(?:mailto|tel|did):/iu.test(target);

const resolveRouteTarget = (sourceEntry, rawPath, index) => {
  let normalized = rawPath.replace(/\.html$/u, "");
  if (normalized === "") return sourceEntry;

  if (normalized.startsWith("/")) {
    if (index.byRoute.has(normalized)) return index.byRoute.get(normalized);
    if (!normalized.endsWith("/") && index.byRoute.has(`${normalized}/`)) {
      return index.byRoute.get(`${normalized}/`);
    }
    return undefined;
  }

  const sourceDir = dirname(sourceEntry.filePath);
  const fileCandidate = resolve(sourceDir, normalized);
  if (normalized.endsWith(".md")) {
    return index.byFile.get(fileCandidate);
  }

  const routeDir = sourceEntry.route.endsWith("/")
    ? sourceEntry.route
    : `${dirname(sourceEntry.route)}/`;
  const routeCandidate = `/${toPosix(
    resolve("/", routeDir, normalized),
  ).replace(/^\/+/u, "")}`;
  return (
    index.byRoute.get(routeCandidate) ??
    index.byRoute.get(`${routeCandidate}/`) ??
    index.byFile.get(resolve(fileCandidate, "index.md"))
  );
};

const assetExists = (sourceEntry, rawPath, root = docsRoot) => {
  if (!rawPath || rawPath.includes("#")) return false;
  const cleanPath = rawPath.startsWith("/")
    ? resolve(root, "public", rawPath.slice(1))
    : resolve(dirname(sourceEntry.filePath), rawPath);
  return isSubpath(root, cleanPath) && existsSync(cleanPath);
};

const extractLinks = (content) => {
  const withoutFences = stripFenceBlocks(content);
  const links = [];
  const markdownLinkPattern = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu;
  const htmlHrefPattern = /\bhref=["']([^"']+)["']/giu;

  for (const match of withoutFences.matchAll(markdownLinkPattern)) {
    links.push({ target: match[1], index: match.index });
  }

  for (const match of withoutFences.matchAll(htmlHrefPattern)) {
    links.push({ target: match[1], index: match.index });
  }

  return links.sort((a, b) => a.index - b.index);
};

const validateLinks = async (root = docsRoot) => {
  const index = await buildDocsIndex(root);
  const failures = [];

  for (const sourceEntry of index.byFile.values()) {
    for (const link of extractLinks(sourceEntry.content)) {
      const target = link.target.trim();
      if (!target || isExternalTarget(target)) continue;

      const { path: targetPath, anchor } = splitTarget(target);
      const targetEntry = resolveRouteTarget(sourceEntry, targetPath, index);

      if (!targetEntry) {
        if (assetExists(sourceEntry, targetPath, root)) continue;
        failures.push({
          filePath: sourceEntry.filePath,
          line: lineAt(sourceEntry.content, link.index),
          message: `broken local docs link '${target}'`,
        });
        continue;
      }

      if (anchor && !targetEntry.anchors.has(anchor)) {
        failures.push({
          filePath: sourceEntry.filePath,
          line: lineAt(sourceEntry.content, link.index),
          message: `broken anchor '${anchor}' in link '${target}'`,
        });
      }
    }
  }

  return failures;
};

const staleContentRules = [
  {
    pattern: /\/api\/v1\/graphql/iu,
    message:
      "stale indexer GraphQL v1 endpoint; use /guide/network-endpoints profile defaults",
  },
  {
    pattern: /GraphQL\s+`v3`/iu,
    message:
      "stale indexer GraphQL v3 prose; use /guide/network-endpoints profile defaults",
  },
  {
    pattern: /https?:\/\/(?:localhost|127\.0\.0\.1):(?:18088|19944|16300)\b/iu,
    message:
      "stale standalone endpoint port; use /guide/network-endpoints profile defaults",
  },
  {
    pattern: /Midnight DID Specification Draft v0\.2/iu,
    message: "stale Midnight DID specification version label",
  },
  {
    pattern: /secret key is provided as a witness to authorize updates/iu,
    message:
      "stale controller-secret authorization model; document wallet-local signatures instead",
  },
  {
    pattern: /controller-secret witness material/iu,
    message:
      "stale controller-secret authorization model; document wallet-local signatures instead",
  },
];

const conformanceClaimRequirements = [
  "Version 0.6 targets the method-specific profile of the [W3C DID Core 1.0 Recommendation, 19 July 2022](https://www.w3.org/TR/2022/REC-did-core-20220719/)",
  "combines repository tests with a pinned external fixture harness; that evidence is bounded and supplemental, not W3C certification or endorsement.",
  "Version 0.6 does not claim conformance to [W3C DID Core 1.1 Candidate Recommendation Snapshot, 05 March 2026](https://www.w3.org/TR/2026/CR-did-1.1-20260305/) or the [2026 W3C DID Resolution v1 Candidate Recommendation Snapshot](https://www.w3.org/TR/2026/CR-did-resolution-1.0-20260806/)",
  "[DID Core 1.0 evidence matrix](./conformance/did-core-1.0.md)",
  "[DID Core 1.1 compatibility matrix](./conformance/did-core-1.1.md)",
  "[2026 DID Resolution CR compatibility matrix](./conformance/did-resolution.md)",
  "[current resolution limitations](#723-resolution-response-composition-and-media-types)",
  "[#447](https://github.com/midnightntwrk/midnight-did/issues/447)",
  "Version 0.6 targets a method-specific profile of the dated [W3C DID Core 1.0 Recommendation](https://www.w3.org/TR/2022/REC-did-core-20220719/), subject to the bounded evidence and explicit exclusions in the status above.",
  '[W3C-DID]: https://www.w3.org/TR/2022/REC-did-core-20220719/ "W3C Decentralized Identifiers (DID) v1.0 Recommendation, 19 July 2022"',
];

const forbiddenConformanceClaims = [
  {
    pattern: /W3C Credentials Community Group/iu,
    message:
      "DID Core 1.0 must not be attributed to the W3C Credentials Community Group",
  },
  {
    pattern:
      /(?<!not )\b(?:(?:conforms?|claims? conformance)\s+to|(?:is\s+)?(?:conformant|compliant)\s+with|complies\s+with)\s+(?:(?:the|all)\s+requirements\s+(?:specified\s+in|of)\s+)?(?:the\s+)?(?:\[W3C-DID\]|(?:W3C\s+)?DID Core|W3C Decentralized Identifiers|\[[^\]\n]*(?:DID Core|Decentralized Identifiers \(DID\))[^\]\n]*\]\(https:\/\/www\.w3\.org\/TR\/[^)\n]*did[^)\n]*\))/iu,
    message: "unqualified DID Core conformance claim is forbidden",
  },
];

const accessRequiredGithubRepos = new Set([]);

const githubRepoFromTarget = (target) => {
  const match = /^https:\/\/github\.com\/midnightntwrk\/([^/?#)]+)/iu.exec(
    target,
  );
  return match?.[1];
};

const lineWindow = (content, index) => {
  const lines = content.split(/\r?\n/u);
  const lineIndex = lineAt(content, index) - 1;
  return lines.slice(lineIndex, lineIndex + 3).join(" ");
};

const hasAccessCaveat = (text) =>
  /(?:access required|access-restricted|may require organization access|organization access required)/iu.test(
    text,
  );

const markdownFilesUnder = async (root) =>
  existsSync(root)
    ? walkFiles(root, (filePath) => extname(filePath) === ".md")
    : [];

const documentationEntries = async (root = repoRoot) => {
  const localDocsRoot = resolve(root, "docs-site");
  const localSpecRoot = resolve(root, "w3c-spec");
  const localPackagesRoot = resolve(root, "packages");
  const docsFiles = await walkFiles(
    localDocsRoot,
    (filePath) => extname(filePath) === ".md",
  );
  const specFiles = await markdownFilesUnder(localSpecRoot);
  const rootReadme = resolve(root, "README.md");
  const rootFiles = existsSync(rootReadme) ? [rootReadme] : [];
  const packageReadmes = existsSync(localPackagesRoot)
    ? await walkFiles(localPackagesRoot, (filePath) =>
        filePath.endsWith(`${sep}README.md`),
      )
    : [];

  const sourceFiles = [
    resolve(root, "docs-site/scripts/sync-compatibility.mjs"),
    resolve(root, "docs-site/scripts/sync-network-endpoints.mjs"),
  ].filter((filePath) => existsSync(filePath));
  const files = [
    ...docsFiles,
    ...specFiles,
    ...rootFiles,
    ...packageReadmes,
    ...sourceFiles,
  ];
  return Promise.all(
    files.map(async (filePath) => ({
      filePath,
      content: await readFile(filePath, "utf8"),
    })),
  );
};

const validateContentRules = async (root = repoRoot) => {
  const failures = [];

  for (const entry of await documentationEntries(root)) {
    for (const rule of staleContentRules) {
      const match = rule.pattern.exec(entry.content);
      if (match) {
        failures.push({
          filePath: entry.filePath,
          line: lineAt(entry.content, match.index),
          message: rule.message,
        });
      }
    }
  }

  return failures;
};

const validateConformanceClaim = async (root = repoRoot) => {
  const filePath = resolve(root, "w3c-spec/midnight-method.md");
  const content = await readFile(filePath, "utf8");
  const failures = [];

  for (const { pattern, message } of forbiddenConformanceClaims) {
    const match = pattern.exec(content);
    if (match) {
      failures.push({
        filePath,
        line: lineAt(content, match.index),
        message,
      });
    }
  }

  for (const requirement of conformanceClaimRequirements) {
    if (!content.includes(requirement)) {
      failures.push({
        filePath,
        line: 1,
        message: `missing bounded 0.6 conformance claim or link '${requirement}'`,
      });
    }
  }

  return failures;
};

const validateAccessRequiredLinks = async (
  root = docsRoot,
  accessRequiredRepos = accessRequiredGithubRepos,
) => {
  const index = await buildDocsIndex(root);
  const failures = [];

  for (const sourceEntry of index.byFile.values()) {
    for (const link of extractLinks(sourceEntry.content)) {
      const target = link.target.trim();
      const repo = githubRepoFromTarget(target);
      if (!repo || !accessRequiredRepos.has(repo)) continue;

      if (hasAccessCaveat(lineWindow(sourceEntry.content, link.index))) {
        continue;
      }

      failures.push({
        filePath: sourceEntry.filePath,
        line: lineAt(sourceEntry.content, link.index),
        message: `access-restricted GitHub link '${target}' must include an access-required caveat`,
      });
    }
  }

  return failures;
};

const releaseDocFiles = [
  {
    relativePath: "README.md",
    requiredExamples: (examples) => [
      examples.latestReleaseBadge,
      `export VERSION="${examples.snapshotLocalVersion}"`,
      "midnight-did-zk-artifacts-${VERSION}.tar.gz",
      'export VERSION="<published-ledger9-version>"',
    ],
  },
  {
    relativePath: "docs-site/development/publishing.md",
    requiredExamples: (examples) => [
      `export VERSION="${examples.snapshotLocalVersion}"`,
      "midnight-did-zk-artifacts-${VERSION}.tar.gz",
      `export VERSION="${examples.snapshotWorkflowVersion}"`,
      "midnight-did-zk-artifacts:${VERSION}",
      'export VERSION="<published-ledger9-version>"',
    ],
  },
];

const docReleaseVersion = [
  "(?:0|[1-9]\\d*)",
  "\\.",
  "(?:0|[1-9]\\d*)",
  "\\.",
  "(?:0|[1-9]\\d*)",
  "(?:-(?:snapshot\\.(?:local|<run>\\.<sha>|[0-9A-Za-z._-]+)|rc[1-9]\\d*))?",
].join("");

const releaseExamplePatterns = [
  {
    label: "release badge",
    expectedTrain: (examples) => examples.publishedReleaseTrain,
    pattern: new RegExp(`release-v(${docReleaseVersion})-blue`, "gu"),
  },
  {
    label: "VERSION assignment",
    expectedTrain: (examples) => examples.releaseTrain,
    pattern: new RegExp(`export VERSION="(${docReleaseVersion})"`, "gu"),
  },
  {
    label: "ZK archive",
    expectedTrain: (examples) => examples.releaseTrain,
    pattern: new RegExp(
      `midnight-did-zk-artifacts-(${docReleaseVersion})\\.tar\\.gz`,
      "gu",
    ),
  },
  {
    label: "GHCR artifact reference",
    expectedTrain: (examples) => examples.releaseTrain,
    pattern: new RegExp(
      `midnight-did-zk-artifacts:(${docReleaseVersion})`,
      "gu",
    ),
  },
];

const validateReleaseDocExamples = async (
  root = repoRoot,
  packageVersion,
  files = releaseDocFiles,
) => {
  const rootPackageVersion =
    packageVersion ??
    JSON.parse(await readFile(resolve(root, "package.json"), "utf8")).version;
  const examples = releaseDocExamplesForVersion(
    rootPackageVersion,
    latestPublishedReleaseVersion,
  );
  const failures = [];

  for (const file of files) {
    const filePath = resolve(root, file.relativePath);
    const content = await readFile(filePath, "utf8");

    for (const expected of file.requiredExamples(examples)) {
      if (!content.includes(expected)) {
        failures.push({
          filePath,
          line: 1,
          message: `missing release doc example '${expected}' for package version ${rootPackageVersion}`,
        });
      }
    }

    for (const { expectedTrain, label, pattern } of releaseExamplePatterns) {
      const expectedReleaseTrain = expectedTrain(examples);
      for (const match of content.matchAll(pattern)) {
        const train = releaseTrainVersionFromPackageVersion(match[1]);
        if (train !== expectedReleaseTrain) {
          failures.push({
            filePath,
            line: lineAt(content, match.index),
            message: `${label} uses stale release train '${train}', expected '${expectedReleaseTrain}'`,
          });
        }
      }
    }
  }

  return failures;
};

const prepareGeneratedDocs = async () => {
  execFileSync("node", ["docs-site/scripts/sync-spec-docs.mjs"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  await writeNetworkEndpointsPage();
  await syncCompatibilityPage({ check: true });
};

const printFailures = (failures) => {
  for (const failure of failures) {
    const relPath = toPosix(relative(repoRoot, failure.filePath));
    console.error(`- ${relPath}:${failure.line}: ${failure.message}`);
  }
};

const main = async () => {
  await prepareGeneratedDocs();

  const failures = [
    ...(await validateLinks()),
    ...(await validateContentRules()),
    ...(await validateConformanceClaim()),
    ...(await validateAccessRequiredLinks()),
    ...(await validateReleaseDocExamples()),
  ];

  if (failures.length > 0) {
    console.error(`docs validation failed with ${failures.length} issue(s):`);
    printFailures(failures);
    process.exitCode = 1;
    return;
  }

  console.log("docs validation passed");
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}

export {
  buildDocsIndex,
  extractLinks,
  markdownAnchors,
  validateAccessRequiredLinks,
  validateConformanceClaim,
  validateContentRules,
  validateReleaseDocExamples,
  routeForMarkdownFile,
  slugify,
  splitTarget,
  validateLinks,
};
