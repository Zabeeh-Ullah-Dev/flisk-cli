// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { agentSkillFiles } from "./agent-skills.js";
import { FliskError } from "./errors.js";
import { suggestClosest } from "./suggestions.js";
import { type TomlStatement, tomlStatements } from "./toml-statements.js";

/**
 * `flisk connect <host>`: give a coding agent the Flisk runtime. It writes the `flisk mcp` server entry where the host
 * reads MCP servers (the formats in docs/agent-tooling/flisk-mcp-setup.md) and the Flisk skills where the host reads
 * skills (the same files `flisk project` writes). Every write is a merge: other servers and other keys stay, and a
 * second run changes nothing.
 */

export const CONNECT_HOSTS = ["claude", "cursor", "codex", "gemini"] as const;
export type ConnectHost = (typeof CONNECT_HOSTS)[number];
export type ConnectScope = "project" | "global";

const HOST_ALIASES: Record<string, ConnectHost> = {
  claude: "claude",
  "claude-code": "claude",
  cursor: "cursor",
  codex: "codex",
  gemini: "gemini",
};

export const MCP_SERVER_NAME = "flisk";

interface HostSpec {
  label: string;
  format: "json" | "toml";
  /** The MCP config file, relative to the project root. */
  projectFile: string;
  /** The MCP config file in the user's home directory, or null when Flisk does not edit the host's user config. */
  globalFile: string | null;
  /** The skill directories the host reads, relative to the project root. */
  skillDirs: readonly string[];
  /** What to do after connecting in a project. */
  next: string[];
  /** User-level instructions for hosts with different global setup steps. */
  globalNext?: string[];
}

export const HOST_SPECS: Record<ConnectHost, HostSpec> = {
  claude: {
    label: "Claude Code",
    format: "json",
    projectFile: ".mcp.json",
    // Claude Code keeps user-scope servers in ~/.claude.json next to its own state; `claude mcp add` owns that file.
    globalFile: null,
    skillDirs: [".claude/skills"],
    next: [
      "Start Claude Code in this folder (`claude`) and approve the project server `flisk` when it asks",
      "Run /mcp inside Claude Code to confirm `flisk` is connected",
    ],
  },
  cursor: {
    label: "Cursor",
    format: "json",
    projectFile: ".cursor/mcp.json",
    globalFile: ".cursor/mcp.json",
    skillDirs: [".agents/skills"],
    next: [
      "Open this folder in Cursor and check that the `flisk` MCP server is listed and enabled in its MCP settings",
    ],
    globalNext: [
      "Open any Flisk project in Cursor and check that the `flisk` MCP server is listed and enabled in its MCP settings",
    ],
  },
  codex: {
    label: "Codex",
    format: "toml",
    projectFile: ".codex/config.toml",
    globalFile: ".codex/config.toml",
    skillDirs: [".agents/skills"],
    next: [
      "Start Codex in this folder (`codex`); it loads a project .codex/config.toml only for trusted projects",
      "Run /mcp inside Codex (or `codex mcp list`) to confirm `flisk` is connected",
    ],
    globalNext: ["Run `codex mcp list` from a Flisk project to confirm `flisk` is listed"],
  },
  gemini: {
    label: "Gemini CLI",
    format: "json",
    projectFile: ".gemini/settings.json",
    // Gemini CLI reads user-scope servers from ~/.gemini/settings.json alongside its other settings.
    globalFile: ".gemini/settings.json",
    // Gemini CLI discovers workspace skills in .agents/skills as well as .gemini/skills.
    skillDirs: [".agents/skills"],
    next: [
      "Start Gemini CLI in this folder (`gemini`) and approve the project server `flisk` when it asks",
      "Run /mcp list inside Gemini CLI to confirm `flisk` is connected",
    ],
  },
};

/** Resolve a host name or alias, or throw a FliskError that lists the hosts and the closest match. */
export function resolveConnectHost(input: string): ConnectHost {
  const host = HOST_ALIASES[input.trim().toLowerCase()];
  if (host) return host;
  const closest = suggestClosest(input, Object.keys(HOST_ALIASES));
  throw new FliskError(
    `Unknown agent host "${input}". Supported hosts: ${CONNECT_HOSTS.join(", ")}`,
    [
      ...(closest ? [`Did you mean "${closest}"? Run \`flisk connect ${closest}\``] : []),
      `Run \`flisk connect <${CONNECT_HOSTS.join("|")}>\` from your project folder`,
      "Any other MCP client: add the stdio server `flisk mcp` by hand (docs/agent-tooling/flisk-mcp-setup.md)",
    ],
    2,
  );
}

/** The MCP server entry for a JSON config (Claude Code, Cursor, Gemini CLI). */
/** Cursor's variable for the folder that holds .cursor/mcp.json, written literally into the config. */
export const CURSOR_WORKSPACE_FOLDER = "$" + "{workspaceFolder}";

export function jsonServerEntry(
  host: ConnectHost,
  platform: NodeJS.Platform = process.platform,
): Record<string, unknown> {
  if (host === "cursor") {
    // Cursor has no cwd key: the `cd` pins the server to the folder that holds .cursor/mcp.json, as the setup guide
    // describes. Windows has no `sh`, so it gets the plain entry and Cursor's own launch directory.
    if (platform === "win32") return { type: "stdio", command: "flisk", args: ["mcp"] };
    return {
      type: "stdio",
      command: "sh",
      args: ["-c", `cd "${CURSOR_WORKSPACE_FOLDER}" && exec flisk mcp`],
    };
  }
  return { command: "flisk", args: ["mcp"] };
}

/**
 * The `[mcp_servers.flisk]` table for Codex. It has no `cwd`: a project `.codex/config.toml` is meant to be committed,
 * and an absolute path would only exist on this machine. Codex loads a project file only when it runs in that trusted
 * project, the server inherits Codex's directory, and the flisk commands find `.flisk/project.json` from there.
 */
export function tomlServerBlock(): string {
  const lines = [`[mcp_servers.${MCP_SERVER_NAME}]`, 'command = "flisk"', 'args = ["mcp"]'];
  return `${lines.join("\n")}\n`;
}

export type ChangeAction = "create" | "update" | "unchanged" | "kept";

export interface ConnectChange {
  /** Absolute path of the file. */
  path: string;
  kind: "mcp" | "skill";
  /**
   * create: the file is new. update: the file exists and gains or replaces the flisk entry (or skill text).
   * unchanged: already up to date. kept: a different flisk entry or an edited skill is already there and is left
   * alone; `--force` replaces it.
   */
  action: ChangeAction;
}

export interface ConnectOptions {
  host: ConnectHost;
  scope: ConnectScope;
  projectRoot: string;
  homeDir: string;
  dryRun?: boolean;
  force?: boolean;
  platform?: NodeJS.Platform;
}

export interface ConnectResult {
  host: ConnectHost;
  label: string;
  scope: ConnectScope;
  projectRoot: string;
  dryRun: boolean;
  /** False when the host keeps a "flisk" entry that starts something else, so it does not run Flisk (#1367). */
  connected: boolean;
  changes: ConnectChange[];
  next: string[];
}

interface PlannedWrite {
  change: ConnectChange;
  contents?: string;
  /** For a kept MCP entry: it starts `flisk mcp` too, only with other options such as `--read-only`. */
  runsFlisk?: boolean;
}

/** Whether a command line starts the Flisk MCP server: `flisk mcp`, a path to flisk, `npx @flisk-sh/flisk mcp`. */
function runsFliskMcp(words: readonly unknown[]): boolean {
  const program = words.findIndex(
    (word) =>
      typeof word === "string" &&
      /(?:^|[\\/])flisk(?:\.(?:cmd|exe|js))?$|^@flisk-sh\/flisk(?:@|$)/i.test(word),
  );
  return program !== -1 && words.indexOf("mcp", program + 1) !== -1;
}

function invalidConfig(file: string, reason: string): FliskError {
  return new FliskError(`Cannot merge into ${file}: ${reason}`, [
    "Fix the file by hand (or move it aside), then run `flisk connect` again",
    "Nothing was written",
  ]);
}

/** A config file without its byte order mark, which some Windows editors write and JSON.parse refuses (#1369). */
function readConfig(file: string): string {
  return readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
}

function planJsonConfig(
  file: string,
  entry: Record<string, unknown>,
  force: boolean,
): PlannedWrite {
  if (!existsSync(file)) {
    const contents = `${JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: entry } }, null, 2)}\n`;
    return { change: { path: file, kind: "mcp", action: "create" }, contents };
  }
  const raw = readConfig(file);
  let config: unknown;
  try {
    config = raw.trim() === "" ? {} : JSON.parse(raw);
  } catch (error) {
    throw invalidConfig(file, `it is not valid JSON (${(error as Error).message})`);
  }
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    throw invalidConfig(file, "the top level is not a JSON object");
  }
  const root = config as Record<string, unknown>;
  const servers = root.mcpServers ?? {};
  if (typeof servers !== "object" || servers === null || Array.isArray(servers)) {
    throw invalidConfig(file, '"mcpServers" is not an object');
  }
  const existing = (servers as Record<string, unknown>)[MCP_SERVER_NAME];
  if (existing !== undefined && isDeepStrictEqual(existing, entry)) {
    return { change: { path: file, kind: "mcp", action: "unchanged" } };
  }
  if (existing !== undefined && !force) {
    const { command, args } = (existing ?? {}) as { command?: unknown; args?: unknown };
    const runsFlisk = runsFliskMcp([command, ...(Array.isArray(args) ? args : [])]);
    return { change: { path: file, kind: "mcp", action: "kept" }, runsFlisk };
  }
  const merged = {
    ...root,
    mcpServers: { ...(servers as Record<string, unknown>), [MCP_SERVER_NAME]: entry },
  };
  return {
    change: { path: file, kind: "mcp", action: "update" },
    contents: `${JSON.stringify(merged, null, 2)}\n`,
  };
}

const TOML_ENTRY = ["mcp_servers", MCP_SERVER_NAME];

function startsWithPath(whole: readonly string[], start: readonly string[]): boolean {
  return start.every((part, index) => whole[index] === part);
}

/**
 * Where a Codex config defines the flisk server: its `[mcp_servers.flisk]` header, if any, and the pairs that belong to the
 * entry itself. TOML has more spellings than the header (`flisk = { ... }` under `[mcp_servers]`, dotted keys), and a
 * second definition makes the whole file invalid (#1366). A sub-table such as `[mcp_servers.flisk.env]` is not counted.
 */
function findTomlEntry(statements: readonly TomlStatement[]): {
  header: TomlStatement | undefined;
  pairs: TomlStatement[];
} {
  return {
    header: statements.find((s) => s.kind === "header" && isDeepStrictEqual(s.path, TOML_ENTRY)),
    pairs: statements.filter(
      (s) =>
        s.kind === "pair" &&
        startsWithPath(s.path, TOML_ENTRY) &&
        s.table.length <= TOML_ENTRY.length,
    ),
  };
}

/** The entry's settings as sorted `key=value` text, so key order, layout and comments make no difference. */
function tomlSettings(pairs: readonly TomlStatement[]): string[] {
  return pairs
    .map((s) => `${s.path.slice(TOML_ENTRY.length).join(".")}=${s.value}`)
    .sort((a, b) => a.localeCompare(b));
}

function sameTomlEntry(pairs: readonly TomlStatement[], block: string): boolean {
  const wanted = tomlSettings(findTomlEntry(tomlStatements(block) ?? []).pairs);
  const inline = pairs.length === 1 && pairs[0].path.length === TOML_ENTRY.length;
  if (!inline) return isDeepStrictEqual(tomlSettings(pairs), wanted);
  const { value } = pairs[0];
  return [wanted, [...wanted].reverse()].some((settings) => value === `{${settings.join(",")}}`);
}

function planTomlConfig(file: string, block: string, force: boolean): PlannedWrite {
  if (!existsSync(file)) {
    return { change: { path: file, kind: "mcp", action: "create" }, contents: block };
  }
  const raw = readConfig(file);
  const statements = tomlStatements(raw);
  if (!statements) throw invalidConfig(file, "it is not valid TOML");
  if (
    statements.some((s) => s.kind === "pair" && s.path.length === 1 && s.path[0] === "mcp_servers")
  ) {
    throw invalidConfig(
      file,
      '"mcp_servers" is written as one inline table; write each server as its own [mcp_servers.<name>] table',
    );
  }
  const { header, pairs } = findTomlEntry(statements);
  const append = (text: string): PlannedWrite => {
    const separator =
      text === "" || text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
    return {
      change: { path: file, kind: "mcp", action: "update" },
      contents: `${text}${separator}${block}`,
    };
  };
  if (!header && pairs.length === 0) return append(raw);
  if (sameTomlEntry(pairs, block)) {
    return { change: { path: file, kind: "mcp", action: "unchanged" } };
  }
  if (!force) {
    const settings = tomlSettings(pairs).join("\n");
    const command = /(?:^|[{,])command=("(?:[^"\\]|\\.)*")/m.exec(settings)?.[1];
    const args = /(?:^|[{,])args=\[(.*?)\](?:$|[,}])/m.exec(settings)?.[1] ?? "";
    const words = [command ?? '""', ...(args.match(/"(?:[^"\\]|\\.)*"/g) ?? [])];
    const runsFlisk = runsFliskMcp(words.map((word) => JSON.parse(word)));
    return { change: { path: file, kind: "mcp", action: "kept" }, runsFlisk };
  }
  // Take the old entry out, last statement first so the offsets before it stay right.
  const old = [...(header ? [header] : []), ...pairs].sort((a, b) => b.start - a.start);
  let rest = raw;
  for (const { start, end } of old) {
    const isHeader = start === header?.start;
    rest = `${rest.slice(0, start)}${isHeader ? block : ""}${rest.slice(end)}`;
  }
  return header
    ? { change: { path: file, kind: "mcp", action: "update" }, contents: rest }
    : append(rest);
}

/** True when `~/.codex/config.toml` already sets a `cwd` on the flisk server; Codex merges it into the project entry. */
function globalCodexSetsCwd(homeDir: string): boolean {
  const file = path.join(homeDir, ".codex/config.toml");
  try {
    if (!existsSync(file)) return false;
    const { pairs } = findTomlEntry(tomlStatements(readConfig(file)) ?? []);
    return pairs.some((s) => s.path[TOML_ENTRY.length] === "cwd" || /[{,]cwd=/.test(s.value));
  } catch {
    return false;
  }
}

function planSkills(projectRoot: string, dirs: readonly string[], force: boolean): PlannedWrite[] {
  return agentSkillFiles(dirs).map(({ rel, contents }) => {
    const file = path.join(projectRoot, rel);
    if (!existsSync(file))
      return { change: { path: file, kind: "skill", action: "create" }, contents };
    // Git can check the file out with Windows line endings; that is not another version (#1368).
    if (readFileSync(file, "utf-8").replaceAll("\r\n", "\n") === contents) {
      return { change: { path: file, kind: "skill", action: "unchanged" } };
    }
    // A skill that differs is either an older Flisk version or the user's own edit; only --force replaces it.
    if (!force) return { change: { path: file, kind: "skill", action: "kept" } };
    return { change: { path: file, kind: "skill", action: "update" }, contents };
  });
}

/**
 * Plan, and unless `dryRun` is set apply, the connection of one host. Writes only to the host's MCP config file
 * (in the project, or with scope `global` in the home directory) and, for scope `project`, to the host's skill
 * directories in the project. Throws before writing anything when a config file cannot be merged.
 */
export function connectAgentHost(options: ConnectOptions): ConnectResult {
  const { host, scope, projectRoot, homeDir } = options;
  const force = options.force === true;
  const spec = HOST_SPECS[host];
  const planned: PlannedWrite[] = [];

  if (scope === "global" && spec.globalFile === null) {
    throw new FliskError(
      `flisk connect ${host} --global is not supported`,
      [
        "Claude Code owns its user config; add the server for every project with: claude mcp add --scope user flisk -- flisk mcp",
        `Or run \`flisk connect ${host}\` (project scope) in each Flisk project`,
      ],
      2,
    );
  }

  const configFile =
    scope === "global"
      ? path.join(homeDir, spec.globalFile as string)
      : path.join(projectRoot, spec.projectFile);
  planned.push(
    spec.format === "json"
      ? planJsonConfig(configFile, jsonServerEntry(host, options.platform), force)
      : planTomlConfig(configFile, tomlServerBlock(), force),
  );
  if (scope === "project") planned.push(...planSkills(projectRoot, spec.skillDirs, force));

  if (!options.dryRun) {
    for (const { change, contents } of planned) {
      if (contents === undefined) continue;
      mkdirSync(path.dirname(change.path), { recursive: true });
      writeFileSync(change.path, contents);
    }
  }

  const next = [...(scope === "global" && spec.globalNext ? spec.globalNext : spec.next)];
  if (host === "codex" && scope === "project" && globalCodexSetsCwd(homeDir)) {
    next.push(
      "Warning: ~/.codex/config.toml sets `cwd` on the flisk server, and Codex applies it to this project entry too, so tools may act on the wrong project. Remove that `cwd` from the global entry",
    );
  }
  if (scope === "global")
    next.push(`Skills are per project: run \`flisk connect ${host}\` in a project to add them`);
  return {
    host,
    label: spec.label,
    scope,
    projectRoot,
    dryRun: options.dryRun === true,
    connected: !planned.some(
      ({ change, runsFlisk }) => change.kind === "mcp" && change.action === "kept" && !runsFlisk,
    ),
    changes: planned.map(({ change }) => change),
    next,
  };
}
