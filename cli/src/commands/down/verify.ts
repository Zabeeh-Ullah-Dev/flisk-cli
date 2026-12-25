// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import chalk from "chalk";
import {
  type CheckoutDatabaseDrop,
  isSharedPostgresVolume,
} from "../../utils/checkout-database-purge.js";
import { checkoutDatabaseSuffix } from "../../utils/database-name.js";
import {
  type ContainerRuntimeStatus,
  dockerProbeFailedWithAccessError,
  getContainerRuntimeStatus,
} from "../../utils/docker.js";
import { dockerProjectName } from "../../utils/docker-project-name.js";
import {
  lookupProjectTiltUpPids,
  probeProjectIdle,
  projectComposeProjects,
} from "../../utils/down-cleanup.js";
import { collectLeftovers, formatLeftovers, type Leftovers } from "../../utils/down-leftovers.js";
import {
  listProjectArtifacts,
  type ProjectArtifacts,
  type PurgeResult,
} from "../../utils/project-purge.js";
import { folderHoldsProject, readProjectRecords } from "../../utils/project-registry.js";
import { getTiltfilePath } from "../../utils/tilt.js";
import { allStackNames } from "./find.js";

/**
 * True only when it is certain nothing of this project runs: no `tilt up` for its Tiltfile and no container of its
 * generated Compose projects (`docker ps -a`). Any doubt (`ps` or Docker cannot be asked) is "not idle", so `tilt down`
 * still runs. Loading the whole Tiltfile just to find nothing took 1.5 s (#3768).
 */
export function isProjectIdle(projectRoot: string): boolean {
  try {
    const tiltUp = lookupProjectTiltUpPids(getTiltfilePath());
    if (tiltUp === null || tiltUp.length > 0) return false;
    return projectComposeProjects(projectRoot).length === 0;
  } catch {
    return false;
  }
}

/** The concurrent form of {@link isProjectIdle}, used before the prerequisite checks on the plain `down` path (#4173). */
export async function probeIdleBeforePrerequisites(
  projectRoot: string,
  listNetworks: boolean,
): Promise<Awaited<ReturnType<typeof probeProjectIdle>>> {
  try {
    return await probeProjectIdle(projectRoot, getTiltfilePath(), { listNetworks });
  } catch {
    return { idle: false };
  }
}

/**
 * Docker is not running, and nothing of this project can be: no `tilt up`, and containers need a daemon.
 * `down` is cleanup, so this is success, not "Flisk can't start" (#5029). A purge, cache prune, or an
 * explicit network prune still needs Docker, and an unreadable process list is not treated as idle. A probe that
 * failed on permissions, authentication or the Docker context says nothing about the containers, so it is no shortcut.
 */
export function nothingToStopWithoutDocker(options: {
  purge?: boolean;
  pruneCache?: boolean | string;
  pruneNetworks?: boolean;
  containerRuntimeStatus?: ContainerRuntimeStatus;
}): boolean {
  if ((options.containerRuntimeStatus ?? getContainerRuntimeStatus()) !== "missing") return false;
  if (options.purge || options.pruneCache || options.pruneNetworks === true) return false;
  if (dockerProbeFailedWithAccessError()) return false;
  try {
    const tiltUp = lookupProjectTiltUpPids(getTiltfilePath());
    return tiltUp !== null && tiltUp.length === 0;
  } catch {
    return false;
  }
}

function canonicalCheckoutPath(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return resolve(dir);
  }
}

function hasOtherCheckout(
  projectRoot: string,
  name: string,
  recordRoots: readonly string[] | undefined,
): boolean {
  if (checkoutDatabaseSuffix(projectRoot, { persist: false })) return true;
  const here = canonicalCheckoutPath(projectRoot);
  // A recorded folder that is gone, or holds another project now, is no reason to keep the volume. If its databases are still there, Postgres says so.
  return (recordRoots ?? []).some(
    (root) => canonicalCheckoutPath(root) !== here && folderHoldsProject(root, name),
  );
}

/** The Docker objects a purge of this checkout would remove. */
export interface PurgeTargets {
  name: string;
  artifacts: ProjectArtifacts;
  /** The Postgres volume exists, and is left out of `artifacts` because another checkout is on record. */
  sharedVolumeProtected: boolean;
  /** That volume, named so the purge can say it was kept. */
  protectedVolumes?: string[];
}

/** This project's Docker objects for `--purge`; undefined when the project name cannot be read. */
export function projectArtifacts(projectRoot: string): PurgeTargets | undefined {
  let name: string;
  try {
    name = dockerProjectName(projectRoot);
  } catch {
    return undefined;
  }
  const records = readProjectRecords();
  // Stacks a project once had are on record; the ones it has now come from its folder.
  const record = records.find((record) => record.name === name);
  const stacks = [...new Set([...(record?.stacks ?? []), ...(allStackNames() ?? [])])];
  const knownNames = records.map((record) => record.name);
  const artifacts = listProjectArtifacts(name, {
    stacks,
    knownNames,
    roots: [...new Set([...(record?.roots ?? []), projectRoot])],
  });
  // Only protect the shared Postgres volume when another checkout or linked worktree shares it (#4698).
  // A sole checkout's `flisk down --purge` must remove the Postgres data volume too (#984).
  const sharedVolumeProtected =
    artifacts.volumes.some((volume) => isSharedPostgresVolume(volume, name)) &&
    hasOtherCheckout(projectRoot, name, record?.roots);
  return {
    name,
    sharedVolumeProtected,
    protectedVolumes: sharedVolumeProtected
      ? artifacts.volumes.filter((volume) => isSharedPostgresVolume(volume, name))
      : [],
    artifacts: sharedVolumeProtected
      ? {
          ...artifacts,
          volumes: artifacts.volumes.filter((volume) => !isSharedPostgresVolume(volume, name)),
        }
      : artifacts,
  };
}

/**
 * The record of checkouts keeps a limited number of folders and only `flisk up` writes it, so Postgres has the last word
 * (#984): its volume goes only when Postgres answered and holds nothing but this checkout's databases.
 */
export function withholdSharedVolume(
  targets: PurgeTargets,
  databases: CheckoutDatabaseDrop,
): { artifacts: ProjectArtifacts; kept: PurgeResult["kept"] } {
  const { artifacts, name } = targets;
  const reason = databases.skipped
    ? `Postgres could not be asked whose data it holds (${databases.skipped})`
    : databases.others.length > 0
      ? `it holds databases of another checkout: ${databases.others.join(", ")}`
      : databases.kept.length > 0
        ? `it still holds ${databases.kept.map((kept) => kept.name).join(", ")}`
        : undefined;
  if (!reason) return { artifacts, kept: [] };
  const isShared = (volume: string) => isSharedPostgresVolume(volume, name);
  return {
    artifacts: { ...artifacts, volumes: artifacts.volumes.filter((volume) => !isShared(volume)) },
    kept: artifacts.volumes
      .filter(isShared)
      .map((volume) => ({ kind: "volumes" as const, name: volume, reason })),
  };
}

/** The non-empty kinds of a project artifact list as `kind: a, b` lines, for purge previews and reports. */
export function describeArtifacts(artifacts: ProjectArtifacts): string[] {
  const out: string[] = [];
  if (artifacts.containers.length > 0) out.push(`containers: ${artifacts.containers.join(", ")}`);
  if (artifacts.volumes.length > 0) out.push(`volumes: ${artifacts.volumes.join(", ")}`);
  if (artifacts.networks.length > 0) out.push(`networks: ${artifacts.networks.join(", ")}`);
  if (artifacts.images.length > 0) out.push(`images: ${artifacts.images.join(", ")}`);
  return out;
}

/**
 * Report the images the stopped stack still holds: they, its volumes and the shared build cache still fill the disk
 * (#3708). Only a report: a Docker that cannot be asked must not fail `down`, so any failure is undefined.
 */
export async function reportRetainedImages(
  projectRoot: string,
  options: { purge?: boolean; json?: boolean },
): Promise<Leftovers | undefined> {
  try {
    const projectInfo = options.purge ? undefined : projectArtifacts(projectRoot);
    if (!projectInfo) return undefined;
    const retained = (await collectLeftovers(projectInfo.artifacts?.images ?? [])) ?? undefined;
    if (retained && !options.json) {
      for (const line of formatLeftovers(retained, projectInfo.name)) {
        console.log(chalk.yellow(line));
      }
    }
    return retained;
  } catch {
    return undefined;
  }
}
