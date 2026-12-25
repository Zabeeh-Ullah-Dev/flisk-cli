// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { hasNearbyServiceJson } from "./native-project.js";
import { findProjectRoot } from "./paths.js";
/** Infer a Node project from package.json when no Flisk project exists. Returns null if not applicable. */
export function inferNodeProject(cwd) {
    // Only infer when no project root, no nearby service.json, no Compose file or Tiltfile
    if (findProjectRoot(cwd))
        return null;
    if (hasNearbyServiceJson(cwd))
        return null;
    if (existsSync(join(cwd, "docker-compose.yml")) || existsSync(join(cwd, "docker-compose.yaml")))
        return null;
    if (existsSync(join(cwd, "Tiltfile")))
        return null;
    // Must have package.json with scripts.dev or scripts.start
    const pkgPath = join(cwd, "package.json");
    if (!existsSync(pkgPath))
        return null;
    let pkg;
    try {
        pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
    }
    catch {
        return null;
    }
    // Monorepos with workspaces are out of scope
    if (pkg.workspaces)
        return null;
    const start = nodeStartScript(cwd, pkg.scripts);
    if (!start)
        return null;
    const { command, port, scriptKey } = start;
    // Service name from package.json name, fallback to folder name
    const serviceName = sanitizeServiceName(pkg.name || basename(cwd));
    const service = {
        name: serviceName,
        path: cwd,
        configPath: join(cwd, "package.json"),
        type: "backend",
        stack: undefined,
        config: {
            appName: serviceName,
            appType: "backend",
            command,
            port,
        },
    };
    return { kind: "service", service, command, script: scriptKey };
}
function nodeStartScript(cwd, scripts) {
    const scriptKey = scripts?.dev ? "dev" : "start";
    const script = scripts?.[scriptKey];
    if (!script)
        return null;
    return {
        command: `${detectPackageManager(cwd)} run ${scriptKey}`,
        port: extractPortFromScript(script),
        scriptKey,
    };
}
/** {@link nodeStartScript} of the package.json in `cwd`; null when there is no readable package.json or no such script. */
export function readNodeStartScript(cwd) {
    try {
        const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf-8"));
        return nodeStartScript(cwd, pkg?.scripts);
    }
    catch {
        return null;
    }
}
function detectPackageManager(cwd) {
    if (existsSync(join(cwd, "bun.lock")) || existsSync(join(cwd, "bun.lockb")))
        return "bun";
    if (existsSync(join(cwd, "pnpm-lock.yaml")))
        return "pnpm";
    if (existsSync(join(cwd, "yarn.lock")))
        return "yarn";
    return "npm";
}
function extractPortFromScript(script) {
    // `--port 5000`, `--port=5000`, `-p 5000` or `PORT=5000 node server.js`
    const portMatch = script.match(/(?:(?:--port|-p)(?:\s+|=)|\bPORT=)(\d+)/);
    if (portMatch)
        return parseInt(portMatch[1], 10);
    return undefined;
}
function sanitizeServiceName(name) {
    return (name
        .replace(/[^a-zA-Z0-9-]/g, "-")
        .toLowerCase()
        .slice(0, 63) || "app");
}
/** The home-based state root for an inferred project. */
export function inferredStateRoot(cwd) {
    const hash = createHash("sha256").update(cwd).digest("hex").slice(0, 8);
    const folderName = sanitizeServiceName(basename(cwd));
    return join(homedir(), ".flisk", "inferred", `${folderName}-${hash}`);
}
