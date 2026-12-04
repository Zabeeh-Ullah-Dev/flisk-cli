// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runCommandInProcess } from "../../test-support/run-in-process.js";
import { createTempProject, projectJsonFixture } from "../../test-support/temp-project.js";
import { clearDiscoveryCache } from "../../utils/discovery-context.js";

/**
 * Runs `flisk resource` in process against a fresh temp project. The command is imported per
 * run, because Commander keeps option values between parses of the same command instance.
 */
async function runResource(args: string[], projectRoot: string) {
  vi.resetModules();
  const { resourceCommand } = await import("../resource.js");
  clearDiscoveryCache();
  return runCommandInProcess(resourceCommand, args, projectRoot);
}

/** A temp project with one seeded service, so no scaffold runs before the re-registration. */
function projectWithService(
  stack: string,
  name: string,
  manifest: Record<string, unknown>,
): string {
  return createTempProject({
    projectJson: projectJsonFixture("test"),
    stacks: { [stack]: { [name]: manifest } },
  });
}

function readManifest(projectRoot: string, stack: string, name: string) {
  return readFileSync(join(projectRoot, "services", stack, name, "service.json"));
}

describe("re-running resource on an existing resource (#178)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("refuses a --framework that disagrees with the existing backend and writes nothing", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });
    const before = readManifest(projectRoot, "main", "api1");

    const result = await runResource(
      ["api1", "--type", "backend", "--framework", "express", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("api1 already exists with framework hono");
    expect(readManifest(projectRoot, "main", "api1").equals(before)).toBe(true);
  });

  it("accepts a --framework that matches the existing backend", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--framework", "hono", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
  });

  it("refuses a --language that disagrees with the existing backend and writes nothing", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });
    const before = readManifest(projectRoot, "main", "api1");

    const result = await runResource(
      ["api1", "--type", "backend", "--language", "python", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("api1 already exists with language bun");
    expect(readManifest(projectRoot, "main", "api1").equals(before)).toBe(true);
  });

  it("accepts a --language that matches the existing backend", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--language", "bun", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
  });

  it("refuses a --framework that disagrees with the existing frontend", async () => {
    const projectRoot = projectWithService("main", "web", {
      appType: "frontend",
      type: "frontend",
      stack: "main",
      port: 3000,
      framework: "react",
    });
    const before = readManifest(projectRoot, "main", "web");

    const result = await runResource(
      ["web", "--type", "frontend", "--framework", "next", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("web already exists with framework react");
    expect(readManifest(projectRoot, "main", "web").equals(before)).toBe(true);
  });

  it("still re-registers an existing resource unchanged with no flags", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
  });

  // The CLI regression this suite guards: a Python backend records no framework, so the
  // command's inferred default (Hono) must not be judged as a conflicting user choice.
  it("still re-registers an existing Python backend unchanged with no flags", async () => {
    const projectRoot = projectWithService("main", "api1", {
      appType: "backend",
      type: "backend",
      stack: "main",
      port: 4000,
      language: "python",
    });

    const result = await runResource(
      ["api1", "--type", "backend", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
    const manifest = JSON.parse(readManifest(projectRoot, "main", "api1").toString("utf8"));
    expect(manifest).toMatchObject({ appType: "backend", language: "python" });
    expect(manifest.framework).toBeUndefined();
  });

  it("does not treat the resolved default framework as a conflict on an existing frontend", async () => {
    const projectRoot = projectWithService("main", "web", {
      appType: "frontend",
      type: "frontend",
      stack: "main",
      port: 3000,
      framework: "vue",
    });

    const result = await runResource(
      ["web", "--type", "frontend", "--stack", "main", "--yes", "--json"],
      projectRoot,
    );

    expect(result.status, result.stdout).toBeUndefined();
    expect(JSON.parse(result.stdout).data.action).toBe("registered");
    const manifest = JSON.parse(readManifest(projectRoot, "main", "web").toString("utf8"));
    expect(manifest).toMatchObject({ appType: "frontend", framework: "vue" });
  });
});
