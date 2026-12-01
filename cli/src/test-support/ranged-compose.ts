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

/** One service's lines in the importer's printed plan for RANGED_COMPOSE. */
export interface RangedPlanService {
  name: string;
  port: number;
  publishNote: string;
}

/** The five services of RANGED_COMPOSE, in the order the importer prints them. */
export const RANGED_PLAN_SERVICES: RangedPlanService[] = [
  { name: "ranged", port: 80, publishNote: "published on 127.0.0.1 only: 80->80/tcp" },
  { name: "ranged2", port: 8000, publishNote: "published on 127.0.0.1 only: 8000->8000/tcp" },
  { name: "ranged3", port: 80, publishNote: "published on 127.0.0.1 only: 80->80/tcp" },
  { name: "good1", port: 9100, publishNote: "published on 127.0.0.1 only: 9100->9100/tcp" },
  {
    name: "good2",
    port: 9000,
    publishNote: "published as Compose wrote the host side: ${API_PORT:-9000}->9000/tcp",
  },
];

/**
 * What the pinned importer prints for RANGED_COMPOSE, built from the service
 * table so the five near-identical service blocks are spelled out once.
 * "full" keeps the from:/health: lines the coverage summary reads; "trimmed"
 * drops them (the --json tests only need the plan and wrote lines).
 */
export function rangedPlan(detail: "trimmed" | "full"): string {
  const lines: string[] = [
    "Found 5 service(s) and 0 job(s) in /tmp/probe",
    "Read only: docker-compose.yml. Lines below name what was not translated.",
    "",
  ];
  if (detail === "full") {
    lines.push("  .flisk/project.json  [create Flisk project]", "");
  }
  for (const service of RANGED_PLAN_SERVICES) {
    lines.push(`  ${service.name}  (service)`);
    if (detail === "full") {
      lines.push("    from:      docker-compose.yml [compose]");
    }
    lines.push(
      "    image:     nginx",
      `    port:      ${service.port} (from Compose)`,
      "    proxy:     routed through Traefik",
    );
    if (detail === "full") {
      lines.push("    health:    / (assumed)");
    }
    lines.push(`    write:     services/probe/${service.name}/service.json  [create]`);
    if (detail === "full") {
      lines.push(
        "    note:      health path / is assumed: no HTTP health path could be read from Compose. Traefik routes only while it answers 2xx or 3xx",
      );
    }
    lines.push(`    note:      ${service.publishNote}`, "");
  }
  lines.push(
    "Skipped / not fully imported:",
    "  docker-compose.yml [compose]: restart not set for ranged, ranged2, ranged3, good1, good2: Flisk restarts them (unless-stopped), where Compose would not restart them after a crash or a reboot",
    "",
  );
  for (const service of RANGED_PLAN_SERVICES) {
    lines.push(`  wrote services/probe/${service.name}/service.json`);
  }
  lines.push("", "Wrote 5 service.json file(s).", "");
  return lines.join("\n");
}
