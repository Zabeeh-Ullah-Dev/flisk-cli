// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTempProject, runFlisk } from "../../test-support/index.js";
import type { DiscoveredResource } from "../../types/index.js";
import { FliskError } from "../../utils/errors.js";
import { createInfraServiceJson, INFRA_PRESETS } from "../../utils/infra-presets.js";
import { isNativeContainerService } from "../../utils/native-container.js";
import { findTool } from "../../utils/tool-catalog.js";
import { addTool, needsDockerForLocalProject, type ProjectView } from "../tool.js";
import { selectNativeRun } from "../up.js";

type Run = (args: string[], json: boolean) => unknown;

const localProject = (): ProjectView => ({
  native: true,
  name: "shop",
  resources: [
    { name: "shop-api", stack: "app", type: "backend" },
    { name: "shop-web", stack: "app", type: "frontend" },
  ],
});

function refuse(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}

function resourceTool(id: string) {
  const tool = findTool(id);
  if (tool?.status !== "resource") throw new Error(`${id} should be a resource tool`);
  return tool;
}

function resourceOf(name: string, config: Record<string, unknown>): DiscoveredResource {
  return {
    name,
    path: join("services", "app", name),
    configPath: join("services", "app", name, "service.json"),
    config: config as DiscoveredResource["config"],
  };
}

const nativeServices = {
  api: { appName: "api", appType: "backend", command: "node server.js", port: 4000 },
  web: { appName: "web", appType: "frontend", command: "node server.js", port: 3000 },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("flisk tool add: databases in a local-process project", () => {
  it("names the shared Postgres as the one database that needs a Docker project", () => {
    expect(needsDockerForLocalProject(resourceTool("postgresql"))).toBe(true);
    expect(needsDockerForLocalProject(resourceTool("mysql"))).toBe(false);
    expect(needsDockerForLocalProject(resourceTool("mongodb"))).toBe(false);
  });

  it("refuses postgresql before calling flisk resource or writing anything", () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args) => {
      lines.push(args.map(String).join(" "));
    });
    const run = vi.fn<Run>();
    let error: unknown;
    try {
      addTool(["postgresql"], { yes: true }, run, localProject);
    } catch (caught) {
      error = caught;
    }
    expect(run).not.toHaveBeenCalled();
    expect(error).toBeInstanceOf(FliskError);
    const fliskError = error as FliskError;
    expect(fliskError.message).toContain(
      "PostgreSQL cannot be added to this local-process project",
    );
    expect(fliskError.message).toContain("Nothing was written");
    expect(fliskError.suggestions.join("\n")).toContain(
      "flisk tool add mysql --yes (or flisk tool add mongodb --yes)",
    );
    expect(fliskError.suggestions).toContain(
      'To switch project "shop" to Docker, remove `command` from each service.json, or create it again with: flisk create shop --runtime docker --yes',
    );
    expect(fliskError.suggestions).toContain("Then run: flisk tool add postgresql db");
    expect(lines.join("\n")).not.toContain("flisk up app");
  });

  it("leaves the image-backed databases alone in a local-process project", () => {
    for (const [id, framework] of [
      ["mysql", "mysql"],
      ["mongodb", "mongodb"],
    ] as const) {
      const run = vi.fn<Run>();
      vi.spyOn(console, "log").mockImplementation(() => undefined);
      addTool([id], { yes: true }, run, localProject);
      expect(run).toHaveBeenCalledWith(
        [
          "resource",
          resourceTool(id).defaultName,
          "--type",
          "database",
          "--framework",
          framework,
          "--yes",
        ],
        false,
      );
      // The resource command writes a pinned image and no command, which is the mixed-run contract.
      const config = createInfraServiceJson(id, "app", id);
      expect(config.image).toBe(INFRA_PRESETS[id].image);
      expect(isNativeContainerService(resourceOf(id, config))).toBe(true);
    }
  });

  it("keeps the Docker-runtime commands unchanged for all three databases", () => {
    for (const [id, framework] of [
      ["postgresql", "postgres"],
      ["mysql", "mysql"],
      ["mongodb", "mongodb"],
    ] as const) {
      const run = vi.fn<Run>();
      vi.spyOn(console, "log").mockImplementation(() => undefined);
      addTool([id], { yes: true }, run, () => ({
        native: false,
        name: "shop",
        resources: [],
      }));
      expect(run).toHaveBeenCalledWith(
        [
          "resource",
          resourceTool(id).defaultName,
          "--type",
          "database",
          "--framework",
          framework,
          "--yes",
        ],
        false,
      );
    }
  });
});

describe("flisk tool add: the project still runs after the database step", () => {
  it("leaves no database behind on refusal, so up has nothing to mix", () => {
    const root = createTempProject({
      projectJson: { project: { name: "shop", version: "1.0.0" } },
      stacks: { app: nativeServices },
    });
    const result = runFlisk(["tool", "add", "postgresql", "--yes"], { cwd: root });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain(
      "cannot be added to this local-process project",
    );
    expect(result.stdout + result.stderr).toContain("flisk create shop --runtime docker --yes");
    expect(result.stdout + result.stderr).not.toContain("flisk up app");
    expect(existsSync(join(root, "services", "app", "db", "service.json"))).toBe(false);
    expect(() => selectNativeRun(undefined, undefined, refuse, root)).not.toThrow();
    const up = runFlisk(["up", "--dry-run"], { cwd: root });
    expect(up.stdout + up.stderr).not.toContain("mixes services that run as local processes");
  });

  it("adds mysql and mongodb as images that the local run accepts", () => {
    const root = createTempProject({
      projectJson: { project: { name: "shop", version: "1.0.0" } },
      stacks: { app: nativeServices },
    });
    for (const id of ["mysql", "mongodb"] as const) {
      const result = runFlisk(["tool", "add", id, "--yes"], { cwd: root });
      expect(result.status, result.stdout + result.stderr).toBe(0);
      const folder = resourceTool(id).defaultName;
      const config = JSON.parse(
        readFileSync(join(root, "services", "app", folder, "service.json"), "utf-8"),
      ) as Record<string, unknown>;
      expect(config.image).toBe(INFRA_PRESETS[id].image);
      expect(config.command).toBeUndefined();
      expect(isNativeContainerService(resourceOf(folder, config))).toBe(true);
      // The printed next step is the one the native run accepts, not a Docker-only stack command.
      expect(result.stdout + result.stderr).toContain("flisk up app");
    }
    const selection = selectNativeRun(undefined, undefined, refuse, root);
    expect(selection?.selected.map((resource) => resource.name).sort()).toEqual([
      "api",
      "mongo",
      "mysql",
      "web",
    ]);
    const up = runFlisk(["up", "--dry-run"], { cwd: root });
    expect(up.stdout + up.stderr).not.toContain("mixes services that run as local processes");
  });
});

describe("flisk resource: the shared Postgres in a local-process project (#549)", () => {
  const databaseArgs = (extra: string[] = []) => [
    "resource",
    "db",
    "--type",
    "database",
    "--framework",
    "postgres",
    "--yes",
    ...extra,
  ];

  it("refuses what flisk tool add refuses, and writes nothing", () => {
    const root = createTempProject({
      projectJson: { project: { name: "shop", version: "1.0.0" } },
      stacks: { app: nativeServices },
    });
    const result = runFlisk(databaseArgs(), { cwd: root });
    const output = result.stdout + result.stderr;
    expect(result.status, output).toBe(1);
    expect(output).toContain("cannot be added to this local-process project");
    expect(output).toContain("flisk create shop --runtime docker --yes");
    expect(existsSync(join(root, "services", "app", "db", "service.json"))).toBe(false);
    const up = runFlisk(["up", "--dry-run"], { cwd: root });
    expect(up.stdout + up.stderr).not.toContain("mixes services that run as local processes");
  });

  it("refuses a dry run too, so the preview never promises a resource that would be refused", () => {
    const root = createTempProject({
      projectJson: { project: { name: "shop", version: "1.0.0" } },
      stacks: { app: nativeServices },
    });
    const result = runFlisk(databaseArgs(["--dry-run"]), { cwd: root });
    expect(result.status, result.stdout + result.stderr).toBe(1);
    expect(result.stdout + result.stderr).toContain(
      "cannot be added to this local-process project",
    );
  });

  it("still creates the database in a project that runs in Docker", () => {
    const root = createTempProject({
      projectJson: { project: { name: "shop", version: "1.0.0" } },
      stacks: {
        app: { api: { appName: "api", appType: "backend", port: 4000 } },
      },
    });
    const result = runFlisk(databaseArgs(), { cwd: root });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(existsSync(join(root, "services", "app", "db", "service.json"))).toBe(true);
  });
});

describe("flisk tool add: the same tool twice in a local-process project (#526)", () => {
  const add = (root: string, ...args: string[]) => {
    const result = runFlisk(["resource", ...args, "--yes"], { cwd: root });
    const output = result.stdout + result.stderr;
    expect(result.status, output).toBe(0);
    return output;
  };
  const manifest = (root: string, name: string) =>
    JSON.parse(readFileSync(join(root, "services", "app", name, "service.json"), "utf-8"));

  it("gives the second MySQL and the second Mailpit inbox free ports, and flisk up accepts them", () => {
    const root = createTempProject({
      projectJson: { project: { name: "shop", version: "1.0.0" } },
      stacks: { app: nativeServices },
    });
    const mysql = ["--type", "database", "--framework", "mysql"];
    const mailpit = ["--type", "mail", "--framework", "mailpit"];
    add(root, "db", ...mysql);
    const output = add(root, "db2", ...mysql);
    expect(output).toContain("Port 3306 is taken, so db2 gets port 3307");
    expect(output).toContain("MYSQL_URL=mysql://root:flisk@127.0.0.1:3307/app");
    add(root, "mail", ...mailpit);
    expect(add(root, "mail2", ...mailpit)).toContain("UI: http://127.0.0.1:8026");

    expect(manifest(root, "db").port).toBe(3306);
    expect(manifest(root, "db2").port).toBe(3307);
    expect(manifest(root, "mail").extraPorts).toEqual([{ port: 8025 }]);
    expect(manifest(root, "mail2")).toMatchObject({
      port: 1026,
      extraPorts: [{ port: 8025, hostPort: 8026 }],
    });
    const up = runFlisk(["up", "--dry-run"], { cwd: root });
    expect(up.stdout + up.stderr).not.toContain("both use port");
  });

  it("keeps the usual port in a Docker project, where nothing publishes it", () => {
    const root = createTempProject({
      projectJson: { project: { name: "shop", version: "1.0.0" } },
      stacks: { app: { api: { appName: "api", appType: "backend", port: 4000 } } },
    });
    add(root, "db", "--type", "database", "--framework", "mysql");
    add(root, "db2", "--type", "database", "--framework", "mysql");
    expect(manifest(root, "db2").port).toBe(3306);
  });
});
