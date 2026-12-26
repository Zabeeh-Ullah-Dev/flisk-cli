// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { execFileSync } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";
import type { DiscoveredResource } from "../types/index.js";
import { expandEnvValue } from "./env-expand.js";
import { INFRA_PRESETS, type InfraPreset, isInfraFramework } from "./infra-presets.js";
import {
  healthCheckPathOf,
  isHealthCheckDisabled,
  type ReadinessProbe,
  readinessProbeOf,
} from "./service-manifest-health.js";

/**
 * Containers in a local-process run (mixed runtime). A project whose app runs as local processes often keeps its database and
 * cache in Docker: Postgres and Redis from a Compose file, the API and the website with `npm run dev`. A service with an `image`
 * and no `command` joins such a run: `flisk up` starts it with `docker run` next to the local processes, in `dependsOn` order,
 * with no Tilt, no Traefik and no generated files. The supervisor treats the `docker run` line like any other command, so logs,
 * readiness, restarts and `flisk down` work the same way.
 *
 * The container is published on 127.0.0.1 at `port`, plus each `extraPorts` entry, so the local processes reach it at
 * localhost. `port` is also the port the container listens on, except for a tool from the catalog: its image always listens on
 * the catalog's port, so two MySQL servers run side by side with a different `port` each (#526, #527). A dependent never reaches it by service name: there is no shared Docker network.
 */

/**
 * Label on every container a mixed run starts, so `flisk down` finds them even when the supervisor was killed. The same
 * label is put on named volumes Docker creates for those containers; Docker does not relabel a volume that already
 * exists, so a shared or pre-existing volume never becomes one Flisk may claim.
 */
export const NATIVE_CONTAINER_LABEL = "sh.flisk.native-root";

/** True for a service a mixed run starts as a container: a ready-made `image`, no `command`, nothing to build. */
export function isNativeContainerService(resource: DiscoveredResource): boolean {
  const config = (resource.config ?? {}) as Record<string, unknown>;
  if (typeof config.command === "string" && config.command.trim() !== "") return false;
  if (typeof config.image !== "string" || config.image.trim() === "") return false;
  return config.dockerfile === undefined && config.buildContext === undefined;
}

/**
 * A container in a local-process run that answers no HTTP: no HTTP health path (none declared, or the health check is disabled
 * or a command or port probe). Its address is `localhost:<port>`, not a web link. A `webUi: true` container is always HTTP.
 * Shared by the run plan (`url`) and `flisk status` / `flisk networks`, so every surface prints the same address.
 */
export function isNonHttpNativeContainer(resource: DiscoveredResource): boolean {
  if (!isNativeContainerService(resource)) return false;
  const config = (resource.config ?? {}) as Record<string, unknown>;
  if (config.webUi === true) return false;
  return isHealthCheckDisabled(config) || !healthCheckPathOf(config);
}

/**
 * The port the service listens on inside its container. A catalog tool listens on the catalog's port whatever `port` says
 * (#527), unless its own command, entrypoint or settings name the changed port (`redis-server --port 6380`).
 */
export function nativeContainerPort(config: Record<string, unknown>): number | undefined {
  const port = typeof config.port === "number" ? config.port : undefined;
  if (port === undefined || !isInfraFramework(config.framework)) return port;
  const preset: InfraPreset = INFRA_PRESETS[config.framework];
  // MinIO's own command names its console port (9001), which is never the port its API moved to.
  if (preset.uiPorts?.includes(port)) return preset.port;
  const container = (config.container ?? {}) as Record<string, unknown>;
  const settings = JSON.stringify([
    container.command,
    container.entrypoint,
    config.params,
    config.envVars,
    config.env,
  ]);
  return new RegExp(`(?<!\\d)${port}(?!\\d)`).test(settings) ? port : preset.port;
}

/** Where each published TCP port of a container is on this computer: container port to host port. */
export function publishedHostPorts(config: Record<string, unknown>): Map<number, number> {
  const published = new Map<number, number>();
  for (const entry of Array.isArray(config.extraPorts)
    ? (config.extraPorts as ExtraPortEntry[])
    : []) {
    if (typeof entry?.port !== "number" || entry.protocol === "udp") continue;
    published.set(entry.port, typeof entry.hostPort === "number" ? entry.hostPort : entry.port);
  }
  const containerPort = nativeContainerPort(config);
  if (containerPort !== undefined) published.set(containerPort, config.port as number);
  return published;
}

/** The readiness probe seen from this computer: a container's port probe is opened on the published port. */
export function nativeReadinessProbe(
  config: Record<string, unknown>,
  isContainer: boolean,
): ReadinessProbe | undefined {
  const probe = readinessProbeOf(config);
  if (!isContainer || probe?.kind !== "port") return probe;
  return { ...probe, port: publishedHostPorts(config).get(probe.port) ?? probe.port };
}

/**
 * A catalog tool's `provides` as a local process needs it. The manifest names the tool by its name on the Docker network
 * (`mysql://root:flisk@mysql:3306/app`), which a process on this computer cannot look up, so the name becomes 127.0.0.1 and the
 * port becomes the published one. Anything else in the value stays as written.
 */
export function localProvides(resource: DiscoveredResource): Record<string, string> {
  const config = (resource.config ?? {}) as Record<string, unknown>;
  const provides = Object.fromEntries(
    Object.entries((config.provides ?? {}) as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  if (!isInfraFramework(config.framework) || !isNativeContainerService(resource)) return provides;
  const published = publishedHostPorts(config);
  return Object.fromEntries(
    Object.entries(provides).map(([key, value]) => {
      if (value === resource.name && key.endsWith("_HOST")) return [key, "127.0.0.1"];
      if (key.endsWith("_PORT") && published.has(Number(value)))
        return [key, String(published.get(Number(value)))];
      return [
        key,
        value.replace(/([A-Za-z0-9_.-]+):(\d+)/g, (address, host: string, port: string) => {
          const hostPort = host === resource.name ? published.get(Number(port)) : undefined;
          return hostPort === undefined ? address : `127.0.0.1:${hostPort}`;
        }),
      ];
    }),
  );
}

/** The container name for a service: one per project and service, so a second `flisk up` replaces the first. */
export function nativeContainerName(projectName: string, service: string): string {
  return `flisk-${projectName}-${service}`.toLowerCase().replace(/[^a-z0-9_.-]/g, "-");
}

/** Quotes one word for /bin/sh. */
export function shellQuote(word: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
}

/** Quotes a label value inside a comma-separated `--mount` option when Docker's CSV parser needs it. */
function mountLabelValue(value: string): string {
  return /[^A-Za-z0-9_@%+=:./\\-]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

interface VolumeEntry {
  source?: unknown;
  target?: unknown;
  readOnly?: unknown;
  name?: unknown;
}

interface ExtraPortEntry {
  port?: unknown;
  hostPort?: unknown;
  protocol?: unknown;
  bind?: unknown;
}

const STRING_LIST_OPTIONS: Record<string, string> = {
  capAdd: "--cap-add",
  capDrop: "--cap-drop",
  securityOpt: "--security-opt",
};

/**
 * The `docker run` arguments for one container service, without the program name. `env` keys are passed by name only
 * (`-e KEY`), so their values reach the container from the environment of the `docker` process and never show in `ps`.
 * Returns the errors that stop the run instead of guessing (a bind mount that leaves the project).
 */
/** Expands `${VAR}` / `${VAR:-default}` while keeping Compose `$$` as a literal `$`. Unresolved names without a default are reported through `onMissing`, like every other native-run expansion. */
function expandContainerWord(
  word: string,
  envVars: Readonly<Record<string, string | undefined>> | undefined,
  onMissing: (name: string) => void = () => {},
): string {
  if (!envVars) return word.replace(/\$\$/g, "$");
  return word
    .split("$$")
    .map((part) => expandEnvValue(part, envVars, onMissing))
    .join("$");
}

export function dockerRunArgs(
  resource: DiscoveredResource,
  options: {
    projectName: string;
    projectRoot: string;
    envKeys: readonly string[];
    envVars?: Readonly<Record<string, string | undefined>>;
    /** Receives each `${VAR}` that resolved to nothing and had no default, so `flisk up` can warn about it. */
    onMissing?: (name: string) => void;
  },
): { args: string[]; errors: string[] } {
  const config = (resource.config ?? {}) as Record<string, unknown>;
  const name = nativeContainerName(options.projectName, resource.name);
  const errors: string[] = [];
  const args = [
    "run",
    "--rm",
    "--name",
    name,
    "--label",
    `${NATIVE_CONTAINER_LABEL}=${options.projectRoot}`,
  ];

  const port = typeof config.port === "number" ? config.port : undefined;
  const containerPort = nativeContainerPort(config);
  if (port !== undefined) args.push("-p", `127.0.0.1:${port}:${containerPort}`);
  for (const entry of Array.isArray(config.extraPorts)
    ? (config.extraPorts as ExtraPortEntry[])
    : []) {
    if (typeof entry?.port !== "number") continue;
    // Qdrant's API and dashboard share one port, which `port` publishes already; a second mapping is only for another address.
    if (
      isInfraFramework(config.framework) &&
      entry.port === containerPort &&
      entry.protocol !== "udp" &&
      (entry.hostPort === undefined || entry.hostPort === port) &&
      (entry.bind === undefined || entry.bind === "127.0.0.1")
    )
      continue;
    const hostPort = typeof entry.hostPort === "number" ? entry.hostPort : entry.port;
    const bind = typeof entry.bind === "string" ? entry.bind : "127.0.0.1";
    const protocol = entry.protocol === "udp" ? "/udp" : "";
    args.push("-p", `${bind}:${hostPort}:${entry.port}${protocol}`);
  }

  for (const key of options.envKeys) args.push("-e", key);

  for (const volume of Array.isArray(config.volumes) ? (config.volumes as VolumeEntry[]) : []) {
    if (typeof volume?.source !== "string" || typeof volume.target !== "string") continue;
    const isReadOnly = volume.readOnly === true;
    if (volume.source.startsWith("./") || volume.source.startsWith("../")) {
      const path = resolve(resource.path, volume.source);
      const inside = relative(options.projectRoot, path);
      if (inside.startsWith("..") || isAbsolute(inside)) {
        errors.push(
          `service "${resource.name}": volume ${volume.source} is outside the project; bind mounts must stay inside it`,
        );
        continue;
      }
      args.push("-v", `${path}:${volume.target}${isReadOnly ? ":ro" : ""}`);
    } else {
      // The same name a Compose install uses when `name` is set, so `docker compose up` and `flisk up` share the data.
      const volumeName =
        typeof volume.name === "string" && volume.name
          ? volume.name
          : `${options.projectName}_${volume.source}`;
      // `--mount` labels a volume only when Docker creates it. An existing shared volume is mounted unchanged and
      // stays unlabelled, so purge/prune never claims a volume Flisk did not create.
      args.push(
        "--mount",
        [
          "type=volume",
          `source=${volumeName}`,
          `target=${volume.target}`,
          ...(isReadOnly ? ["ro"] : []),
          `volume-label=${NATIVE_CONTAINER_LABEL}=${mountLabelValue(options.projectRoot)}`,
        ].join(","),
      );
    }
  }

  const container = (
    config.container && typeof config.container === "object" ? config.container : {}
  ) as Record<string, unknown>;
  if (container.init !== false) args.push("--init");
  for (const [key, flag] of Object.entries(STRING_LIST_OPTIONS)) {
    const values = container[key];
    if (Array.isArray(values))
      for (const value of values) if (typeof value === "string") args.push(flag, value);
  }
  if (container.readOnly === true) args.push("--read-only");
  if (typeof container.user === "string") args.push("--user", container.user);
  if (typeof container.shmSize === "string") args.push("--shm-size", container.shmSize);
  const rawEntrypoint = stringList(container.entrypoint);
  const entrypoint = rawEntrypoint?.map((word) =>
    expandContainerWord(word, options.envVars, options.onMissing),
  );
  // `docker run --entrypoint` takes one program; the rest of an entrypoint list goes in front of the command.
  if (entrypoint) args.push("--entrypoint", entrypoint[0] ?? "");

  args.push(String(config.image));
  if (entrypoint) args.push(...entrypoint.slice(1));
  // Compose reads `$$VAR` as a literal `$VAR` and expands `${VAR}`; docker run does neither, so mirror Compose here.
  const command = stringList(container.command);
  if (command)
    args.push(
      ...command.map((word) => expandContainerWord(word, options.envVars, options.onMissing)),
    );
  return { args, errors };
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((part) => typeof part === "string")
    ? (value as string[])
    : undefined;
}

/**
 * The shell line the supervisor runs for a container service. A container left by a run that was killed is removed first, and
 * `exec` makes `docker run` the process the supervisor signals: it passes SIGTERM to the container and `--rm` removes it.
 */
export function dockerRunLine(
  args: readonly string[],
  containerName: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const run = ["docker", ...args].map(shellQuote).join(" ");
  if (platform === "win32") return run;
  return `docker rm -f ${shellQuote(containerName)} >/dev/null 2>&1; exec ${run}`;
}

/** True when the Docker daemon answers. */
export function isDockerRunning(): boolean {
  try {
    execFileSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
      stdio: "ignore",
      timeout: 15_000,
    });
    return true;
  } catch {
    return false;
  }
}

/** Removes every container a mixed run of this project started. Used by `flisk down` after the supervisor is gone. */
export function removeNativeContainers(projectRoot: string): string[] {
  try {
    const ids = execFileSync(
      "docker",
      ["ps", "-aq", "--filter", `label=${NATIVE_CONTAINER_LABEL}=${projectRoot}`],
      { encoding: "utf-8", timeout: 15_000, stdio: ["ignore", "pipe", "ignore"] },
    )
      .split("\n")
      .map((id) => id.trim())
      .filter(Boolean);
    if (ids.length > 0) {
      execFileSync("docker", ["rm", "-f", ...ids], { stdio: "ignore", timeout: 60_000 });
    }
    return ids;
  } catch {
    return [];
  }
}
