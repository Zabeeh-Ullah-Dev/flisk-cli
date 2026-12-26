// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTempDir, runCommandInProcess } from "../../test-support/index.js";
import { type ConnectHost, connectAgentHost, tomlServerBlock } from "../../utils/agent-connect.js";
import { connectCommand } from "../connect.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Connects `host` in a new folder whose config file holds `config`; returns the result and the file afterwards. */
function connectOver(host: ConnectHost, file: string, config: string, force = false) {
  const project = createTempDir("flisk-connect-existing-");
  dirs.push(project);
  const target = path.join(project, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, config);
  const run = () =>
    connectAgentHost({ host, scope: "project", projectRoot: project, homeDir: project, force });
  const result = run();
  return {
    project,
    result,
    action: result.changes[0].action,
    run,
    text: () => fs.readFileSync(target, "utf-8"),
  };
}
const codex = (config: string, force = false) =>
  connectOver("codex", ".codex/config.toml", config, force);
const claude = (config: string, force = false) => connectOver("claude", ".mcp.json", config, force);

describe("flisk connect codex over other spellings of the entry (#1366)", () => {
  it.each([
    ["an inline table", '[mcp_servers]\nflisk = { command = "flisk", args = ["mcp"] }\n'],
    [
      "an inline table in another order",
      "mcp_servers.flisk = { args = ['mcp'], command = 'flisk' }\n",
    ],
    ["a single-quoted header", '[mcp_servers.\'flisk\']\ncommand = "flisk"\nargs = ["mcp"]\n'],
    ["dotted keys", '[mcp_servers]\nflisk.command = "flisk"\nflisk.args = ["mcp"]\n'],
    ["Windows line endings", tomlServerBlock().replaceAll("\n", "\r\n")],
    [
      "comments and a multi-line array",
      '[mcp_servers.flisk]\nargs = [\n  "mcp", # x\n]\ncommand = "flisk"\n',
    ],
    ["a byte order mark", `\uFEFF${tomlServerBlock()}`],
  ])("leaves the same entry in %s unchanged", (_name, config) => {
    const { action, result, text } = codex(config);
    expect(action).toBe("unchanged");
    expect(result.connected).toBe(true);
    expect(text()).toBe(config);
  });

  it.each([
    ["an inline table", '[mcp_servers]\nflisk = { command = "old" }\n\n[tui]\ntheme = "x"\n'],
    [
      "dotted keys",
      'mcp_servers.flisk.command = "old"\nmcp_servers.flisk.args = []\n\n[tui]\ntheme = "x"\n',
    ],
  ])("keeps a different entry in %s, and --force replaces it once", (_name, config) => {
    const kept = codex(config);
    expect(kept.action).toBe("kept");
    expect(kept.text()).toBe(config);

    const forced = codex(config, true);
    expect(forced.action).toBe("update");
    expect(forced.text()).not.toContain("old");
    expect(forced.text()).toContain('[tui]\ntheme = "x"\n');
    expect(forced.text().match(/flisk\]/g)).toHaveLength(1);
    expect(forced.run().changes[0].action).toBe("unchanged");
  });

  it("--force keeps the next server when an array line of the entry starts with a bracket", () => {
    const next = '[mcp_servers.other]\ncommand = "x"\n';
    const forced = codex(
      `[mcp_servers.flisk]\nargs = [\n["a"],\n]\ncommand = "old"\n\n${next}`,
      true,
    );
    expect(forced.text()).toBe(`${tomlServerBlock()}\n${next}`);
  });

  it("refuses one inline mcp_servers table and broken TOML, and writes nothing", () => {
    expect(() => codex('mcp_servers = { other = { command = "x" } }\n')).toThrow(
      "one inline table",
    );
    expect(() => codex("[mcp_servers\n")).toThrow("not valid TOML");
  });
});

describe("flisk connect over the same JSON entry or skills (#1368, #1369)", () => {
  it("ignores key order", () => {
    const { action } = claude('{"mcpServers":{"flisk":{"args":["mcp"],"command":"flisk"}}}');
    expect(action).toBe("unchanged");
  });

  it("ignores Windows line endings in a skill, but not an edit", () => {
    const { run } = claude("{}");
    const [first, second] = run()
      .changes.filter((change) => change.kind === "skill")
      .map((change) => change.path);
    fs.writeFileSync(first, fs.readFileSync(first, "utf-8").replaceAll("\n", "\r\n"));
    fs.appendFileSync(second, "my edit\n");
    const kept = run().changes.filter((change) => change.action === "kept");
    expect(kept.map((change) => change.path)).toEqual([second]);
  });

  it.each([
    ["claude", ".mcp.json"],
    ["cursor", ".cursor/mcp.json"],
    ["gemini", ".gemini/settings.json"],
  ] as const)("merges into a %s config that starts with a byte order mark", (host, file) => {
    const { action, text } = connectOver(host, file, '\uFEFF{"mcpServers":{"other":{}}}');
    expect(action).toBe("update");
    expect(Object.keys(JSON.parse(text()).mcpServers)).toEqual(["other", "flisk"]);
  });
});

describe("flisk connect when it keeps another entry (#1367)", () => {
  const other = '{"mcpServers":{"flisk":{"command":"/old/flisk"}}}';

  it("says that Flisk is not connected and how to replace the entry", async () => {
    const { project, result } = claude(other);
    expect(result.connected).toBe(false);
    const run = await runCommandInProcess(connectCommand, ["claude"], project);
    const output = run.stdout;
    expect(output).toContain("Flisk is not connected");
    expect(output).toContain("--force");
    expect(output).not.toContain("Connected Flisk");
    expect(output).not.toContain("Next:");
  });

  it.each([
    [
      "claude",
      ".mcp.json",
      '{"mcpServers":{"flisk":{"command":"flisk","args":["mcp","--read-only"]}}}',
    ],
    [
      "claude",
      ".mcp.json",
      '{"mcpServers":{"flisk":{"command":"cmd","args":["/c","C:\\\\n\\\\flisk.cmd","mcp"]}}}',
    ],
    [
      "claude",
      ".mcp.json",
      '{"mcpServers":{"flisk":{"command":"npx","args":["-y","@flisk-sh/flisk@1","mcp"]}}}',
    ],
    [
      "codex",
      ".codex/config.toml",
      '[mcp_servers.flisk]\ncommand = "flisk"\nargs = ["mcp", "--read-only"]\n',
    ],
    [
      "codex",
      ".codex/config.toml",
      "mcp_servers.flisk = { args = ['mcp', '--read-only'], command = '/opt/flisk' }\n",
    ],
  ] as const)(
    "counts Flisk with other options as connected: %s %s %s",
    async (host, file, config) => {
      const { project, result, action } = connectOver(host, file, config);
      expect(action).toBe("kept");
      expect(result.connected).toBe(true);
      const { stdout } = await runCommandInProcess(connectCommand, [host], project);
      expect(stdout).toContain("already connected");
      expect(stdout).toContain("with other options");
      expect(stdout).toContain("Next:");
    },
  );

  it.each([
    '{"mcpServers":{"flisk":{"command":"flisk","args":["up"]}}}',
    '{"mcpServers":{"flisk":{"url":"https://example.com/mcp"}}}',
    '{"mcpServers":{"flisk":null}}',
  ])("is not connected when the entry starts something else: %s", (config) => {
    expect(claude(config).result.connected).toBe(false);
  });

  it("is connected after --force", () => {
    expect(claude(other, true).result.connected).toBe(true);
  });
});
