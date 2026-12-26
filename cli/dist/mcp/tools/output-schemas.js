// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
const TEXT = { type: "string" };
const TEXT_OR_NULL = { type: ["string", "null"] };
const NUMBER = { type: "number" };
const NUMBER_OR_NULL = { type: ["number", "null"] };
const FLAG = { type: "boolean" };
const TEXTS = { type: "array", items: TEXT };
const list = (description) => ({ type: "array", description });
const object = (description) => ({ type: ["object", "null"], description });
const ERRORS = {
    type: "array",
    description: "code, message, optional suggestions",
    items: { type: "object", required: ["code", "message"] },
};
const envelope = (data) => ({
    type: "object",
    properties: {
        schemaVersion: NUMBER,
        data: { type: ["object", "null"], properties: data },
        errors: ERRORS,
    },
    required: ["schemaVersion", "data", "errors"],
});
const CHECKOUT = object("id, name");
const FAILURES = list("name, reason, exitCode, code, suggestions, optional logs");
const SKIPPED = list("service.json files that could not be read: file, reason");
const RESOURCES = list("name, stack, type, port, path, manifest");
const CREATED_RESOURCE = {
    action: { ...TEXT, description: "created or registered" },
    name: TEXT,
    type: TEXT,
    stack: TEXT,
    port: NUMBER_OR_NULL,
    path: TEXT,
    framework: TEXT_OR_NULL,
    language: TEXT_OR_NULL,
    discovered: { ...FLAG, description: "Whether `up` finds it" },
    warnings: TEXTS,
};
export const TOOL_OUTPUT_SCHEMAS = {
    doctor: envelope({
        ready: FLAG,
        inProject: FLAG,
        checks: list("name, didPass (null when skipped), message, fix, status"),
        fixFirst: list("rank, checkId, check, command"),
        warnings: TEXTS,
        capabilities: TEXTS,
        host: object("kind, canUp, containerRuntimeReachable"),
        ports: object("http, https, postgres"),
    }),
    up: envelope({
        ok: FLAG,
        state: { ...TEXT, description: "ready, starting, failed or timeout" },
        ready: FLAG,
        started: FLAG,
        dryRun: FLAG,
        alreadyRunning: FLAG,
        runtime: TEXT,
        stack: TEXT_OR_NULL,
        services: {
            type: ["array", "object"],
            description: "Names, or the state of each service by name while they start",
        },
        failures: FAILURES,
        tiltUrl: TEXT,
        urls: list("service, url, didAnswer, status"),
        next: { ...TEXT, description: "What to do next" },
    }),
    down: envelope({
        ok: FLAG,
        dryRun: FLAG,
        runtime: TEXT,
        idle: { ...FLAG, description: "Nothing was running" },
        stopped: list("What was stopped"),
        stoppedTilt: list("Process ids"),
        removedNetworks: TEXTS,
        keptNetworks: list("name, reason"),
    }),
    status: envelope({
        checkout: CHECKOUT,
        runtime: { ...TEXT, description: "native for local processes" },
        tilt: object("available, readiness (ready, pending, failures, enabled), tiltfileError"),
        readiness: object("Local processes only: ready, pending, failures"),
        resourceCount: NUMBER,
        resources: list("name, stack, type, port, path, url, status, statusReason"),
        ports: list("name, hostPort, purpose"),
        stacks: list("name, resourceCount, resources, healthyCount, healthTotal"),
        unhealthy: TEXTS,
        unassignedResources: TEXTS,
        skipped: SKIPPED,
    }),
    wait: envelope({
        ok: FLAG,
        state: { ...TEXT, description: "ready, failed, timeout or unknown-service" },
        ready: FLAG,
        timeoutSeconds: NUMBER,
        runtime: TEXT,
        services: list("name, status, optional reason, blockedBy and logs"),
        unhealthy: TEXTS,
        unknown: TEXTS,
    }),
    logs: envelope({
        services: TEXTS,
        tail: NUMBER,
        since: TEXT_OR_NULL,
        lines: list("time, resource, level, source, text, seq"),
        nextCursor: { description: "Pass it back as `after` for newer lines only" },
        truncated: FLAG,
    }),
    resource_list: envelope({ resources: RESOURCES, skipped: SKIPPED }),
    resource_restart: envelope({
        resource: TEXT,
        restarted: FLAG,
        runtime: TEXT,
        state: TEXT,
        ready: FLAG,
    }),
    resource_run: envelope({
        service: TEXT,
        runtime: { ...TEXT, description: "container or native" },
        command: TEXTS,
        exitCode: NUMBER_OR_NULL,
        stdout: TEXT,
        stderr: TEXT,
    }),
    agent_list: envelope({ resources: RESOURCES, skipped: SKIPPED }),
    agent_sessions: envelope({
        agent: TEXT,
        port: NUMBER,
        sessions: list("sessionId, lastActivity, status, checkpointBytes"),
        total: NUMBER,
        // Whatever the agent answers, so it has no type.
        session: { description: "With sessionId: the checkpoint" },
    }),
    stack_list: envelope({
        stacks: list("name, resourceCount, optional services and description"),
        skipped: SKIPPED,
    }),
    project_info: envelope({
        projectRoot: TEXT_OR_NULL,
        configured: FLAG,
        missingFiles: TEXTS,
        resources: NUMBER,
        stacks: TEXTS,
        unassignedResources: NUMBER,
    }),
    project_templates: envelope({ templates: list("key, repo, description, needs, optional ref") }),
    network_list: envelope({
        services: list("name, stack, path, basePath, url, port, status"),
        warnings: TEXTS,
    }),
    config_verify: envelope({
        valid: FLAG,
        checkout: CHECKOUT,
        state: { ...TEXT, description: "generated, not_generated or not_needed" },
        errors: TEXTS,
        warnings: TEXTS,
        diffs: list("file, state, linesAdded, linesRemoved, optional diff"),
    }),
    config_explain: envelope({
        file: TEXT,
        ownership: TEXT,
        isEditedNow: FLAG,
        reason: TEXT,
        source: TEXT_OR_NULL,
        driftOnUp: TEXT,
        next: TEXTS,
    }),
    runtime_check: envelope({
        ok: FLAG,
        assetRoot: TEXT_OR_NULL,
        missing: TEXTS,
        layoutErrors: TEXTS,
        templateErrors: TEXTS,
    }),
    config_regenerate: envelope({
        dryRun: FLAG,
        hasChanges: FLAG,
        changes: list("file, status, lineDiff"),
        staleServiceOutputs: TEXTS,
    }),
    resource_create: envelope(CREATED_RESOURCE),
    tool_add: envelope({
        id: TEXT,
        title: TEXT,
        group: TEXT,
        status: { ...TEXT, description: "resource, built-in or manual" },
        command: TEXT,
        resource: object("The resource_create data"),
        note: TEXT,
        reason: TEXT,
        steps: TEXTS,
    }),
    stack_assign: envelope({
        stack: TEXT_OR_NULL,
        assigned: list("name, configPath"),
        stacks: list("name, resourceCount"),
        unassigned: list("name, configPath"),
    }),
    project_init: envelope({
        action: { ...TEXT, description: "created, regenerated or cloned" },
        projectRoot: TEXT,
        projectName: TEXT,
        generatedFiles: TEXTS,
        template: TEXT,
        path: TEXT,
        runtime: object("hasDockerCli, hasTiltCli"),
    }),
    project_eject: envelope({
        dryRun: FLAG,
        created: FLAG,
        wouldCreate: TEXTS,
        ejectedFile: TEXT,
        generatedFiles: TEXTS,
        userFiles: TEXTS,
        tiltUpCommand: TEXT_OR_NULL,
    }),
    project_import: envelope({
        dir: TEXT,
        dryRun: FLAG,
        force: FLAG,
        written: TEXTS,
        planned: TEXTS,
        services: list("name, kind, dir, image or build, port, dependsOn, write"),
        skipped: list("source, detector, reason"),
        output: TEXT,
    }),
};
