// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DiscoveredResource } from "../types/index.js";
import { isWindows } from "./platform.js";

/**
 * The command that writes package-lock.json without installing anything. `--workspaces=false`: a Flisk project root can declare
 * `workspaces`, and npm then writes the lockfile at that root instead of next to the resource. Shown to the user when it cannot be run for them. */
export const LOCKFILE_COMMAND =
  "npm install --package-lock-only --ignore-scripts --no-audit --no-fund --legacy-peer-deps --workspaces=false";

/** The reason when there is no npm to run. */
export const NPM_NOT_INSTALLED = "npm is not installed";

export interface LockfileResult {
  ok: boolean;
  /** Why it failed, one line; empty when ok. */
  reason: string;
}

export interface LockfileOptions {
  /** Called before each new attempt, so the user knows why the command is still busy. */
  onRetry?: (reason: string) => void;
}

/** Waits before the second and third attempt. */
const RETRY_DELAYS_MS = [2_000, 5_000];
/**
 * npm itself retries a refused or reset connection for about 70 s, but gives up at once on others, such as a failed name lookup or
 * a download cut off halfway. Only a quick failure is worth another attempt; after a slow one the network has been down for a while.
 */
const RETRY_WINDOW_MS = 20_000;
const NPM_TIMEOUT_MS = 120_000;

const NETWORK_CODE =
  /\b(ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|ERR_SOCKET_TIMEOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE|E50[0234])\b/;
const NETWORK_TEXT = /npm (?:error|ERR!) network\b|socket hang up/;

interface Attempt extends LockfileResult {
  isNetworkFailure: boolean;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function runNpm(dir: string): Attempt {
  const failed = (reason: string, isNetworkFailure = false): Attempt => ({
    ok: false,
    reason,
    isNetworkFailure,
  });
  const [command, ...args] = LOCKFILE_COMMAND.split(" ");
  const result = spawnSync(command, args, {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: NPM_TIMEOUT_MS,
    // On Windows npm is npm.cmd, which only a shell can start. The command is a constant, so nothing needs quoting.
    shell: isWindows(),
  });
  if (result.error) {
    const { code, message } = result.error as NodeJS.ErrnoException;
    if (code === "ENOENT") return failed(NPM_NOT_INSTALLED);
    if (code === "ETIMEDOUT") {
      return failed(`npm did not finish in ${NPM_TIMEOUT_MS / 1000} s`, true);
    }
    return failed(message);
  }
  if (result.status !== 0) {
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    const code = NETWORK_CODE.exec(output)?.[1];
    if (code || NETWORK_TEXT.test(output)) {
      return failed(`npm could not reach its registry${code ? `: ${code}` : ""}`, true);
    }
    const tail = output
      .trim()
      .split("\n")
      .filter((line) => !line.includes("A complete log of this run"))
      .slice(-2)
      .join(" ");
    return failed(tail || `npm exited with ${result.status}`);
  }
  return existsSync(join(dir, "package-lock.json"))
    ? { ok: true, reason: "", isNetworkFailure: false }
    : failed("npm wrote no package-lock.json");
}

/**
 * Writes package-lock.json for the package in `dir`. The generated Next.js image runs `npm ci`, which needs a lockfile, so a new
 * Next.js resource gets one here, and `flisk up` writes one that is still missing. Nothing is installed (`--package-lock-only`)
 * and no scripts run. A short network drop is retried. A missing npm or no network is reported, not thrown: the resource is still
 * created and the user is told the command to run.
 */
export function generateNpmLockfile(dir: string, options: LockfileOptions = {}): LockfileResult {
  if (existsSync(join(dir, "package-lock.json"))) return { ok: true, reason: "" };
  const startedAt = Date.now();
  let attempt = runNpm(dir);
  for (const delay of RETRY_DELAYS_MS) {
    if (!attempt.isNetworkFailure || Date.now() - startedAt > RETRY_WINDOW_MS) break;
    options.onRetry?.(attempt.reason);
    sleepSync(delay);
    attempt = runNpm(dir);
  }
  return { ok: attempt.ok, reason: attempt.reason };
}

/** The services among `resources` whose generated Next.js image cannot build, because their package-lock.json is missing. */
export function servicesMissingNpmLockfile(
  resources: readonly DiscoveredResource[],
): { name: string; dir: string }[] {
  return resources.flatMap(({ name, config, configPath }) => {
    const dir = dirname(configPath);
    const usesGeneratedImage =
      config?.appType === "frontend" && config.framework === "next" && !config.dockerfile;
    return usesGeneratedImage &&
      existsSync(join(dir, "package.json")) &&
      !existsSync(join(dir, "package-lock.json"))
      ? [{ name, dir }]
      : [];
  });
}
