// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createTempProject } from "../../test-support/index.js";
import { runCommandInProcess } from "../../test-support/run-in-process.js";
import { projectJsonFixture } from "../../test-support/temp-project.js";
import { clearDiscoveryCache } from "../../utils/discovery-context.js";

async function register(root: string, args: string[]) {
  vi.resetModules();
  const { resourceCommand } = await import("../resource.js");
  clearDiscoveryCache();
  return runCommandInProcess(
    resourceCommand,
    ["legacy", "--path", "legacy/api", "--register-existing", "--yes", "--json", ...args],
    root,
  );
}

const PACKAGE_JSON = JSON.stringify({
  name: "legacy-api",
  dependencies: { "left-pad": "1" },
  scripts: { dev: "node server.js --port 5055", start: "node server.js" },
});
const OWN_FILES: Record<string, string> = {
  "legacy/api/package.json": PACKAGE_JSON,
  "legacy/api/server.js": "// mine",
  "legacy/api/src/index.ts": "// mine",
  "legacy/api/tsconfig.json": "{}",
  "legacy/api/AGENTS.md": "mine",
  "legacy/api/pnpm-lock.yaml": "",
};

function project(files: Record<string, string>, stacks = {}): string {
  return createTempProject({ projectJson: projectJsonFixture("test"), files, stacks });
}

function folder(root: string): Record<string, string> {
  const dir = join(root, "legacy/api");
  return Object.fromEntries(
    readdirSync(dir, { recursive: true })
      .map((entry) => join(dir, String(entry)))
      .filter((path) => statSync(path).isFile())
      .map((path) => [
        `legacy/api/${relative(dir, path).replaceAll("\\", "/")}`,
        readFileSync(path, "utf8"),
      ]),
  );
}

describe("--register-existing on a folder without service.json (#320)", () => {
  it.each(["backend", "frontend", "worker", "mcp", "agent"])(
    "adds only service.json for --type %s and keeps every file",
    async (type) => {
      const root = project(OWN_FILES);
      const result = await register(root, ["--type", type]);
      expect(result.status ?? 0, result.stderr).toBe(0);
      const { "legacy/api/service.json": manifest, ...rest } = folder(root);
      expect(rest).toEqual(OWN_FILES);
      expect(JSON.parse(manifest ?? "")).toMatchObject({
        appName: "legacy",
        appType: type,
        command: "pnpm run dev",
        ...(type === "worker" ? {} : { port: 5055 }),
      });
      expect(JSON.parse(result.stdout).data).toMatchObject({
        action: "registered",
        framework: null,
      });
    },
  );

  it("previews that one file and writes nothing", async () => {
    const root = project(OWN_FILES);
    const result = await register(root, ["--dry-run"]);
    expect(
      JSON.parse(result.stdout).data.files.filter((file: { path: string }) =>
        file.path.startsWith("legacy/"),
      ),
    ).toEqual([{ path: "legacy/api/service.json", action: "create" }]);
    expect(folder(root)).toEqual(OWN_FILES);
  });

  it("uses --port when the script names none, and the start script when there is no dev", async () => {
    const root = project({
      "legacy/api/package.json": JSON.stringify({ scripts: { start: "node server.js" } }),
    });
    expect((await register(root, ["--port", "4066"])).status ?? 0).toBe(0);
    expect(JSON.parse(folder(root)["legacy/api/service.json"] ?? "")).toMatchObject({
      command: "npm run start",
      port: 4066,
    });
  });

  it.each(["node s.js --port=5055", "PORT=5055 node s.js", "next dev -p 5055"])(
    "reads the port from %s, also beside a ready-made image",
    async (dev) => {
      const root = project(
        { "legacy/api/package.json": JSON.stringify({ scripts: { dev } }) },
        { main: { cache: { appName: "cache", appType: "backend", image: "redis:7", port: 6379 } } },
      );
      const result = await register(root, []);
      expect(result.status ?? 0, result.stdout).toBe(0);
      expect(JSON.parse(folder(root)["legacy/api/service.json"] ?? "").port).toBe(5055);
    },
  );

  const docker = { main: { other: { appName: "other", appType: "backend", stack: "main" } } };
  it.each([
    ["no start script", { "legacy/api/package.json": "{}" }, {}, [], "cannot tell how to start"],
    [
      "only a Dockerfile",
      { "legacy/api/Dockerfile": "FROM x" },
      {},
      [],
      "cannot tell how to start",
    ],
    ["a Docker project", OWN_FILES, docker, [], "run in Docker"],
    [
      "a Dockerfile without a script beside a local process",
      { "legacy/api/Dockerfile": "FROM x" },
      { main: { other: { appName: "other", appType: "backend", command: "x", port: 5055 } } },
      [],
      "cannot tell how to start",
    ],
    [
      "a port another service has",
      OWN_FILES,
      { main: { other: { appName: "other", appType: "backend", command: "x", port: 5055 } } },
      [],
      "is already used by",
    ],
    ["a --port the script contradicts", OWN_FILES, {}, ["--port", "4066"], "sets port 5055"],
    ["--feature", OWN_FILES, {}, ["--feature", "drizzle"], "--feature drizzle does not apply"],
    ["--language", OWN_FILES, {}, ["--language", "bun"], "--language does not apply"],
    ["--runtime", OWN_FILES, {}, ["--type", "agent", "--runtime", "custom"], "--runtime does not"],
    [
      "--base-path",
      OWN_FILES,
      {},
      ["--type", "frontend", "--base-path", "/shop"],
      "--base-path does not apply",
    ],
    [
      "--port for a worker",
      OWN_FILES,
      {},
      ["--type", "worker", "--port", "4066"],
      "--port does not apply",
    ],
  ])("refuses %s and writes nothing", async (_name, files, stacks, args, message) => {
    const root = project(files as Record<string, string>, stacks);
    const result = await register(root, args);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toContain(message);
    // `flisk up` refuses a service with a Dockerfile beside a local process, so it is not suggested there.
    if (_name.includes("beside a local process")) {
      expect(result.stdout).not.toContain("bring-your-own");
    }
    expect(folder(root)).toEqual(files);
  });
});
