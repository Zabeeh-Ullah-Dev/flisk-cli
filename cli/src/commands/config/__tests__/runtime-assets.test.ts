// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  planProjectRuntimeAssets,
  syncProjectRuntimeAssets,
} from "../../../generator/template-engine.js";
import { createTempProject } from "../../../test-support/index.js";
import { configProjectJson } from "./helpers.js";

function initGitWithCommittedInstallDeps(root: string, content: string): string {
  const target = path.join(
    root,
    "shared-platform-engineering",
    "docker-templates",
    "install-deps.sh",
  );
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  for (const args of [
    ["init"],
    ["config", "user.email", "test@example.com"],
    ["config", "user.name", "Test User"],
    ["add", "shared-platform-engineering/docker-templates/install-deps.sh"],
    ["commit", "-m", "commit starter install-deps.sh"],
  ]) {
    const res = spawnSync("git", args, { cwd: root, encoding: "utf-8" });
    expect(res.status, `git ${args.join(" ")}: ${res.stderr}`).toBe(0);
  }
  return target;
}

/** The install-deps.sh that Flisk 1.4.74 to 1.4.86 wrote into projects. Bun 1.4 refuses its flags. */
function shippedInstallDeps(): string {
  return fs.readFileSync(
    path.join(import.meta.dirname, "../../../generator/__tests__/fixtures/install-deps-1.4.86.sh"),
    "utf-8",
  );
}

describe("config regenerate runtime asset planning and sync (#354)", () => {
  it("plans a differing tracked install-deps.sh as kept by default and updated with --force", () => {
    const root = createTempProject({ projectJson: configProjectJson("runtime-plan") });
    const olderScript = "#!/bin/sh\necho starter copy\n";
    initGitWithCommittedInstallDeps(root, olderScript);

    const defaultPlan = planProjectRuntimeAssets(root);
    expect(defaultPlan).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "kept",
      }),
    );

    const forcedPlan = planProjectRuntimeAssets(root, { force: true });
    expect(forcedPlan).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "updated",
      }),
    );
  });

  it("preserves a differing tracked script on sync and updates it when force is true", () => {
    const root = createTempProject({ projectJson: configProjectJson("runtime-sync") });
    const olderScript = "#!/bin/sh\necho starter copy\n";
    const target = initGitWithCommittedInstallDeps(root, olderScript);

    const keptResult = syncProjectRuntimeAssets(root);
    expect(keptResult.changes).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "kept",
      }),
    );
    expect(fs.readFileSync(target, "utf-8")).toBe(olderScript);

    const updatedResult = syncProjectRuntimeAssets(root, { force: true });
    expect(updatedResult.changes).toContainEqual(
      expect.objectContaining({
        file: "shared-platform-engineering/docker-templates/install-deps.sh",
        status: "updated",
      }),
    );
    expect(fs.readFileSync(target, "utf-8")).not.toBe(olderScript);
  });

  it("updates a committed script that is an unedited copy from an older release, and says so on stderr", () => {
    const root = createTempProject({ projectJson: configProjectJson("runtime-shipped") });
    const shipped = shippedInstallDeps();
    expect(shipped).toContain("--concurrent-tasks");
    const target = initGitWithCommittedInstallDeps(root, shipped);
    const file = "shared-platform-engineering/docker-templates/install-deps.sh";

    expect(planProjectRuntimeAssets(root)).toContainEqual(
      expect.objectContaining({ file, status: "updated", replacesCommittedCopy: true }),
    );
    expect(fs.readFileSync(target, "utf-8")).toBe(shipped);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      syncProjectRuntimeAssets(root);
      expect(fs.readFileSync(target, "utf-8")).not.toContain("--concurrent-tasks");
      expect(warn.mock.calls.map(String)).toEqual([
        `✓ Updated: ${file} (an unedited copy from another Flisk version). Commit this change.`,
      ]);

      warn.mockClear();
      syncProjectRuntimeAssets(root);
      expect(warn).not.toHaveBeenCalled();

      // One changed line makes it the team's own file again.
      const edited = shipped.replace("bun install ", "bun install --ignore-scripts ");
      expect(edited).not.toBe(shipped);
      fs.writeFileSync(target, edited);
      expect(syncProjectRuntimeAssets(root).changes).toContainEqual(
        expect.objectContaining({ file, status: "kept" }),
      );
      expect(fs.readFileSync(target, "utf-8")).toBe(edited);
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps the team's own files in docker-templates when it updates a script, also without git", () => {
    const root = createTempProject({ projectJson: configProjectJson("runtime-extra") });
    const target = initGitWithCommittedInstallDeps(root, shippedInstallDeps());
    const dir = path.dirname(target);
    fs.writeFileSync(path.join(dir, "team.sh"), "echo team\n");
    fs.mkdirSync(path.join(dir, "ours"));
    fs.writeFileSync(path.join(dir, "ours", "notes.txt"), "notes\n");

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("PATH", "");
    try {
      syncProjectRuntimeAssets(root);
    } finally {
      vi.unstubAllEnvs();
      warn.mockRestore();
    }
    expect(fs.readFileSync(target, "utf-8")).not.toContain("--concurrent-tasks");
    expect(fs.readFileSync(path.join(dir, "team.sh"), "utf-8")).toBe("echo team\n");
    expect(fs.readFileSync(path.join(dir, "ours", "notes.txt"), "utf-8")).toBe("notes\n");
  });

  it("updates the starters' old install-deps.sh but keeps its --ignore-scripts, then stays quiet", () => {
    const root = createTempProject({ projectJson: configProjectJson("runtime-starter") });
    const starter = fs.readFileSync(
      path.join(
        import.meta.dirname,
        "../../../generator/__tests__/fixtures/install-deps-starters.sh",
      ),
      "utf-8",
    );
    const target = initGitWithCommittedInstallDeps(root, starter);
    const file = "shared-platform-engineering/docker-templates/install-deps.sh";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      syncProjectRuntimeAssets(root);
      const updated = fs.readFileSync(target, "utf-8");
      expect(updated).toMatch(/^\s*bun install --ignore-scripts \$args/m);
      expect(updated).not.toContain("--concurrent-tasks");
      expect(updated).toContain("--network-concurrency");
      expect(warn.mock.calls.map(String)).toEqual([
        `✓ Updated: ${file} (a copy from an older Flisk starter; it keeps --ignore-scripts). Commit this change.`,
      ]);

      // Later runs neither warn nor drop the flag, also when they rewrite another script in the folder.
      warn.mockClear();
      fs.rmSync(path.join(path.dirname(target), "prisma-normalize-client.sh"));
      expect(syncProjectRuntimeAssets(root).changes).toContainEqual(
        expect.objectContaining({ file, status: "unchanged" }),
      );
      expect(fs.readFileSync(target, "utf-8")).toBe(updated);
      expect(warn).not.toHaveBeenCalled();

      // --force asks for Flisk's own script.
      syncProjectRuntimeAssets(root, { force: true });
      expect(fs.readFileSync(target, "utf-8")).not.toContain("--ignore-scripts");
    } finally {
      warn.mockRestore();
    }
  });
});
