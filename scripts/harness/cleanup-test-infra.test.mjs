import { deepEqual, equal, match } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL("../cleanup-test-infra.sh", import.meta.url),
);
const defaultCompose = fileURLToPath(
  new URL("../../packages/api/standalone.yml", import.meta.url),
);

test("manual test cleanup is scoped to the requested Compose project and file", (t) => {
  const bin = mkdtempSync(join(tmpdir(), "did-cleanup-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(
    join(bin, "docker"),
    '#!/usr/bin/env bash\nprintf "%s\\n" "$@"\n',
    {
      mode: 0o700,
    },
  );
  const run = (...args) =>
    spawnSync("bash", [script, ...args], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
    });

  const project = "did-api-test-3de339c9-710a-46ad-b3a1-ae8cd3abbc60";
  const compose = join(bin, "custom compose.yml");
  writeFileSync(compose, "services: {}\n");

  for (const [args, expectedCompose] of [
    [[project], defaultCompose],
    [[project, compose], compose],
  ]) {
    const result = run(...args);
    equal(result.status, 0, result.stderr);
    deepEqual(result.stdout.trim().split("\n"), [
      "compose",
      "-p",
      project,
      "-f",
      expectedCompose,
      "down",
      "--remove-orphans",
    ]);
  }

  for (const args of [[], ["midnight-network"], ["did-api-test-"], ["--all"]]) {
    const result = run(...args);
    equal(result.status, 2);
    equal(result.stdout, "");
    match(result.stderr, /Usage:/u);
  }

  const missingCompose = run(project, join(bin, "missing.yml"));
  equal(missingCompose.status, 2);
  equal(missingCompose.stdout, "");
  match(missingCompose.stderr, /Compose file does not exist/u);
});
