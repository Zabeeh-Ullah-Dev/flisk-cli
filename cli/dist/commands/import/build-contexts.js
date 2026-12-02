// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isPlainObject } from "../../utils/is-plain-object.js";
const defaultStat = (path) => {
    try {
        return statSync(path, { throwIfNoEntry: false });
    }
    catch {
        // An unreadable entry (permissions, a dangling link) is not a build that exists.
        return undefined;
    }
};
/**
 * The planned services whose build claim is false: the context directory is missing, or the
 * directory is there but the Dockerfile is not. A context of "." is the import directory
 * itself, so it always exists; the Dockerfile inside it is still checked.
 */
export function findMissingBuildContexts(services, dir, statFn = defaultStat) {
    const missing = [];
    for (const service of services) {
        if (!service.build)
            continue;
        const context = service.build.context;
        const dockerfile = service.build.dockerfile ?? "Dockerfile";
        const contextPath = resolve(dir, context);
        const contextStat = statFn(contextPath);
        if (!contextStat?.isDirectory()) {
            missing.push({ service: service.name, context, dockerfile, missing: "context" });
            continue;
        }
        const dockerfileStat = statFn(join(contextPath, dockerfile));
        if (!dockerfileStat?.isFile()) {
            missing.push({ service: service.name, context, dockerfile, missing: "dockerfile" });
        }
    }
    return missing;
}
/**
 * The missing builds as dropped coverage findings, each naming the path that is not there, so
 * the summary prints them after the plan instead of letting the importer's `with Dockerfile`
 * stand unchallenged.
 */
export function missingBuildContextFindings(services, dir, statFn = defaultStat) {
    return findMissingBuildContexts(services, dir, statFn).map((entry) => ({
        label: entry.missing === "context"
            ? `${entry.service}: build context "${entry.context}" does not exist; build is not imported`
            : `${entry.service}: Dockerfile "${entry.dockerfile}" not found in build context "${entry.context}"; Dockerfile is not imported`,
        anchor: "cov-build-context",
    }));
}
const defaultReadFile = (path) => existsSync(path) ? readFileSync(path, "utf-8") : null;
/**
 * Removes the dangling build fields the importer wrote for a missing build: a missing context
 * loses `buildContext` and `dockerfile` both, a present context with no Dockerfile loses only
 * `dockerfile`, so `flisk export compose` does not emit a `context:` that points at a missing
 * directory. A service the plan renamed is matched by its planned name; one that cannot be
 * matched, whose file the importer kept (`exists-kept`), or whose manifest cannot be read, is
 * left alone. Best effort throughout: a failure leaves the file as the importer wrote it.
 * Returns the paths that changed.
 */
export function syncImportedBuildContexts(services, dir, options = {}) {
    const readFile = options.readFile ?? defaultReadFile;
    const writeFile = options.writeFile ?? ((path, content) => writeFileSync(path, content, "utf-8"));
    const statFn = options.stat ?? defaultStat;
    const missing = findMissingBuildContexts(services.map((service) => ({
        name: service.name,
        kind: "service",
        ...(service.build ? { build: service.build } : {}),
        dependsOn: [],
        notes: [],
    })), dir, statFn);
    if (missing.length === 0)
        return [];
    const byService = new Map(missing.map((entry) => [entry.service, entry]));
    const repaired = [];
    for (const planned of services) {
        const entry = byService.get(planned.name);
        const writePath = planned.write?.path;
        if (!entry || !writePath)
            continue;
        // The importer kept this file as-is (`exists-kept`): it was not written by this run, so a
        // buildContext in it is the user's own mapping, not the importer's claim.
        if (planned.write?.action === "exists-kept")
            continue;
        try {
            const content = readFile(writePath);
            if (!content)
                continue;
            const manifest = JSON.parse(content);
            if (!isPlainObject(manifest))
                continue;
            const updated = { ...manifest };
            if (entry.missing === "context") {
                delete updated.buildContext;
                delete updated.dockerfile;
            }
            else {
                delete updated.dockerfile;
            }
            if (JSON.stringify(updated) === JSON.stringify(manifest))
                continue;
            writeFile(writePath, `${JSON.stringify(updated, null, 2)}\n`);
            repaired.push(writePath);
        }
        catch {
            // Best-effort post-processing; ignore unreadable files.
        }
    }
    return repaired;
}
