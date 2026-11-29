import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { load as loadYaml } from "js-yaml";
import Parser from "tree-sitter";
import Bash from "tree-sitter-bash";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

async function text(relative) {
  return readFile(path.join(root, relative), "utf8");
}

async function filesBelow(directory, include) {
  const entries = await readdir(path.join(root, directory), {
    withFileTypes: true,
  });
  const files = await Promise.all(
    entries.map((entry) => {
      const relative = path.join(directory, entry.name);
      if (entry.isDirectory()) return filesBelow(relative, include);
      return entry.isFile() && include(entry.name) ? [relative] : [];
    }),
  );
  return files.flat();
}

async function automationYamlTexts() {
  const [workflows, actions] = await Promise.all([
    filesBelow(".github/workflows", (name) => /\.(?:yaml|yml)$/.test(name)),
    filesBelow(".github/actions", (name) =>
      /^action\.(?:yaml|yml)$/.test(name),
    ),
  ]);
  return Promise.all([...workflows, ...actions].map(text));
}

function githubActionsRunCommands(workflow) {
  const document = loadYaml(workflow);
  if (document == null || typeof document !== "object") return [];

  const commands = [];
  const collectSteps = (steps) => {
    if (!Array.isArray(steps)) return;
    for (const step of steps) {
      if (
        step != null &&
        typeof step === "object" &&
        typeof step.run === "string"
      ) {
        commands.push(step.run);
      }
    }
  };

  if (document.jobs != null && typeof document.jobs === "object") {
    for (const job of Object.values(document.jobs)) {
      if (job != null && typeof job === "object") collectSteps(job.steps);
    }
  }
  if (
    document.runs != null &&
    typeof document.runs === "object" &&
    document.runs.using === "composite"
  ) {
    collectSteps(document.runs.steps);
  }
  return commands;
}

const shellParser = new Parser();
shellParser.setLanguage(Bash);

function decodeAnsiCString(source) {
  if (!source.startsWith("$'") || !source.endsWith("'")) return null;
  const body = source.slice(2, -1);
  let decoded = "";
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (character !== "\\") {
      decoded += character;
      continue;
    }
    const escape = body[++index];
    if (escape == null) return null;
    const simple = {
      "'": "'",
      '"': '"',
      "?": "?",
      "\\": "\\",
      a: "\u0007",
      b: "\b",
      e: "\u001b",
      E: "\u001b",
      f: "\f",
      n: "\n",
      r: "\r",
      t: "\t",
      v: "\v",
    };
    if (Object.hasOwn(simple, escape)) {
      decoded += simple[escape];
      continue;
    }
    if (/[0-7]/.test(escape)) {
      const digits = body.slice(index).match(/^[0-7]{1,3}/)?.[0];
      const value = Number.parseInt(digits, 8) & 0xff;
      if (value === 0) return null;
      decoded += String.fromCodePoint(value);
      index += digits.length - 1;
      continue;
    }
    if (["x", "u", "U"].includes(escape)) {
      const maximum = escape === "x" ? 2 : escape === "u" ? 4 : 8;
      const digits = body
        .slice(index + 1)
        .match(new RegExp(`^[0-9A-Fa-f]{1,${maximum}}`))?.[0];
      if (digits == null) return null;
      const value = Number.parseInt(digits, 16);
      if (value === 0 || value > 0x10ffff) return null;
      decoded += String.fromCodePoint(value);
      index += digits.length;
      continue;
    }
    return null;
  }
  return decoded;
}

function staticShellWord(node) {
  if (node == null) return null;
  if (
    ["number", "string_content", "variable_name", "word"].includes(node.type)
  ) {
    return node.text.replaceAll(/\\(.)/gs, "$1");
  }
  if (node.type === "raw_string") return node.text.slice(1, -1);
  if (node.type === "ansi_c_string") return decodeAnsiCString(node.text);
  if (node.type === "command_substitution") {
    const command = node.namedChildren.find(
      (child) => child.type === "command",
    );
    const words = command == null ? null : staticCommandWords(command);
    if (words == null) return null;
    const executable = executableName(words.name);
    if (executable === "echo" && words.args.every((arg) => arg != null)) {
      return words.args.join(" ");
    }
    if (executable === "printf" && words.args.length === 1)
      return words.args[0];
    return null;
  }
  if (["command_name", "concatenation", "string"].includes(node.type)) {
    const parts = node.namedChildren.map(staticShellWord);
    return parts.every((part) => part != null) ? parts.join("") : null;
  }
  return null;
}

function commandParts(node) {
  const name = staticShellWord(node.childForFieldName("name"));
  const args = node.namedChildren
    .filter(
      (child) =>
        child.type !== "command_name" &&
        child.type !== "variable_assignment" &&
        !child.type.endsWith("_redirect"),
    )
    .map((child) => ({ value: staticShellWord(child), source: child.text }));
  return { name, args };
}

function staticCommandWords(node) {
  const { name, args } = commandParts(node);
  return name == null || args.some(({ value }) => value == null)
    ? null
    : { name, args: args.map(({ value }) => value) };
}

function executableName(name) {
  return path.posix.basename(name).toLowerCase();
}

function isForbiddenExecutable(name) {
  return /^(?:npm|npx)(?:\.cmd|\.exe)?$/i.test(executableName(name));
}

const genericWrappers = new Set([
  "command",
  "env",
  "exec",
  "ionice",
  "nice",
  "nohup",
  "setsid",
  "stdbuf",
  "sudo",
  "time",
  "timeout",
  "xargs",
]);

const wrapperOperandOptions = new Map([
  ["env", new Set(["-C", "-u", "--chdir", "--unset"])],
  ["exec", new Set(["-a"])],
  [
    "ionice",
    new Set([
      "-c",
      "-n",
      "-p",
      "-P",
      "-u",
      "--class",
      "--classdata",
      "--pid",
      "--pgid",
      "--uid",
    ]),
  ],
  ["nice", new Set(["-n", "--adjustment"])],
  ["stdbuf", new Set(["-e", "-i", "-o"])],
  [
    "sudo",
    new Set([
      "-C",
      "-D",
      "-g",
      "-h",
      "-p",
      "-R",
      "-T",
      "-u",
      "--chdir",
      "--group",
      "--host",
      "--prompt",
      "--user",
    ]),
  ],
  ["time", new Set(["-f", "-o", "--format", "--output"])],
  ["timeout", new Set(["-k", "-s", "--kill-after", "--signal"])],
  ["xargs", new Set(["-a", "-d", "-E", "-I", "-L", "-n", "-P", "-s"])],
]);

function staticCommandString(args, index) {
  const command = args[index];
  return command?.value == null ? null : command.value;
}

function wrappedCommandIndex(args, wrapper) {
  let index = 0;
  while (index < args.length) {
    const token = args[index];
    if (wrapper === "env" && /^[A-Za-z_][A-Za-z0-9_]*=/.test(token.source)) {
      index += 1;
      continue;
    }
    if (token.value == null) return null;
    if (token.value === "--") return index + 1;
    if (!token.value.startsWith("-") || token.value === "-") break;
    if (wrapper === "command" && ["-v", "-V"].includes(token.value)) {
      return args.length;
    }
    const [option] = token.value.split("=", 1);
    if (
      wrapperOperandOptions.get(wrapper)?.has(option) &&
      !token.value.includes("=")
    ) {
      if (args[index + 1]?.value == null) return null;
      index += 2;
    } else {
      index += 1;
    }
  }
  if (wrapper === "timeout") {
    if (args[index]?.value == null) return null;
    index += 1;
  }
  return index;
}

function commandPartsAreForbidden(name, args) {
  if (name == null) return true;
  const executable = executableName(name);
  if (isForbiddenExecutable(executable)) return true;

  if (executable === "eval") {
    if (args.length === 0 || args.some(({ value }) => value == null))
      return true;
    return shellCommandIsForbidden(args.map(({ value }) => value).join(" "));
  }

  if (["bash", "dash", "ksh", "sh", "zsh"].includes(executable)) {
    for (let index = 0; index < args.length; index += 1) {
      const option = args[index].value;
      if (option != null && /^-[^-]*c[^-]*$/.test(option)) {
        const command = staticCommandString(args, index + 1);
        return command == null || shellCommandIsForbidden(command);
      }
    }
    return false;
  }

  if (
    ["powershell", "powershell.exe", "pwsh", "pwsh.exe"].includes(executable)
  ) {
    for (let index = 0; index < args.length; index += 1) {
      const option = args[index].value;
      if (
        option != null &&
        /^-(?:c|co|com|comm|comma|comman|command)$/i.test(option)
      ) {
        const command = staticCommandString(args, index + 1);
        return command == null || shellCommandIsForbidden(command);
      }
    }
    return false;
  }

  if (executable === "env") {
    for (let index = 0; index < args.length; index += 1) {
      const token = args[index];
      if (["-S", "--split-string"].includes(token.value)) {
        const command = staticCommandString(args, index + 1);
        return command == null || shellCommandIsForbidden(command);
      }
      if (token.value?.startsWith("--split-string=")) {
        return shellCommandIsForbidden(
          token.value.slice("--split-string=".length),
        );
      }
    }
  }

  if (executable === "corepack") {
    const index = wrappedCommandIndex(args, executable);
    if (index == null || args[index]?.value == null) return true;
    const manager = args[index].value;
    return (
      isForbiddenExecutable(manager) ||
      (executableName(manager) === "pnpm" &&
        commandPartsAreForbidden(manager, args.slice(index + 1)))
    );
  }

  if (executable === "pnpm") {
    const execIndex = args.findIndex(({ value }) =>
      ["exec", "x"].includes(value),
    );
    if (execIndex !== -1) {
      let nestedIndex = execIndex + 1;
      if (args[nestedIndex]?.value === "--") nestedIndex += 1;
      const nested = args[nestedIndex]?.value;
      return (
        nested == null ||
        commandPartsAreForbidden(nested, args.slice(nestedIndex + 1))
      );
    }
    return false;
  }

  if (executable === "direnv" && args[0]?.value === "exec") {
    const nested = args[2]?.value;
    return nested == null || commandPartsAreForbidden(nested, args.slice(3));
  }

  if (genericWrappers.has(executable)) {
    if (executable === "command" && ["-v", "-V"].includes(args[0]?.value)) {
      return false;
    }
    const index = wrappedCommandIndex(args, executable);
    if (index == null || index >= args.length || args[index].value == null)
      return true;
    return commandPartsAreForbidden(args[index].value, args.slice(index + 1));
  }

  // Once the executable is statically safe, its arguments may remain dynamic.
  return false;
}

function isCatalogArgumentDispatcher(node) {
  if (node.text !== '"$@"') return false;
  for (let parent = node.parent; parent != null; parent = parent.parent) {
    if (parent.type === "function_definition") {
      return (
        staticShellWord(parent.childForFieldName("name")) ===
        "run_common_run_step"
      );
    }
  }
  return false;
}

function shellCommandIsForbidden(command) {
  const normalized = command.replaceAll(/\\\r?\n/g, "");
  const tree = shellParser.parse(normalized);
  if (tree.rootNode.hasError) return true;
  const visit = (node) => {
    if (node.type === "command") {
      const { name, args } = commandParts(node);
      if (
        !isCatalogArgumentDispatcher(node) &&
        commandPartsAreForbidden(name, args)
      ) {
        return true;
      }
    }
    if (node.type === "redirected_statement") {
      const command = node.namedChildren.find(
        (child) => child.type === "command",
      );
      if (command != null) {
        const { name } = commandParts(command);
        const executable = name == null ? null : executableName(name);
        if (["bash", "dash", "ksh", "sh", "zsh"].includes(executable)) {
          for (const redirect of node.namedChildren.filter((child) =>
            ["heredoc_redirect", "herestring_redirect"].includes(child.type),
          )) {
            const body = redirect.namedChildren.at(-1);
            const script =
              body == null ? null : (staticShellWord(body) ?? body.text);
            if (script == null || shellCommandIsForbidden(script)) return true;
          }
        }
      }
    }
    return node.namedChildren.some(visit);
  };
  return visit(tree.rootNode);
}

function repositoryPath(value) {
  return /^\.\/[A-Za-z0-9_./-]+$/.test(value ?? "") ? value.slice(2) : null;
}

function runnerReferences(source, kind) {
  if (kind === "catalog") {
    return [
      ...new Set(
        [
          ...source.matchAll(
            /\bcommand\s*:\s*["'](\.\/[A-Za-z0-9_./-]+\.sh)["']/g,
          ),
        ].map(([, candidate]) => repositoryPath(candidate)),
      ),
    ];
  }

  const tree = shellParser.parse(source.replaceAll(/\\\r?\n/g, ""));
  const references = [];
  const visit = (node) => {
    if (node.type === "command") {
      const { name, args } = commandParts(node);
      const executable = name == null ? null : executableName(name);
      if ([".", "source"].includes(executable)) {
        const sourced = repositoryPath(args[0]?.value);
        if (sourced?.endsWith(".sh"))
          references.push({ path: sourced, kind: "shell" });
      }
      if (executable === "node") {
        const catalog = args
          .map(({ value }) => repositoryPath(value))
          .find((candidate) => candidate === "scripts/run-target-catalog.mjs");
        if (catalog != null)
          references.push({ path: catalog, kind: "catalog" });
      }
    }
    node.namedChildren.forEach(visit);
  };
  visit(tree.rootNode);
  return references;
}

function workflowRunnerSeeds(command) {
  const tree = shellParser.parse(command.replaceAll(/\\\r?\n/g, ""));
  const seeds = [];
  const visit = (node) => {
    if (node.type === "command") {
      const { name, args } = commandParts(node);
      const candidates = [name, ...args.map(({ value }) => value)];
      if (
        candidates.some((candidate) => repositoryPath(candidate) === "run.sh")
      ) {
        seeds.push({ path: "run.sh", kind: "shell" });
      }
    }
    node.namedChildren.forEach(visit);
  };
  visit(tree.rootNode);
  return seeds;
}

async function automationDocumentIsForbidden(document, readRunner = text) {
  const commands = githubActionsRunCommands(document);
  if (commands.some(shellCommandIsForbidden)) return true;

  const queue = commands.flatMap(workflowRunnerSeeds);
  const visited = new Set();
  while (queue.length > 0) {
    const surface = queue.shift();
    if (visited.has(surface.path)) continue;
    visited.add(surface.path);
    const source = await readRunner(surface.path);
    if (surface.kind === "shell" && shellCommandIsForbidden(source))
      return true;
    const references = runnerReferences(source, surface.kind);
    if (surface.kind === "catalog") {
      queue.push(
        ...references.map((runner) => ({ path: runner, kind: "shell" })),
      );
    } else {
      queue.push(...references);
    }
  }
  return false;
}

function workflowWithCommand(command) {
  return `jobs:\n  check:\n    steps:\n      - run: ${JSON.stringify(command)}\n`;
}

const forbiddenCommandCorpus = [
  "npm install package",
  "npx tool",
  "sudo env FOO=bar npm test",
  "sudo -n -u root npm test",
  "ionice -c 2 npm test",
  "direnv exec . npm test",
  "corepack npm install",
  "corepack pnpm exec npm test",
  "pnpm exec npm test",
  "pnpm exec -- npm test",
  "pnpm x npx tool",
  "eval 'npm test'",
  "bash -lc 'npm test'",
  "pwsh -Command 'npx tool'",
  "powershell -Command 'npm test'",
  "env -S 'npm test'",
  "env --split-string=$'n\\x70m tool'",
  "n\\pm test",
  "n\\" + "\n" + "pm test",
  "$'n\\x70m' test",
  "$(printf npm) test",
  '"$PACKAGE_MANAGER" test',
  'eval "$COMMAND"',
  'bash -c "$COMMAND"',
  'sudo "$COMMAND" test',
  "false && npm test",
];

const allowedCommandCorpus = [
  "pnpm install --frozen-lockfile",
  "pnpm run build",
  'echo "npm and npx are not used"',
  "printf '%s\\n' 'npm install package'",
  "# npm install package",
  "cat <<'TEXT'\nnpm install package\nTEXT",
  'node ./scripts/tool.mjs "$DYNAMIC_ARGUMENT"',
  'env TOKEN="$DYNAMIC_TOKEN" pnpm run test',
  'pnpm run "$DYNAMIC_SCRIPT"',
  "command -v npm",
  "grep npm docs/package-manager.md",
];

test("enforces the pnpm-only workflow command corpus", async () => {
  for (const command of forbiddenCommandCorpus) {
    assert.equal(
      await automationDocumentIsForbidden(workflowWithCommand(command)),
      true,
      command,
    );
  }
  for (const command of allowedCommandCorpus) {
    assert.equal(
      await automationDocumentIsForbidden(workflowWithCommand(command)),
      false,
      command,
    );
  }
});

test("follows run.sh, sourced helpers, and data-driven target catalogs", async () => {
  const surfaces = new Map([
    ["run.sh", "source ./scripts/run-common.sh"],
    [
      "scripts/run-common.sh",
      "node ./scripts/run-target-catalog.mjs --step-commands",
    ],
    [
      "scripts/run-target-catalog.mjs",
      'export const lanes = [{ command: "./run-core.sh" }];',
    ],
    ["run-core.sh", "env npm test"],
  ]);
  const readRunner = async (relative) => {
    assert.ok(surfaces.has(relative), `unexpected runner surface: ${relative}`);
    return surfaces.get(relative);
  };
  assert.equal(
    await automationDocumentIsForbidden(
      workflowWithCommand("./run.sh core"),
      readRunner,
    ),
    true,
  );

  surfaces.set("run-core.sh", "pnpm run test");
  assert.equal(
    await automationDocumentIsForbidden(
      workflowWithCommand("./run.sh core"),
      readRunner,
    ),
    false,
  );
});

test("keeps direct reviewed release scripts outside recursive runner scanning", async () => {
  const publishScript = await text("scripts/publish-npm-packages.sh");
  assert.match(publishScript, /\bnpm\s+(?:view|publish)\b/);
  assert.equal(
    await automationDocumentIsForbidden(
      workflowWithCommand("./scripts/publish-npm-packages.sh"),
      async () =>
        assert.fail("direct release scripts are the explicit audit boundary"),
    ),
    false,
  );
});

test("limits the publisher to npm view and one trusted publish call site", async () => {
  const publishScript = await text("scripts/publish-npm-packages.sh");
  const tree = shellParser.parse(publishScript);
  assert.equal(tree.rootNode.hasError, false, "publisher must parse as Bash");

  const npmSubcommands = new Set();
  let npmPublishCount = 0;
  let pnpmCommandCount = 0;
  const visit = (node) => {
    if (node.type === "command") {
      const { name, args } = commandParts(node);
      const executable = name == null ? null : executableName(name);
      if (executable === "npm") {
        npmSubcommands.add(args[0]?.value);
        if (args[0]?.value === "publish") npmPublishCount += 1;
      }
      if (executable === "pnpm") pnpmCommandCount += 1;
    }
    node.namedChildren.forEach(visit);
  };
  visit(tree.rootNode);

  assert.deepEqual(
    npmSubcommands,
    new Set(),
    "all npm invocations must pass through the bounded, isolated wrapper",
  );
  assert.equal(npmPublishCount, 0);
  assert.equal(pnpmCommandCount, 0, "publisher must not invoke pnpm");
  assert.match(
    publishScript,
    /run_bounded_npm publish "\$\{publish_output\}" publish --provenance --ignore-scripts --tag "\$\{npm_tag\}" --access public[\s\\]*\n\s*--registry "\$\{canonical_registry\}" "\$\{tarballs\[index\]\}"/u,
  );
  assert.match(publishScript, /env -i/u);
  assert.match(publishScript, /scripts\/run-bounded-command\.mjs/u);
  assert.doesNotMatch(publishScript, /\bnpm\s+(?:access|dist-tag|pack)\b/u);
  assert.doesNotMatch(publishScript, /\bpnpm\s+publish\b/u);
  assert.doesNotMatch(publishScript, /\bnpx\b/u);
  assert.doesNotMatch(publishScript, /--no-provenance\b/u);
  assert.doesNotMatch(publishScript, /_authToken|:_auth\s*=/u);
});

test("uses OIDC Trusted Publishing without npm token secrets on the normal path", async () => {
  const [workflowText, checker] = await Promise.all([
    text(".github/workflows/publish.yml"),
    text("scripts/check-npm-trusted-publishing.mjs"),
  ]);
  const workflow = loadYaml(workflowText);
  const buildJob = workflow.jobs["build-release-assets"];
  const npmReleaseJob = workflow.jobs["npm-publish-stable"];
  const releaseJob = workflow.jobs["publish-release-assets"];
  const buildSteps = buildJob.steps;
  const npmSteps = npmReleaseJob.steps;
  const artifactDownloadIndex = npmSteps.findIndex(
    ({ name }) => name === "Download immutable npm package artifact by ID",
  );
  const artifactVerificationIndex = npmSteps.findIndex(
    ({ name }) => name === "Verify downloaded npm package inventory",
  );
  const preflightIndex = npmSteps.findIndex(
    ({ name }) => name === "Check npm Trusted Publishing prerequisites",
  );
  const publishIndex = npmSteps.findIndex(
    ({ name }) => name === "Publish npm packages to npmjs",
  );
  const smokeStep = releaseJob.steps.find(
    ({ name }) => name === "Smoke test packages from npmjs",
  );

  assert.equal(Object.hasOwn(buildJob, "environment"), false);
  assert.equal(Object.hasOwn(buildJob.permissions, "id-token"), false);
  assert.ok(
    buildSteps.some(({ name }) => name === "Install dependencies") &&
      buildSteps.some(
        ({ name }) => name === "Build packages and managed artifacts",
      ),
  );
  assert.equal(npmReleaseJob.environment, "npm-publish-stable");
  assert.equal(npmReleaseJob["timeout-minutes"], 110);
  assert.deepEqual(npmReleaseJob.permissions, {
    actions: "read",
    contents: "read",
    "id-token": "write",
  });
  assert.ok(
    artifactDownloadIndex >= 0 &&
      artifactDownloadIndex < artifactVerificationIndex &&
      artifactVerificationIndex < preflightIndex &&
      preflightIndex < publishIndex,
  );
  assert.equal(
    npmSteps[artifactDownloadIndex].env.ARTIFACT_ID,
    "${{ needs.build-release-assets.outputs.npm_artifact_id }}",
  );
  assert.equal(
    npmSteps[artifactDownloadIndex].env.EXPECTED_ARTIFACT_DIGEST,
    "${{ needs.build-release-assets.outputs.npm_artifact_digest }}",
  );
  assert.match(
    npmSteps[artifactDownloadIndex].run,
    /artifacts\/\$\{ARTIFACT_ID\}\/zip[\s\S]*sha256sum --check --strict/iu,
  );
  assert.match(
    npmSteps[artifactVerificationIndex].run,
    /sha256sum --check --strict[\s\S]*inspect-packed-npm-assets\.mjs/iu,
  );
  assert.equal(
    npmSteps[preflightIndex].env.NPM_TRUSTED_PUBLISHING_ENVIRONMENT,
    "npm-publish-stable",
  );
  assert.equal(
    npmSteps[preflightIndex].run,
    "node scripts/check-npm-trusted-publishing.mjs",
  );
  assert.equal(
    npmSteps.some(({ name }) =>
      /Install dependencies|Build packages/iu.test(name),
    ),
    false,
  );
  assert.doesNotMatch(
    JSON.stringify(npmSteps),
    /(?:pnpm|npm)\s+(?:install|ci|run|rebuild)\b/iu,
  );
  assert.match(npmSteps[publishIndex].run, /publish-npm-packages\.sh/u);
  assert.match(smokeStep.run, /release-smoke-npm-packages\.sh/);

  const automation = (await automationYamlTexts()).join("\n");
  for (const forbidden of [
    "MIDNIGHTCI_NPMJS_TOKEN",
    "NPMJS_RELEASE_TOKEN",
    "NODE_AUTH_TOKEN",
    "NPM_TOKEN",
  ]) {
    assert.doesNotMatch(automation, new RegExp(forbidden, "u"));
  }
  assert.match(checker, /11\.5\.1/u);
  assert.match(checker, /ACTIONS_ID_TOKEN_REQUEST_URL/u);
  assert.match(checker, /ACTIONS_ID_TOKEN_REQUEST_TOKEN/u);
  assert.match(checker, /cannot be verified without an actual publish/iu);
  assert.doesNotMatch(checker, /(?:jwt|id_token).*decode/iu);
});

test("PR validation workflows include the milestone-1.0.0 base", async () => {
  for (const workflow of [
    ".github/workflows/quality.yml",
    ".github/workflows/docs.yml",
    ".github/workflows/fuzz.yml",
  ]) {
    const parsed = await text(workflow).then(loadYaml);
    assert.deepEqual(parsed.on.pull_request.branches, [
      "main",
      "develop",
      "milestone-1.0.0",
    ]);
  }
  const ci = await text(".github/workflows/ci.yml").then(loadYaml);
  assert.equal(
    Object.hasOwn(ci.on, "pull_request"),
    true,
    "CI pull_request trigger must remain unfiltered",
  );
});

test("shared setup freezes installs and Quality always runs the explicit audit", async () => {
  const [action, quality] = await Promise.all([
    text(".github/actions/setup-node-pnpm/action.yml").then(loadYaml),
    text(".github/workflows/quality.yml").then(loadYaml),
  ]);

  assert.equal(action.inputs.install.default, "true");
  assert.equal(
    action.inputs["install-args"].default,
    "--frozen-lockfile --prefer-offline",
  );
  const installStep = action.runs.steps.find(
    ({ name }) => name === "Install dependencies",
  );
  assert.equal(installStep.if, "inputs.install == 'true'");
  assert.equal(installStep.env.INSTALL_ARGS, "${{ inputs.install-args }}");
  assert.equal(installStep.run, "pnpm install ${INSTALL_ARGS}");

  const qualitySteps = quality.jobs.quality.steps;
  const setupStep = qualitySteps.find(
    ({ name }) => name === "Set up Node.js, pnpm, and Compact",
  );
  const auditStep = qualitySteps.find(
    ({ name }) => name === "Audit dependencies",
  );
  assert.equal(Object.hasOwn(setupStep, "if"), false);
  assert.equal(Object.hasOwn(auditStep, "if"), false);
  assert.equal(auditStep.run, "pnpm audit --audit-level low");
  assert.ok(qualitySteps.indexOf(setupStep) < qualitySteps.indexOf(auditStep));

  for (const name of [
    "Build typecheck prerequisites",
    "Typecheck all workspaces",
    "Run static contract checks",
  ]) {
    const step = qualitySteps.find((candidate) => candidate.name === name);
    assert.equal(
      step.if,
      "steps.scope.outputs.full_quality_required == 'true'",
      `${name} must remain conditional after the unconditional audit`,
    );
    assert.ok(qualitySteps.indexOf(step) > qualitySteps.indexOf(auditStep));
  }
});

test("allows only manual dispatch to reach publication jobs and protects Trusted Publishing identity", async () => {
  const publishText = await text(".github/workflows/publish.yml");
  const publish = loadYaml(publishText);

  assert.deepEqual(Object.keys(publish.on), ["workflow_dispatch"]);
  assert.equal(Object.hasOwn(publish.on, "push"), false);

  const buildJob = publish.jobs["build-release-assets"];
  const npmReleaseJob = publish.jobs["npm-publish-stable"];
  assert.equal(npmReleaseJob.environment, "npm-publish-stable");
  assert.deepEqual(npmReleaseJob.permissions, {
    actions: "read",
    contents: "read",
    "id-token": "write",
  });
  assert.equal(Object.hasOwn(buildJob, "environment"), false);
  assert.equal(Object.hasOwn(buildJob.permissions, "id-token"), false);
  for (const [jobName, job] of Object.entries(publish.jobs)) {
    if (jobName === "npm-publish-stable") continue;
    assert.notEqual(job.environment, "npm-publish-stable");
  }
  assert.deepEqual(buildJob.needs, ["validate-dispatch-ref"]);

  const publishCondition = buildJob.if;
  assert.match(publishCondition, /^github\.event_name == 'workflow_dispatch'/u);
  assert.match(publishCondition, /github\.ref_type == 'branch'/u);
  assert.match(
    publishCondition,
    /inputs\.channel == 'snapshot' && github\.ref == 'refs\/heads\/develop'/u,
  );
  assert.match(
    publishCondition,
    /inputs\.channel == 'rc'[\s\S]*github\.ref == 'refs\/heads\/main'[\s\S]*github\.ref == 'refs\/heads\/develop'/u,
  );
  assert.match(
    publishCondition,
    /inputs\.channel == 'release' && github\.ref == 'refs\/heads\/main'/u,
  );
  assert.match(
    publishCondition,
    /startsWith\(github\.ref, 'refs\/heads\/milestone-'\)/u,
  );
  assert.match(publishCondition, /github\.ref != 'refs\/heads\/milestone-'/u);
  assert.match(publishCondition, /!contains\(github\.ref_name, '\/'\)/u);
  assert.doesNotMatch(publishCondition, /github\.event_name == 'push'/u);

  const gate = publish.jobs["validate-dispatch-ref"];
  assert.ok(gate, "manual dispatch must have a checkout-free fail-closed gate");
  assert.deepEqual(gate.permissions, {});
  assert.equal(Object.hasOwn(gate, "if"), false);
  assert.equal(Object.hasOwn(gate, "environment"), false);
  assert.equal(
    gate.steps.some((step) => Object.hasOwn(step, "uses")),
    false,
  );
  assert.match(JSON.stringify(gate), /refs\/heads\/(?:main|develop)/u);

  const reachesBuild = (jobName, visited = new Set()) => {
    if (jobName === "build-release-assets") return true;
    if (visited.has(jobName)) return false;
    visited.add(jobName);
    const needs = publish.jobs[jobName]?.needs ?? [];
    return needs.some((dependency) =>
      reachesBuild(dependency, new Set(visited)),
    );
  };
  for (const jobName of [
    "sign-release-assets",
    "npm-publish-stable",
    "publish-release-assets",
    "validate-github-release-context",
    "github-release-provenance",
    "finalize-github-release",
    "verify-github-release-provenance",
  ]) {
    assert.equal(
      reachesBuild(jobName),
      true,
      `${jobName} must remain downstream of the dispatch-only build gate`,
    );
  }

  const publishSteps = npmReleaseJob.steps;
  const publishCheckout = publishSteps.find((step) =>
    String(step.uses ?? "").startsWith("actions/checkout@"),
  );
  assert.equal(publishCheckout.with.ref, "${{ github.sha }}");
  assert.equal(publishCheckout.with["persist-credentials"], false);
  assert.equal(publishCheckout.with["sparse-checkout-cone-mode"], false);
  assert.deepEqual(publishCheckout.with["sparse-checkout"].trim().split("\n"), [
    ".nvmrc",
    "scripts/check-npm-trusted-publishing.mjs",
    "scripts/did-workspace-catalog.mjs",
    "scripts/inspect-packed-npm-assets.mjs",
    "scripts/publish-npm-packages.sh",
    "scripts/release-validate-context.sh",
    "scripts/run-bounded-command.mjs",
    "scripts/verify-npm-package-identity.mjs",
  ]);
  assert.doesNotMatch(
    publishCheckout.with["sparse-checkout"],
    /package\.json/u,
  );
  assert.doesNotMatch(
    publishText,
    /(?:MIDNIGHTCI_NPMJS_TOKEN|NPMJS_RELEASE_TOKEN|NODE_AUTH_TOKEN|NPM_TOKEN)/u,
  );
  assert.match(publishText, /Check npm Trusted Publishing prerequisites/u);
  assert.ok(
    publish.jobs["sign-release-assets"],
    "signing must not share the npm-publish-stable job/environment",
  );
  assert.ok(
    publish.jobs["publish-release-assets"],
    "GHCR publication must not share the npm-publish-stable job/environment",
  );
});

test("release environment gate rejects every disallowed dispatch ref and channel", async (t) => {
  const publish = loadYaml(await text(".github/workflows/publish.yml"));
  const runGate = (workflow, values) => {
    const script = workflow.jobs["validate-dispatch-ref"].steps[0].run;
    return spawnSync("bash", ["-c", script], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...values },
    });
  };

  const publishCases = [
    ["snapshot develop", 0, "snapshot", "refs/heads/develop", "branch"],
    ["rc main", 0, "rc", "refs/heads/main", "branch"],
    ["rc develop", 0, "rc", "refs/heads/develop", "branch"],
    ...["milestone-1.0.0", "milestone-2.0.0"].flatMap((branch) => [
      [`rc ${branch}`, 0, "rc", `refs/heads/${branch}`, "branch"],
      [`snapshot ${branch}`, 1, "snapshot", `refs/heads/${branch}`, "branch"],
      [`release ${branch}`, 1, "release", `refs/heads/${branch}`, "branch"],
    ]),
    ...[
      "milestone",
      "milestone-",
      "milestones-1.0.0",
      "not-milestone-1.0.0",
      "Milestone-1.0.0",
      "feature/milestone-1.0.0",
      "milestone-1.0.0/nested",
      "milestone-/nested",
    ].map((branch) => [
      `rc ${branch}`,
      1,
      "rc",
      `refs/heads/${branch}`,
      "branch",
    ]),
    ["milestone tag", 1, "rc", "refs/tags/milestone-1.0.0", "tag"],
    ["release main", 0, "release", "refs/heads/main", "branch"],
    ["snapshot main", 1, "snapshot", "refs/heads/main", "branch"],
    ["rc feature", 1, "rc", "refs/heads/feature", "branch"],
    ["release develop", 1, "release", "refs/heads/develop", "branch"],
    ["tag named main", 1, "release", "refs/tags/main", "tag"],
    ["unsupported channel", 1, "unsupported", "refs/heads/main", "branch"],
  ];
  for (const [name, expectedStatus, channel, ref, refType] of publishCases) {
    await t.test(name, () => {
      const result = runGate(publish, {
        DISPATCH_CHANNEL: channel,
        DISPATCH_REF: ref,
        DISPATCH_REF_TYPE: refType,
      });
      assert.equal(result.status, expectedStatus, result.stderr);
      assert.doesNotMatch(
        `${result.stdout}\n${result.stderr}`,
        /token|secret/iu,
      );
    });
  }
});

test("pins every third-party action used by the publish workflow", async () => {
  const [workflow, publisher] = await Promise.all([
    text(".github/workflows/publish.yml").then(loadYaml),
    text("scripts/publish-github-release-assets.sh"),
  ]);
  const provenanceJob = workflow.jobs["github-release-provenance"];
  assert.match(
    provenanceJob.uses,
    /^slsa-framework\/slsa-github-generator\/\.github\/workflows\/generator_generic_slsa3\.yml@[0-9a-f]{40}$/u,
  );
  assert.equal(
    provenanceJob.with["compile-generator"],
    true,
    "a commit-pinned SLSA generator must compile from pinned source because release-binary mode requires a tag ref",
  );
  const provenancePin = provenanceJob.uses.split("@").at(-1);
  assert.match(
    publisher,
    new RegExp(
      `slsa-framework/slsa-github-generator/\\.github/workflows/generator_generic_slsa3\\.yml@${provenancePin}`,
      "u",
    ),
    "the attestation certificate and builder identity must match the pinned reusable workflow",
  );

  const actionUses = [];
  for (const job of Object.values(workflow.jobs)) {
    if (typeof job.uses === "string") actionUses.push(job.uses);
    for (const step of job.steps ?? []) {
      if (typeof step.uses === "string") actionUses.push(step.uses);
    }
  }
  for (const uses of actionUses.filter((value) => !value.startsWith("./"))) {
    assert.match(uses, /@[0-9a-f]{40}$/u, uses);
  }
});

function assertReleaseContextEnv(step) {
  assert.match(step.env.CHANNEL, /outputs\.channel/);
  assert.match(step.env.BASE_VERSION, /outputs\.base_version/);
  assert.match(step.env.RELEASE_VERSION, /outputs\.version/);
  assert.match(step.env.RC_INDEX, /outputs\.rc_index/);
}

function assertUsesTrustedGithubRefEnvironment(step) {
  for (const name of ["GITHUB_REF", "GITHUB_REF_NAME", "GITHUB_REF_TYPE"]) {
    assert.equal(
      Object.hasOwn(step.env ?? {}, name),
      false,
      `${step.name} must use GitHub's immutable default ${name}`,
    );
  }
}

function assertPrivilegedReleaseBoundary(step, boundaryCommand) {
  assert.ok(step, `missing privileged boundary for ${boundaryCommand}`);
  const validationCommand = "./scripts/release-validate-context.sh";
  const validationIndex = step.run.indexOf(validationCommand);
  const boundaryIndex = step.run.indexOf(boundaryCommand);
  assert.ok(
    validationIndex >= 0,
    `${step.name} must revalidate release context`,
  );
  assert.ok(
    boundaryIndex > validationIndex,
    `${step.name} must revalidate before its privileged command`,
  );

  const interveningLines = step.run
    .slice(validationIndex + validationCommand.length, boundaryIndex)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of interveningLines) {
    assert.match(
      line,
      /^[A-Z][A-Z0-9_]*=.*\\$/u,
      `${step.name} must not run another command after context validation`,
    );
  }
  assertReleaseContextEnv(step);
  assertUsesTrustedGithubRefEnvironment(step);
}

test("revalidates release context at every privileged publication boundary", async () => {
  const [workflow, resolver, validator] = await Promise.all([
    text(".github/workflows/publish.yml").then(loadYaml),
    text("scripts/release-resolve-context.sh"),
    text("scripts/release-validate-context.sh"),
  ]);
  for (const script of [resolver, validator]) {
    assert.match(script, /\$\{GITHUB_REF:\?GITHUB_REF is required\}/u);
    assert.match(
      script,
      /\$\{GITHUB_REF_TYPE:\?GITHUB_REF_TYPE is required\}/u,
    );
    assert.doesNotMatch(script, /GITHUB_REF_NAME/u);
  }
  assert.equal(workflow.on.workflow_dispatch.inputs.version.required, true);
  assert.match(
    workflow.on.workflow_dispatch.inputs.version.description,
    /stable semantic version/iu,
  );
  assert.equal(
    workflow.jobs["build-release-assets"].outputs.base_version,
    "${{ steps.version.outputs.base_version }}",
  );
  assert.equal(
    workflow.jobs["build-release-assets"].outputs.rc_index,
    "${{ steps.context.outputs.rc_index }}",
  );

  assertUsesTrustedGithubRefEnvironment(
    workflow.jobs["build-release-assets"].steps.find(
      ({ name }) => name === "Resolve publication context",
    ),
  );
  assertPrivilegedReleaseBoundary(
    workflow.jobs["sign-release-assets"].steps.find(
      ({ name }) => name === "Sign GitHub Release assets",
    ),
    "./scripts/release-sign-assets.sh",
  );
  assertPrivilegedReleaseBoundary(
    workflow.jobs["npm-publish-stable"].steps.find(
      ({ name }) => name === "Publish npm packages to npmjs",
    ),
    "./scripts/publish-npm-packages.sh",
  );
  assertPrivilegedReleaseBoundary(
    workflow.jobs["publish-release-assets"].steps.find(
      ({ name }) => name === "Publish and verify GHCR ZK artifact",
    ),
    "./scripts/publish-ghcr-zk-artifact.sh",
  );

  const validationJob = workflow.jobs["validate-github-release-context"];
  assert.deepEqual(validationJob.needs, ["publish-release-assets"]);
  const validationStep = validationJob.steps.find(
    ({ name }) => name === "Revalidate release context",
  );
  assert.equal(validationStep.run, "./scripts/release-validate-context.sh");
  assertReleaseContextEnv(validationStep);
  assertUsesTrustedGithubRefEnvironment(validationStep);
  assert.ok(
    workflow.jobs["github-release-provenance"].needs.includes(
      "validate-github-release-context",
    ),
  );

  const finalizeStep = workflow.jobs["finalize-github-release"].steps.find(
    ({ name }) => name === "Publish and verify GitHub Release assets",
  );
  assertPrivilegedReleaseBoundary(
    finalizeStep,
    "./scripts/publish-github-release-assets.sh",
  );
  const extractionIndex = finalizeStep.run.indexOf(
    "node scripts/extract-changelog-section.mjs",
  );
  const finalValidationIndex = finalizeStep.run.indexOf(
    "./scripts/release-validate-context.sh",
  );
  assert.ok(
    extractionIndex >= 0 && extractionIndex < finalValidationIndex,
    "reviewed changelog notes must be generated before privileged context validation",
  );
  assert.match(
    finalizeStep.run,
    /extract-changelog-section\.mjs[\s\\]*\n\s*--version "\$\{BASE_VERSION\}"[\s\\]*\n\s*--output-file "\$\{notes_file\}"/u,
  );
  assert.match(
    finalizeStep.run,
    /publish-github-release-assets\.sh --notes-file "\$\{notes_file\}"/u,
  );
  const notesPreflight = workflow.jobs["build-release-assets"].steps.find(
    ({ name }) => name === "Preflight reviewed GitHub Release notes",
  );
  assert.equal(
    notesPreflight.if,
    "steps.context.outputs.channel != 'snapshot'",
  );
  assert.match(notesPreflight.run, /extract-changelog-section\.mjs/u);
  assert.match(notesPreflight.run, /validate-release-notes\.mjs/u);
});

test("keeps GitHub Release notes, assets, and provenance immutable across reruns", async () => {
  const [
    publisher,
    releaseReader,
    stateVerifier,
    notesVerifier,
    provenanceVerifier,
  ] = await Promise.all([
    text("scripts/publish-github-release-assets.sh"),
    text("scripts/read-github-release-state.sh"),
    text("scripts/verify-github-release-state.mjs"),
    text("scripts/validate-release-notes.mjs"),
    text("scripts/verify-slsa-provenance.mjs"),
  ]);
  assert.match(publisher, /--notes-file/u);
  assert.match(releaseReader, /--json isDraft,isPrerelease,assets,body/u);
  assert.match(releaseReader, /verify-github-tag-target\.mjs/u);
  assert.match(releaseReader, /commits\/\$\{release_tag\}/u);
  assert.match(publisher, /verify-github-release-state\.mjs/u);
  assert.match(releaseReader, /scripts\/run-bounded-command\.mjs/u);
  assert.match(releaseReader, /classify-github-release-view\.mjs/u);
  assert.match(publisher, /multiple\.intoto\.jsonl/u);
  assert.match(publisher, /attestation verify/u);
  assert.match(publisher, /--bundle/u);
  assert.match(publisher, /--cert-identity/u);
  assert.match(publisher, /--cert-oidc-issuer/u);
  assert.match(publisher, /https:\/\/slsa\.dev\/provenance\/v0\.2/u);
  assert.match(provenanceVerifier, /workflow_dispatch/u);
  assert.match(publisher, /\.github\/workflows\/publish\.yml/u);
  assert.match(notesVerifier, /exactly one terminal newline/u);
  assert.match(stateVerifier, /remoteNames\.size !== remoteNameList\.length/u);
  assert.doesNotMatch(publisher, /--notes(?:\s|$)/u);
  assert.doesNotMatch(publisher, /gh\s+release\s+(?:edit|upload)/u);
});

function compareVersions(left, right) {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] - rightParts[index];
    }
  }
  return 0;
}

function nanoid3OverrideFloor(range) {
  const trimmed = String(range ?? "").trim();
  const bounded = /^(?:\^|~)?(3\.\d+\.\d+)$/.exec(trimmed);
  if (bounded) return bounded[1];
  const explicit = /^>=\s*(3\.\d+\.\d+)\s+<\s*4(?:\.0\.0)?$/.exec(trimmed);
  return explicit?.[1] ?? null;
}

function resolvedNanoid3Versions(lockfile) {
  const document = loadYaml(lockfile);
  if (document == null || typeof document !== "object") return [];

  const packages = document.packages;
  if (packages == null || typeof packages !== "object") return [];

  return [
    ...new Set(
      Object.keys(packages).flatMap((packageKey) => {
        const match = /^nanoid@(3\.\d+\.\d+)(?:\(.*\))?$/.exec(packageKey);
        return match == null ? [] : [match[1]];
      }),
    ),
  ];
}

test("extracts compatible nanoid 3.x floors and compares versions semantically", () => {
  assert.equal(nanoid3OverrideFloor("^3.3.18"), "3.3.18");
  assert.equal(nanoid3OverrideFloor("~3.3.19"), "3.3.19");
  assert.equal(nanoid3OverrideFloor(">=3.3.18 <4"), "3.3.18");
  assert.equal(nanoid3OverrideFloor("^3.3.17"), "3.3.17");
  assert.equal(nanoid3OverrideFloor("*"), null);
  assert.ok(compareVersions("3.3.17", "3.3.18") < 0);
  assert.ok(compareVersions("3.3.19", "3.3.18") > 0);
  assert.ok(compareVersions("3.10.0", "3.3.18") > 0);
  assert.equal(compareVersions("3.3.18", "3.3.18"), 0);
  assert.deepEqual(
    resolvedNanoid3Versions(`
lockfileVersion: '9.0'
packages:
    "nanoid@3.3.18":
      resolution: {integrity: first}
    'nanoid@3.3.19(peer@1.0.0)': {resolution: {integrity: second}}
    nanoid@5.1.6: {}
snapshots: {nanoid@3.2.0: {}}
`),
    ["3.3.18", "3.3.19"],
  );
});

test("devloops policy keeps supported explicit routing, provenance, dynamic cost, and mandatory lenses", async () => {
  const config = await text(".devloops");
  assert.match(config, /strategy:\n  default: github-first/);
  assert.match(config, /inputSource:\n  default: tracker/);
  assert.match(config, /maxCopilotRounds: 0/);
  assert.match(config, /requireFanoutProvenance: true/);
  assert.match(config, /dynamicAngles: true/);
  assert.match(
    config,
    /blockCleanOnFindingSeverities:\n      - must-fix\n      - worth-fixing-now/g,
  );
  for (const lens of [
    "pr-description",
    "pr-checklist-matrix",
    "correctness",
    "coverage",
    "security",
    "midnight-did-surface",
  ]) {
    assert.match(config, new RegExp(`- ${lens}`));
  }
  assert.doesNotMatch(config, /external-review/);
  assert.match(config, /independent-review/);
  assert.match(config, /not Pat and not a substitute/);
});

test("code-scanning supply-chain remediations do not regress", async () => {
  const [workflows, packageJson, lockfile] = await Promise.all([
    automationYamlTexts(),
    text("package.json").then((contents) => JSON.parse(contents)),
    text("pnpm-lock.yaml"),
  ]);

  for (const workflow of workflows) {
    assert.equal(
      await automationDocumentIsForbidden(workflow),
      false,
      `workflow ${loadYaml(workflow)?.name ?? "document"} and delegated runner lanes must not invoke npm or npx`,
    );
  }

  const safeNanoid3Floor = "3.3.18";
  const overrideFloor = nanoid3OverrideFloor(
    packageJson.pnpm?.overrides?.nanoid,
  );
  assert.ok(
    overrideFloor != null &&
      compareVersions(overrideFloor, safeNanoid3Floor) >= 0,
    `root nanoid override must declare a compatible 3.x floor at or above ${safeNanoid3Floor}`,
  );

  const resolvedVersions = resolvedNanoid3Versions(lockfile);
  assert.ok(resolvedVersions.length > 0, "lockfile must resolve nanoid 3.x");
  for (const version of resolvedVersions) {
    assert.ok(
      compareVersions(version, safeNanoid3Floor) >= 0,
      `resolved nanoid ${version} is below the safe ${safeNanoid3Floor} floor`,
    );
  }
});

test("pnpm supply-chain policy stays strict with only reviewed exact-version exclusions", async () => {
  const [workspaceText, npmrc, packageJson] = await Promise.all([
    text("pnpm-workspace.yaml"),
    text(".npmrc"),
    text("package.json").then((contents) => JSON.parse(contents)),
  ]);
  const workspace = loadYaml(workspaceText);

  assert.equal(packageJson.packageManager, "pnpm@10.34.5");
  assert.equal(packageJson.engines.node, ">=24");
  assert.equal(packageJson.devDependencies["js-yaml"], "4.3.2");
  assert.equal(packageJson.pnpm.overrides["js-yaml"], "^4.3.2");
  assert.equal(npmrc.match(/^engine-strict=true$/gm)?.length, 1);
  assert.equal(npmrc.match(/^min-release-age=7$/gm)?.length, 1);

  assert.equal(workspace.blockExoticSubdeps, true);
  assert.equal(workspace.minimumReleaseAge, 10080);
  assert.equal(workspace.trustPolicy, "no-downgrade");
  assert.deepEqual(workspace.minimumReleaseAgeExclude, [
    "@midnight-ntwrk/compact-js@3.0.0",
    "@midnight-ntwrk/midnight-js-contracts@5.0.0",
    "@midnight-ntwrk/midnight-js-fetch-zk-config-provider@5.0.0",
    "@midnight-ntwrk/midnight-js-http-client-proof-provider@5.0.0",
    "@midnight-ntwrk/midnight-js-indexer-public-data-provider@5.0.0",
    "@midnight-ntwrk/midnight-js-level-private-state-provider@5.0.0",
    "@midnight-ntwrk/midnight-js-node-zk-config-provider@5.0.0",
    "@midnight-ntwrk/midnight-js-protocol@5.0.0",
    "@midnight-ntwrk/midnight-js-types@5.0.0",
    "@midnight-ntwrk/midnight-js-utils@5.0.0",
    "@midnight-ntwrk/wallet-sdk-abstractions@3.0.0",
    "@midnight-ntwrk/wallet-sdk-address-format@4.0.0",
    "@midnight-ntwrk/wallet-sdk-capabilities@4.0.0",
    "@midnight-ntwrk/wallet-sdk-dust-wallet@5.0.0",
    "@midnight-ntwrk/wallet-sdk-facade@5.0.0",
    "@midnight-ntwrk/wallet-sdk-hd@4.0.0",
    "@midnight-ntwrk/wallet-sdk-indexer-client@2.0.0",
    "@midnight-ntwrk/wallet-sdk-node-client@2.0.0",
    "@midnight-ntwrk/wallet-sdk-prover-client@2.0.0",
    "@midnight-ntwrk/wallet-sdk-runtime@2.0.0",
    "@midnight-ntwrk/wallet-sdk-shielded@4.0.0",
    "@midnight-ntwrk/wallet-sdk-unshielded-wallet@4.0.0",
    "@midnight-ntwrk/wallet-sdk-utilities@1.3.0",
    "@midnightntwrk/ledger-v9@1.0.0",
    "@midnightntwrk/onchain-runtime-v4@4.0.0",
    "@midnightntwrk/wallet-sdk-address-format@4.0.0",
    "@midnightntwrk/zkir-v2@2.2.0",
    "brace-expansion@5.0.8",
    "mermaid@11.16.1",
    "pnpm@10.34.4",
    "js-yaml@4.3.2",
  ]);
  assert.deepEqual(workspace.trustPolicyExclude, [
    "semver@6.3.1",
    "undici-types@6.21.0",
    "tinyexec@1.2.2",
    "pino@9.14.0",
  ]);

  const trustExclusions = workspaceText.match(
    /^trustPolicyExclude:\n((?: {2}.*(?:\n|$))*)/m,
  );
  assert.ok(trustExclusions, "trustPolicyExclude must remain explicit");
  assert.match(
    trustExclusions[1],
    /pino@9\.14\.0[\s\S]*already-locked[\s\S]*integrity matches npm[\s\S]*signed upstream tag commit 339f1d6c899fa584324e15c587fbd811664dd07c[\s\S]*lacks[\s\S]*trusted-publisher provenance used by pino@9\.13\.1/,
  );
});

test("the default Nix devshell provides GitHub CLI", async () => {
  const devshell = await text("nix/devshells/default.nix");
  const packages = devshell.match(
    /devShells\.default\s*=\s*pkgs\.mkShell\s*\{[\s\S]*?packages\s*=\s*with pkgs;\s*\[([\s\S]*?)\];/u,
  );
  assert.ok(packages, "default devshell package list must remain explicit");
  assert.match(packages[1], /^\s*gh\s*$/mu);
});

test("branch, runtime, local-validation, and exact-head review invariants stay documented", async () => {
  const [agent, ignore, packageJson, policy] = await Promise.all([
    text("AGENT.md"),
    text(".gitignore"),
    text("package.json").then((contents) => JSON.parse(contents)),
    text(".github/review-policy.json").then((contents) => JSON.parse(contents)),
  ]);
  assert.match(agent, /origin\/develop.*normal feature integration base/);
  assert.match(agent, /main.*default.*release branch/);
  assert.match(agent, /existing PR.*actual base/i);
  assert.match(agent, /records only `requested`/);
  assert.match(agent, /audit-pr-feedback\.mjs/);
  assert.match(agent, /check commits you authored or rewrote/);
  assert.match(agent, /GPG or SSH signature/);
  assert.match(agent, /GitHub branch protection enforces verified signatures and the required DCO/);
  assert.match(packageJson.scripts.verify, /coverage:all/);
  for (const runtimePath of [
    "/.pi-subagents/",
    "/.pi/subagents/",
    "/.pi/runner-coordination/",
    "/.pi/dev-loop-retrospective-checkpoint.json",
  ]) {
    assert.match(ignore, new RegExp(runtimePath.replaceAll("/", "\\/")));
  }
  assert.deepEqual(policy.audit.requiredReviewerLogins, ["patextreme"]);
  assert.deepEqual(policy.commitIntegrity.acceptedSignatureTypes, [
    "GpgSignature",
    "SshSignature",
  ]);
  assert.deepEqual(policy.commitIntegrity.dcoExemptBots, [
    {
      authorLogin: "dependabot[bot]",
      signatureSignerLogins: ["web-flow"],
    },
    {
      authorLogin: "renovate[bot]",
      signatureSignerLogins: ["web-flow"],
    },
  ]);
});
