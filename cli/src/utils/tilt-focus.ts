// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { execFile } from "node:child_process";
import type { DiscoveredResource, ServiceRuntimeState } from "../types/index.js";
import { resolveOnlySelection } from "./up-only.js";
import { findOnPath } from "./which.js";

/**
 * What the running stack was asked to start (#982). `flisk up --only web`, `flisk up shop` and a profile that is left out all
 * reach Tilt as `--focus=<services or stacks>`, and Tilt keeps every other service Disabled. Tilt still knows its arguments, so
 * `status`, `wait` and `doctor` read them from there: a file of our own could outlive the run it describes.
 */

/** Raw `tilt get tiltfiles -o json` answer, or null when Tilt cannot be read. */
function tiltGetTiltfiles(port: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      findOnPath("tilt") ?? "tilt",
      ["get", "tiltfiles", "-o", "json", "--port", String(port)],
      { timeout: 15_000, maxBuffer: 1024 * 1024 },
      (error, stdout) => resolve(error ? null : stdout),
    );
  });
}

/** The services and stacks in Tilt's `--focus` argument. Null when the run was not limited, or the answer cannot be read. */
export function parseTiltFocus(tiltfilesJson: string | null): string[] | null {
  if (!tiltfilesJson) return null;
  try {
    const { items } = JSON.parse(tiltfilesJson) as {
      items?: Array<{ metadata?: { name?: string }; spec?: { args?: unknown } }>;
    };
    const args = items?.find((item) => item.metadata?.name === "(Tiltfile)")?.spec?.args;
    if (!Array.isArray(args)) return null;
    const names = args
      .filter((arg): arg is string => typeof arg === "string" && arg.startsWith("--focus="))
      .flatMap((arg) => arg.slice("--focus=".length).split(","))
      .filter(Boolean);
    return names.length > 0 ? names : null;
  } catch {
    return null;
  }
}

/** True when Tilt keeps a resource Disabled. Without one nothing was left out, so nobody has to ask for the focus. */
export function hasDisabledResource(uiResourcesJson: string): boolean {
  return /"state":\s*"Disabled"/.test(uiResourcesJson);
}

/** What the Tilt on `port` was asked to start, given its resources. */
export async function readTiltFocus(
  port: number,
  uiResourcesJson: string,
): Promise<string[] | null> {
  return hasDisabledResource(uiResourcesJson) ? parseTiltFocus(await tiltGetTiltfiles(port)) : null;
}

/** The services a focus covers: the ones it names, by name or by stack, and everything those depend on. */
export function focusedServices(
  focus: readonly string[],
  resources: readonly DiscoveredResource[],
): Set<string> {
  const targets = new Set(focus);
  const named = resources
    .filter((resource) => targets.has(resource.name) || targets.has(resource.stack ?? ""))
    .map((resource) => resource.name);
  return new Set(
    resolveOnlySelection(named, [...resources]).selected.map((resource) => resource.name),
  );
}

/** The services Tilt keeps Disabled because the run was not asked for them. Empty when the run was not limited. */
export function servicesLeftOut(
  uiResourcesJson: string,
  focus: readonly string[] | null,
  resources: readonly DiscoveredResource[],
): Set<string> {
  if (!focus) return new Set();
  const { items } = JSON.parse(uiResourcesJson) as {
    items?: Array<{
      metadata?: { name?: string };
      status?: { disableStatus?: { state?: string } };
    }>;
  };
  const disabled = new Set(
    (items ?? [])
      .filter((item) => item.status?.disableStatus?.state === "Disabled")
      .map((item) => item.metadata?.name),
  );
  const focused = focusedServices(focus, resources);
  return new Set(
    resources
      .map((resource) => resource.name)
      .filter((name) => disabled.has(name) && !focused.has(name)),
  );
}

/** The state `flisk status` shows for a service in {@link servicesLeftOut}. */
export const LEFT_OUT_STATE: ServiceRuntimeState = {
  status: "stopped",
  reason: "not part of this run",
  isLeftOut: true,
};
