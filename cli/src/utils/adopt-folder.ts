// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FliskError } from "./errors.js";
import { type NodeStartScript, readNodeStartScript } from "./inferred-node-project.js";
import { shellQuote } from "./native-container.js";
import { isLocalScaffoldType, LOCAL_SCAFFOLD_TYPE_LIST } from "./resource-local.js";
import {
  SERVICE_MANIFEST_SCHEMA_URL,
  SERVICE_MANIFEST_SCHEMA_VERSION,
} from "./service-manifest.js";

/**
 * How `flisk resource <name> --register-existing` starts a folder that has no service.json yet. The folder holds the
 * user's own code, so registration writes service.json and nothing else (#320), and refuses what it cannot start.
 */
export function resolveAdoptedStart(options: {
  resourceName: string;
  resourceType: string;
  /** The folder relative to the project root, as shown to the user. */
  displayPath: string;
  fullPath: string;
  /** Whether the other services of the project run in Docker, which cannot be mixed with a local process. */
  isDockerProject: boolean;
  /** Whether the project already has a local process, so a service with a Dockerfile would not start beside it. */
  hasLocalServices: boolean;
  /** The given flags that only matter for a template (`--feature prisma`) and would be dropped without a word here. */
  templateFlags: readonly string[];
}): NodeStartScript {
  const { resourceName, resourceType, displayPath, fullPath } = options;
  const [templateFlag] = options.templateFlags;
  if (templateFlag) {
    throw new FliskError(
      `${templateFlag} does not apply to a ${resourceType} registered from your own code: ${displayPath} is kept as it is. Nothing was written.`,
      [`Drop ${templateFlag}`],
    );
  }
  if (!isLocalScaffoldType(resourceType)) {
    throw new FliskError(
      `--register-existing cannot register ${displayPath} as --type ${resourceType}: it has no service.json. Nothing was written.`,
      [`Add a service.json to ${displayPath} first, or use one of: ${LOCAL_SCAFFOLD_TYPE_LIST}`],
    );
  }
  const asContainer = `flisk resource ${shellQuote(resourceName)} --type bring-your-own --path ${shellQuote(displayPath)} --register-existing --dockerfile ./Dockerfile`;
  const hasDockerfile = existsSync(join(fullPath, "Dockerfile"));
  if (options.isDockerProject) {
    throw new FliskError(
      `${displayPath} has no service.json, and the services of this project run in Docker. Nothing was written.`,
      hasDockerfile
        ? [`Register it with its own Dockerfile: ${asContainer}`]
        : [`Add a Dockerfile to ${displayPath}, then run: ${asContainer}`],
    );
  }
  const start = readNodeStartScript(fullPath);
  if (start) return start;
  throw new FliskError(
    `Flisk cannot tell how to start ${displayPath}: its package.json has no "dev" or "start" script. Nothing was written.`,
    hasDockerfile && !options.hasLocalServices
      ? [
          `Register it with its own Dockerfile: ${asContainer}`,
          'Or add a "dev" script to its package.json and run this again',
        ]
      : [
          'Add a "dev" script to its package.json and run this again',
          `Or write ${displayPath}/service.json yourself with a "command", then run this again`,
        ],
  );
}

/** The only file registration writes in the folder. */
export function createAdoptedServiceJson(options: {
  resourceName: string;
  resourceType: string;
  stackName: string;
  port: number;
  command: string;
  framework: string | undefined;
}): Record<string, unknown> {
  return {
    $schema: SERVICE_MANIFEST_SCHEMA_URL,
    schemaVersion: SERVICE_MANIFEST_SCHEMA_VERSION,
    appName: options.resourceName,
    appType: options.resourceType,
    stack: options.stackName,
    ...(options.port > 0 && { port: options.port }),
    ...(options.framework !== undefined && { framework: options.framework }),
    command: options.command,
  };
}
