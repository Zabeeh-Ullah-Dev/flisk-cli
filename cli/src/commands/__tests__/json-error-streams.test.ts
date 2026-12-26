// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTempProject, runFlisk } from "../../test-support/index.js";

/** A failed `--json` command: one envelope with `data: null` on stdout, one plain line on stderr (#177, #541). */
describe("--json failures", () => {
  let project: string;
  let empty: string;

  beforeEach(() => {
    project = createTempProject({
      projectJson: {
        version: "1.0.0",
        project: { name: "json-errors", version: "1.0.0" },
        phases: Object.fromEntries(
          ["pre_alpha", "alpha", "beta", "out_of_scope"].map((name) => [
            name,
            { name, description: "", enabledStacks: name === "alpha" ? ["main"] : [] },
          ]),
        ),
      },
      stacks: { main: { api: { appType: "backend", schemaVersion: 1, port: 4000 } } },
    });
    writeFileSync(join(project, "distribution.json"), "{}");
    empty = mkdtempSync(join(tmpdir(), "flisk-json-errors-"));
  });

  afterEach(() => {
    rmSync(empty, { recursive: true, force: true });
  });

  function expectOneLine(args: string[], cwd: string): number | null {
    const result = runFlisk(args, { cwd });
    const envelope = JSON.parse(result.stdout);
    expect(envelope.data).toBeNull();
    expect(envelope.errors).toHaveLength(1);
    expect(result.stderr).toBe(`${envelope.errors[0].message}\n`);
    return result.status;
  }

  it.each([
    { args: ["up", "nope", "--dry-run", "--json"], status: 2 },
    { args: ["up", "--only", "nope", "--dry-run", "--json"], status: 2 },
    { args: ["up", "--profile", "nope", "--dry-run", "--json"], status: 2 },
    { args: ["status", "--stack", "nope", "--json"], status: 1 },
    { args: ["open", "--print", "--json"], status: 1 },
    { args: ["run", "--json", "nope", "--", "echo", "hi"], status: 1 },
    { args: ["mcp", "check", "nope", "--json"], status: 1 },
    { args: ["stack", "main", "--json"], status: 2 },
    { args: ["stack", "main", "--resources", "nope", "--json"], status: 1 },
    { args: ["distribute", "status", "--init", "--json"], status: 1 },
    { args: ["distribute", "kit", "nope", "--json"], status: 1 },
  ])("$args", ({ args, status }) => {
    expect(expectOneLine(args, project)).toBe(status);
  });

  it.each([
    { args: ["up", "--dry-run", "--json"] },
    { args: ["status", "--json"] },
    { args: ["stack", "--list", "--json"] },
  ])("$args outside a project", ({ args }) => {
    expect(expectOneLine(args, empty)).toBe(1);
  });

  it("draws no screen for flisk stack --list", () => {
    const result = runFlisk(["stack", "--list", "--json"], { cwd: project });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).data.stacks).toHaveLength(1);
    expect(result.stderr).toBe("");
  });
});
