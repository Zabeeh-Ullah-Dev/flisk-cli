// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import fs from "node:fs";
import path from "node:path";

/** The Compose file from issue #156: three port-range forms plus the two the importer keeps. */
export const RANGED_COMPOSE = [
  "services:",
  "  ranged:",
  "    image: nginx",
  "    ports:",
  '      - "3000-3002:80"',
  "  ranged2:",
  "    image: nginx",
  "    ports:",
  '      - "8000-8002:8000-8002"',
  "  ranged3:",
  "    image: nginx",
  "    ports:",
  '      - "127.0.0.1:3000-3002:80"',
  "  good1:",
  "    image: nginx",
  "    ports:",
  '      - "127.0.0.1:9100:9100"',
  "  good2:",
  "    image: nginx",
  "    ports:",
  '      - "${API_PORT:-9000}:9000"',
  "",
].join("\n");

/** The service.json files the pinned importer writes for RANGED_COMPOSE. */
export const RANGED_SERVICE_MANIFESTS: Record<string, Record<string, unknown>> = {
  ranged: { appType: "bring-your-own", port: 80, extraPorts: [{ port: 80 }] },
  ranged2: { appType: "bring-your-own", port: 8000, extraPorts: [{ port: 8000 }] },
  ranged3: { appType: "bring-your-own", port: 80, extraPorts: [{ port: 80 }] },
  good1: { appType: "bring-your-own", port: 9100, extraPorts: [{ port: 9100 }] },
  good2: {
    appType: "bring-your-own",
    port: 9000,
    extraPorts: [{ port: 9000, publish: "${API_PORT:-9000}" }],
  },
};

/** Writes RANGED_SERVICE_MANIFESTS under `dir/services/probe/<service>/service.json`. */
export function writeRangedServiceManifests(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [service, manifest] of Object.entries(RANGED_SERVICE_MANIFESTS)) {
    const file = path.join(dir, "services", "probe", service, "service.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    files[service] = file;
  }
  return files;
}
