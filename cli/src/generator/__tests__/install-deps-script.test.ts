// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

const scriptCopies = [
  "cli/shared-platform-engineering/docker-templates/install-deps.sh",
  "runtime/shared-platform-engineering/docker-templates/install-deps.sh",
];

describe("install-deps.sh bun install flags (#993)", () => {
  it.each(scriptCopies)("%s passes only supported concurrency flags", (relativePath) => {
    const script = readFileSync(resolve(repoRoot, relativePath), "utf-8");

    expect(script).not.toContain("--concurrent-tasks");
    expect(script).toContain('--network-concurrency "$BUN_INSTALL_CONCURRENCY"');
    expect(script).toContain('--concurrent-scripts "$BUN_INSTALL_CONCURRENCY"');
  });

  it("keeps the cli and runtime copies identical", () => {
    const [cliCopy, runtimeCopy] = scriptCopies.map((relativePath) =>
      readFileSync(resolve(repoRoot, relativePath), "utf-8"),
    );

    expect(runtimeCopy).toBe(cliCopy);
  });
});
