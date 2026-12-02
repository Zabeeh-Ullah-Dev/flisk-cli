// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import {
  findMissingBuildContexts,
  missingBuildContextFindings,
  syncImportedBuildContexts,
} from "../build-contexts.js";
import type { ImportPlannedService } from "../plan.js";

/** A planned service with the importer's `dir/ with Dockerfile` build claim. */
function plannedService(
  name: string,
  build: { context: string; dockerfile?: string },
  write?: { path: string; action: "create" | "exists-kept" | "overwrite" },
): ImportPlannedService {
  return {
    name,
    kind: "service",
    build,
    ...(write ? { write } : {}),
    dependsOn: [],
    notes: [],
  };
}

/** A fake filesystem: the directories and files that exist, by absolute path. */
function fakeStat(existing: { dirs?: string[]; files?: string[] }) {
  const dirs = new Set(existing.dirs ?? []);
  const files = new Set(existing.files ?? []);
  return (path: string) => {
    if (dirs.has(path)) return { isDirectory: () => true, isFile: () => false };
    if (files.has(path)) return { isDirectory: () => false, isFile: () => true };
    return undefined;
  };
}

describe("findMissingBuildContexts (#184)", () => {
  it("names a build context directory that does not exist", () => {
    const missing = findMissingBuildContexts(
      [plannedService("web", { context: "nodir", dockerfile: "Dockerfile" })],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g"] }),
    );
    expect(missing).toEqual([
      { service: "web", context: "nodir", dockerfile: "Dockerfile", missing: "context" },
    ]);
  });

  it("names a Dockerfile that does not exist inside a present context", () => {
    const missing = findMissingBuildContexts(
      [plannedService("web", { context: "api", dockerfile: "Dockerfile" })],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"] }),
    );
    expect(missing).toEqual([
      { service: "web", context: "api", dockerfile: "Dockerfile", missing: "dockerfile" },
    ]);
  });

  it("names a custom Dockerfile from a long-form build that is not there", () => {
    const missing = findMissingBuildContexts(
      [plannedService("web", { context: "nodir", dockerfile: "Custom.Dockerfile" })],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g"] }),
    );
    expect(missing).toEqual([
      {
        service: "web",
        context: "nodir",
        dockerfile: "Custom.Dockerfile",
        missing: "context",
      },
    ]);
  });

  it("is silent when the context and Dockerfile both exist", () => {
    const missing = findMissingBuildContexts(
      [
        plannedService("web", { context: "api", dockerfile: "Dockerfile" }),
        plannedService("other", { context: ".", dockerfile: "Dockerfile" }),
      ],
      "/tmp/g",
      fakeStat({
        dirs: ["/tmp/g", "/tmp/g/api"],
        files: ["/tmp/g/api/Dockerfile", "/tmp/g/Dockerfile"],
      }),
    );
    expect(missing).toEqual([]);
  });

  it("ignores services with no build claim", () => {
    const service: ImportPlannedService = {
      name: "db",
      kind: "service",
      image: "postgres:16",
      dependsOn: [],
      notes: [],
    };
    expect(findMissingBuildContexts([service], "/tmp/g", fakeStat({}))).toEqual([]);
  });
});

describe("missingBuildContextFindings (#184)", () => {
  it("names the missing path, so the coverage block can quote it", () => {
    const findings = missingBuildContextFindings(
      [
        plannedService("web", { context: "nodir", dockerfile: "Dockerfile" }),
        plannedService("api", { context: "svc", dockerfile: "Dockerfile" }),
      ],
      "/tmp/g",
      fakeStat({ dirs: ["/tmp/g", "/tmp/g/svc"] }),
    );
    expect(findings).toEqual([
      {
        label: 'web: build context "nodir" does not exist; build is not imported',
        anchor: "cov-build-context",
      },
      {
        label:
          'api: Dockerfile "Dockerfile" not found in build context "svc"; Dockerfile is not imported',
        anchor: "cov-build-context",
      },
    ]);
  });

  it("is empty when every claimed build is on disk", () => {
    expect(
      missingBuildContextFindings(
        [plannedService("web", { context: "api", dockerfile: "Dockerfile" })],
        "/tmp/g",
        fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"], files: ["/tmp/g/api/Dockerfile"] }),
      ),
    ).toEqual([]);
  });
});

describe("syncImportedBuildContexts (#184)", () => {
  /** A fake service.json store: read returns the manifest, write records the update. */
  function fakeStore(manifests: Record<string, Record<string, unknown>>) {
    const written: Record<string, string> = {};
    return {
      readFile: (path: string) =>
        path in manifests ? `${JSON.stringify(manifests[path])}\n` : null,
      writeFile: (path: string, content: string) => {
        written[path] = content;
      },
      written,
    };
  }

  it("removes buildContext and dockerfile when the context is missing", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../nodir",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "nodir", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      { ...store, stat: fakeStat({ dirs: ["/tmp/g"] }) },
    );
    expect(changed).toEqual(["services/g-svc/web/service.json"]);
    expect(JSON.parse(store.written["services/g-svc/web/service.json"] as string)).toEqual({
      appType: "bring-your-own",
      port: 8000,
    });
  });

  it("removes only dockerfile when the context exists but the Dockerfile does not", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../api",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "api", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      { ...store, stat: fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"] }) },
    );
    expect(changed).toEqual(["services/g-svc/web/service.json"]);
    expect(JSON.parse(store.written["services/g-svc/web/service.json"] as string)).toEqual({
      appType: "bring-your-own",
      port: 8000,
      buildContext: "../../../api",
    });
  });

  it("leaves a manifest alone when the claimed build is on disk", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../api",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "api", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      {
        ...store,
        stat: fakeStat({ dirs: ["/tmp/g", "/tmp/g/api"], files: ["/tmp/g/api/Dockerfile"] }),
      },
    );
    expect(changed).toEqual([]);
    expect(store.written).toEqual({});
  });

  it("leaves a manifest the importer kept (exists-kept) alone", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        port: 8000,
        buildContext: "../../../nodir",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService(
          "web",
          { context: "nodir", dockerfile: "Dockerfile" },
          { path: "services/g-svc/web/service.json", action: "exists-kept" },
        ),
      ],
      "/tmp/g",
      { ...store, stat: fakeStat({ dirs: ["/tmp/g"] }) },
    );
    expect(changed).toEqual([]);
    expect(store.written).toEqual({});
  });

  it("leaves a manifest alone when there is no write path or bad JSON", () => {
    const store = fakeStore({
      "services/g-svc/web/service.json": {
        appType: "bring-your-own",
        buildContext: "../../../nodir",
        dockerfile: "Dockerfile",
      },
    });
    const changed = syncImportedBuildContexts(
      [
        plannedService("web", { context: "nodir", dockerfile: "Dockerfile" }),
        plannedService(
          "broken",
          { context: "nodir", dockerfile: "Dockerfile" },
          { path: "services/g-svc/broken/service.json", action: "create" },
        ),
      ],
      "/tmp/g",
      {
        readFile: (path) =>
          path.endsWith("broken/service.json") ? "not json" : store.readFile(path),
        writeFile: store.writeFile,
        stat: fakeStat({ dirs: ["/tmp/g"] }),
      },
    );
    expect(changed).toEqual([]);
    expect(store.written).toEqual({});
  });
});
