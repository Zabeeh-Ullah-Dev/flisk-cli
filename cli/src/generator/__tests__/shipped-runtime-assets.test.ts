// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GUARDED_INSTALL_DEPS_HASHES,
  isGuardedInstallDeps,
  isShippedRuntimeAsset,
  SHIPPED_RUNTIME_ASSET_HASHES,
  withIgnoreScripts,
} from "../shipped-runtime-assets.js";

const templates = resolve(
  __dirname,
  "../../../../runtime/shared-platform-engineering/docker-templates",
);
const oldScript = readFileSync(resolve(__dirname, "fixtures/install-deps-1.4.86.sh"));

describe("shipped runtime assets", () => {
  it("lists the current version of every docker-templates script, so the next release still recognises it", () => {
    for (const name of readdirSync(templates)) {
      const text = readFileSync(resolve(templates, name), "utf-8").replace(/\r\n/g, "\n");
      const hash = createHash("sha256").update(text).digest("hex");
      expect(
        SHIPPED_RUNTIME_ASSET_HASHES[name] ?? [],
        `append ${hash} to "${name}" in cli/src/generator/shipped-runtime-assets.ts and keep the older hashes`,
      ).toContain(hash);
    }
  });

  it("recognises the install-deps.sh of 1.4.86, with LF or CRLF line endings", () => {
    expect(isShippedRuntimeAsset("install-deps.sh", oldScript)).toBe(true);
    const crlf = Buffer.from(oldScript.toString("utf-8").replace(/\n/g, "\r\n"));
    expect(isShippedRuntimeAsset("install-deps.sh", crlf)).toBe(true);
  });

  it("recognises install-deps.sh with only --ignore-scripts added: the starters' old copy and the current script", () => {
    const starter = readFileSync(resolve(__dirname, "fixtures/install-deps-starters.sh"));
    const guarded = withIgnoreScripts(readFileSync(resolve(templates, "install-deps.sh")));
    expect(guarded.toString("utf-8")).toMatch(/^\s*bun install --ignore-scripts \$args/m);
    expect(isGuardedInstallDeps("install-deps.sh", starter)).toBe(true);
    const hash = createHash("sha256").update(guarded).digest("hex");
    expect(
      GUARDED_INSTALL_DEPS_HASHES,
      `append ${hash} to GUARDED_INSTALL_DEPS_HASHES and keep the older hashes`,
    ).toContain(hash);

    for (const copy of [starter, guarded]) {
      expect(isShippedRuntimeAsset("install-deps.sh", copy)).toBe(false);
      const edited = Buffer.concat([copy, Buffer.from("echo ours\n")]);
      expect(isGuardedInstallDeps("install-deps.sh", edited)).toBe(false);
    }
  });

  it("does not recognise an edited copy, another script's content or an unknown file", () => {
    const edited = Buffer.concat([oldScript, Buffer.from("echo ours\n")]);
    expect(isShippedRuntimeAsset("install-deps.sh", edited)).toBe(false);
    expect(isShippedRuntimeAsset("prisma-normalize-client.sh", oldScript)).toBe(false);
    expect(isShippedRuntimeAsset("constructor", oldScript)).toBe(false);
  });
});
