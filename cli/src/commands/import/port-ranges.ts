// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isPlainObject } from "../../utils/is-plain-object.js";
import type { ImportPlannedWrite } from "./plan.js";

/**
 * A Compose `ports:` entry whose host side or container side is a range (#156): the importer
 * drops the range and writes a bare `extraPorts` entry for the first port instead, so
 * `"3000-3002:80"` becomes `127.0.0.1:80:80` with no skip line. The importer lives in its own
 * repo (flisk-import), so this module finds the ranges in the Compose file itself and lets
 * `flisk import` name them (summary.ts) and remove the rewritten mapping (run.ts).
 */
export interface ComposePortRange {
  service: string;
  /** The entry as written, protocol suffix included when present. */
  raw: string;
  /** The host address, or null when the entry names no host IP. */
  hostIp: string | null;
  /** The first host port of the range. */
  hostFirst: number;
  /** The first container port of the range, or of the single container port. */
  containerFirst: number;
  protocol: string;
}

/** One short-syntax `ports:` entry, range or not, as the Compose file wrote it. */
interface ComposePortEntry {
  raw: string;
  hostIp: string | null;
  /** The host side as written (a port, a range, or a `${...}` template); null for a bare container port. */
  hostText: string | null;
  /** A single literal host port; null for a range, a variable, or a bare container port. */
  hostPort: number | null;
  hostRangeFirst: number | null;
  /** The first container port; null when the container side is a variable. */
  containerFirst: number | null;
  protocol: string;
  isRange: boolean;
}

/** The `ports:` entries of one Compose service. */
interface ComposeServicePorts {
  service: string;
  entries: ComposePortEntry[];
}

const SERVICE_NAME = /^[A-Za-z0-9_.-]+$/;
const TOP_SERVICES = /^services\s*:\s*(.*)$/;
// A service key may be quoted (`"web":` / `'web':`); the name is group 2, 3 or 4.
const KEY_LINE = /^(\s*)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:\s*(.*)$/;
const PORTS_LINE = /^(\s*)(?:"ports"|'ports'|ports)\s*:\s*(.*)$/;

/** The value of a quoted YAML scalar, or the raw text up to a comment when unquoted. */
function scalarValue(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    const quote = trimmed[0];
    const close = trimmed.indexOf(quote, 1);
    return close < 0 ? trimmed.slice(1) : trimmed.slice(1, close);
  }
  const comment = trimmed.search(/\s#/);
  return (comment < 0 ? trimmed : trimmed.slice(0, comment)).trim();
}

/** Splits `text` on `separator` outside `${...}` templates, which may hold the separator. */
function splitOutsideVars(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "$" && text[i + 1] === "{") depth++;
    else if (char === "}" && depth > 0) depth--;
    if (char === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

/** `text` with `${...}` templates removed, so a `-` inside one is never read as a range. */
function stripVars(text: string): string {
  return text.replace(/\$\{[^}]*\}/g, "");
}

function singlePort(text: string): number | null {
  const match = /^(\d+)$/.exec(text.trim());
  if (!match) return null;
  const port = Number(match[1]);
  return port >= 1 && port <= 65535 ? port : null;
}

function rangeFirst(text: string): number | null {
  const match = /^(\d+)-(\d+)$/.exec(stripVars(text).trim());
  if (!match) return null;
  const first = Number(match[1]);
  const last = Number(match[2]);
  return first >= 1 && first <= 65535 && last >= first && last <= 65535 ? first : null;
}

/**
 * Parses one short-syntax `ports:` entry. Long-syntax entries (`- target: 80`) and entries the
 * importer keeps as written (a `${...}` host side, a variable container port) parse to a
 * non-range entry with no usable ports, so they never produce a finding.
 */
function parsePortEntry(raw: string): ComposePortEntry | null {
  const slash = raw.indexOf("/");
  const mapping = slash < 0 ? raw : raw.slice(0, slash);
  const protocol =
    slash < 0
      ? "tcp"
      : raw
          .slice(slash + 1)
          .trim()
          .toLowerCase() || "tcp";
  const parts = splitOutsideVars(mapping, ":").map((part) => part.trim());
  if (parts.length < 1 || parts.length > 3) return null;
  const containerText = parts[parts.length - 1] ?? "";
  const containerFirst = singlePort(stripVars(containerText)) ?? rangeFirst(containerText);
  if (containerFirst === null) return null;
  if (parts.length === 1) {
    // A bare container port (or range): exposed, not published, so no host range to lose.
    return {
      raw,
      hostIp: null,
      hostText: null,
      hostPort: null,
      hostRangeFirst: null,
      containerFirst,
      protocol,
      isRange: false,
    };
  }
  const hostText = parts[parts.length - 2] ?? "";
  const hostIp = parts.length === 3 ? (parts[0] ?? null) : null;
  const hostRangeFirst = rangeFirst(hostText);
  const hostPort = hostRangeFirst === null ? singlePort(stripVars(hostText)) : null;
  const isRange = hostRangeFirst !== null || rangeFirst(containerText) !== null;
  return {
    raw,
    hostIp: hostIp && !hostIp.includes("${") ? hostIp : null,
    hostText,
    hostPort,
    hostRangeFirst,
    containerFirst,
    protocol,
    isRange,
  };
}

/** A YAML anchor definition (`&name value`) or alias (`*name`) on a `ports:` item. */
const ANCHOR_DEF = /^&([A-Za-z0-9_.-]+)\s+(.*)$/;
const ALIAS_REF = /^\*([A-Za-z0-9_.-]+)$/;

/**
 * Resolves an anchor definition or alias on one `ports:` item: `&http "8080:80"` defines the
 * anchor and reads as its value, `*http` reads as the anchored value. An alias with no anchor
 * in this file is left as written, so an unresolvable entry never explains (or hides) a mapping.
 */
function resolveAnchor(item: string, anchors: Map<string, string>): string {
  const definition = ANCHOR_DEF.exec(item);
  if (definition) {
    const value = scalarValue(definition[2]);
    anchors.set(definition[1], value);
    return value;
  }
  const alias = ALIAS_REF.exec(item.trim());
  if (alias) return anchors.get(alias[1]) ?? item;
  return item;
}

/** The items of an inline flow list (`ports: ["a", "b"]`), split outside quotes. */
function flowListItems(text: string): string[] {
  const items: string[] = [];
  let current = "";
  let quote = "";
  for (const char of text) {
    if (quote) {
      current += char;
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === ",") {
      items.push(current);
      current = "";
    } else if (char !== "[" && char !== "]") {
      current += char;
    }
  }
  if (current.trim()) items.push(current);
  return items.map((item) => scalarValue(item)).filter(Boolean);
}

/**
 * Reads the short-syntax `ports:` entries of every service in a Compose file, line by line like
 * `customNetworkNames` in summary.ts: a service ends at the next key at its indent or above, and
 * a `ports:` list ends at the next key above its items. YAML anchors are resolved (an alias reads
 * as the anchored value); long-syntax entries and `ports:` outside a service block are ignored.
 */
export function parseComposeServicePorts(composeText: string): ComposeServicePorts[] {
  const services: ComposeServicePorts[] = [];
  const anchors = new Map<string, string>();
  let inServices = false;
  let service: ComposeServicePorts | undefined;
  let serviceIndent = -1;
  let portsIndent = -1;
  let itemIndent = -1;
  const endPorts = (): void => {
    portsIndent = -1;
    itemIndent = -1;
  };
  const endService = (): void => {
    service = undefined;
    serviceIndent = -1;
    endPorts();
  };
  for (const rawLine of composeText.split("\n")) {
    const line = rawLine.trimEnd();
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      endService();
      inServices = TOP_SERVICES.test(line);
      continue;
    }
    if (!inServices) continue;
    if (service && indent <= serviceIndent) endService();
    if (!service) {
      // The first key under `services:` sets the service indent; later services share it.
      const key = KEY_LINE.exec(line);
      const name = key?.[2] ?? key?.[3] ?? key?.[4];
      if (!key || !name || !SERVICE_NAME.test(name)) continue;
      service = { service: name, entries: [] };
      serviceIndent = indent;
      services.push(service);
      continue;
    }
    if (portsIndent >= 0 && indent < itemIndent) endPorts();
    if (portsIndent < 0) {
      const ports = PORTS_LINE.exec(line);
      if (!ports || indent <= serviceIndent) continue;
      portsIndent = indent;
      const inline = ports[2].trim();
      if (inline.startsWith("[")) {
        for (const rawItem of flowListItems(inline)) {
          const entry = parsePortEntry(resolveAnchor(rawItem, anchors));
          if (entry) service.entries.push(entry);
        }
        endPorts();
      }
      continue;
    }
    if (itemIndent === -1) {
      // A YAML sequence may sit at the same indent as its key (`ports:` then `- ...` on the
      // same column), so a list item at or below the key sets the item indent instead of
      // ending the list; anything else ends it.
      if (line.trimStart().startsWith("-") && indent >= portsIndent) {
        itemIndent = indent;
      } else {
        endPorts();
        continue;
      }
    }
    if (indent !== itemIndent || !line.trimStart().startsWith("-")) continue;
    const item = scalarValue(line.trimStart().slice(1));
    if (!item) continue;
    const entry = parsePortEntry(resolveAnchor(item, anchors));
    if (entry) service.entries.push(entry);
  }
  return services;
}

/** The port-range entries of a Compose file, in file order. */
export function parseComposePortRanges(composeText: string): ComposePortRange[] {
  const ranges: ComposePortRange[] = [];
  for (const { service, entries } of parseComposeServicePorts(composeText)) {
    for (const entry of entries) {
      if (!entry.isRange || entry.hostRangeFirst === null) continue;
      ranges.push({
        service,
        raw: entry.raw,
        hostIp: entry.hostIp,
        hostFirst: entry.hostRangeFirst,
        containerFirst: entry.containerFirst ?? entry.hostRangeFirst,
        protocol: entry.protocol,
      });
    }
  }
  return ranges;
}

/** The importer's Flisk name for a Compose service: lowercase, underscores become hyphens. */
function normalizeServiceName(name: string): string {
  return name.toLowerCase().replace(/_/g, "-");
}

const isPortNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535;

/**
 * Whether a non-range mapping explains an `extraPorts` entry for the same container port, so the
 * entry stays. A bare entry comes only from an `IP:C:C` mapping (the golden fixtures: a bare
 * `"80:80"` becomes `publish: "80"`, while `"127.0.0.1:5432:5432"` stays bare); a `publish`
 * entry keeps the host side as written, and a `hostPort` entry keeps its host port.
 */
function isExplainedBy(
  entry: Record<string, unknown>,
  containerPort: number,
  protocol: string,
  mappings: ComposePortEntry[],
): boolean {
  const publish = entry.publish;
  const hostPort = entry.hostPort;
  const bind = entry.bind;
  for (const mapping of mappings) {
    if (mapping.isRange || mapping.containerFirst !== containerPort) continue;
    if (mapping.protocol !== protocol) continue;
    if (publish !== undefined) {
      if (typeof publish !== "string") continue;
      const hostSides = [mapping.hostText];
      if (mapping.hostIp && mapping.hostText !== null) {
        hostSides.push(`${mapping.hostIp}:${mapping.hostText}`);
      }
      if (hostSides.includes(publish)) return true;
    } else if (hostPort !== undefined) {
      if (mapping.hostPort === hostPort && (bind === undefined || mapping.hostIp === bind)) {
        return true;
      }
    } else if (bind !== undefined) {
      if (mapping.hostIp === bind && mapping.hostPort === containerPort) return true;
    } else {
      // Bare `{ port }`: only an `IP:C:C` mapping writes one.
      if (mapping.hostIp !== null && mapping.hostPort === containerPort) return true;
    }
  }
  return false;
}

export type ReadComposeFile = (path: string) => string | null;

const defaultReadFile: ReadComposeFile = (path) =>
  existsSync(path) ? readFileSync(path, "utf-8") : null;

/** One service the importer planned, with the service.json it wrote or keeps. */
export interface PlannedServiceWrite {
  name: string;
  /** The write path, plus the plan's action when known (`exists-kept` is never repaired). */
  write?: { path: string; action?: ImportPlannedWrite["action"] };
}

/**
 * Removes the `extraPorts` entries the importer synthesized from a Compose port range: for each
 * range mapping, an entry for its container port that no non-range mapping to that port explains
 * is the rewritten mapping, so it goes (and the key goes when the list empties). The service's
 * `port` stays: it is the container port, routed, not published on 127.0.0.1. A service the plan
 * renamed is matched by its normalized name; one that cannot be matched, whose file the importer
 * kept (`exists-kept`), or whose manifest cannot be read, is left alone. Best effort throughout: a failure leaves the file as the importer
 * wrote it. Returns the paths that changed.
 */
export function syncImportedPortRanges(
  services: PlannedServiceWrite[],
  dir: string,
  files: string[],
  options: {
    readFile?: ReadComposeFile;
    writeFile?: (path: string, content: string) => void;
  } = {},
): string[] {
  const readFile = options.readFile ?? defaultReadFile;
  const writeFile = options.writeFile ?? ((path, content) => writeFileSync(path, content, "utf-8"));
  const byService = new Map<string, ComposeServicePorts>();
  for (const file of files) {
    const text = readFile(join(dir, file));
    if (!text) continue;
    for (const parsed of parseComposeServicePorts(text)) {
      const existing = byService.get(normalizeServiceName(parsed.service));
      if (existing) existing.entries.push(...parsed.entries);
      else byService.set(normalizeServiceName(parsed.service), parsed);
    }
  }
  const repaired: string[] = [];
  for (const planned of services) {
    const writePath = planned.write?.path;
    if (!writePath) continue;
    // The importer kept this file as-is (`exists-kept`): it was not written by this run, so an
    // extraPorts entry in it is the user's own mapping, not the importer's rewrite.
    if (planned.write?.action === "exists-kept") continue;
    const parsed = byService.get(normalizeServiceName(planned.name));
    if (!parsed) continue;
    const ranges = parsed.entries.filter((entry) => entry.isRange);
    if (ranges.length === 0) continue;
    try {
      const content = readFile(writePath);
      if (!content) continue;
      const manifest: unknown = JSON.parse(content);
      if (!isPlainObject(manifest) || !Array.isArray(manifest.extraPorts)) continue;
      const extraPorts = manifest.extraPorts as unknown[];
      const kept = extraPorts.filter((candidate) => {
        if (!isPlainObject(candidate) || !isPortNumber(candidate.port)) return true;
        for (const range of ranges) {
          if (range.containerFirst === null || candidate.port !== range.containerFirst) continue;
          const protocol = typeof candidate.protocol === "string" ? candidate.protocol : "tcp";
          if (protocol !== range.protocol) continue;
          if (
            !isExplainedBy(
              candidate as Record<string, unknown>,
              range.containerFirst,
              range.protocol,
              parsed.entries,
            )
          ) {
            return false;
          }
        }
        return true;
      });
      if (kept.length === extraPorts.length) continue;
      const updated: Record<string, unknown> = { ...manifest };
      if (kept.length === 0) delete updated.extraPorts;
      else updated.extraPorts = kept;
      writeFile(writePath, `${JSON.stringify(updated, null, 2)}\n`);
      repaired.push(writePath);
    } catch {
      // Best-effort post-processing; ignore unreadable files.
    }
  }
  return repaired;
}
