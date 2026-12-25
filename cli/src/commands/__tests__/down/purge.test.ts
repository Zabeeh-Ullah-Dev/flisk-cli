// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { join } from "node:path";
import {
  createJsonEmitterMock,
  describe,
  downCommand,
  downTestContext,
  dropCheckoutDatabasesMock,
  expect,
  folderHoldsProjectMock,
  foreignOwnersMock,
  it,
  listProjectArtifactsMock,
  previewDatabaseDropMock,
  promptConfirmMock,
  pruneProjectNetworksMock,
  realpathSync,
  removeProjectArtifactsMock,
  rmSync,
  runTiltMock,
  setupTestProject,
  stopProjectTiltUpMock,
  vi,
  waitForTiltUpExitMock,
  writeFileSync,
} from "../../test-support/down.js";

describe("flisk down --purge", () => {
  const { downFails, originalCwd } = downTestContext();

  describe("--purge", () => {
    const ARTIFACTS = {
      containers: [],
      volumes: ["test-project-database-management_test_project_postgres_data"],
      networks: ["test_project_backend"],
      images: ["test-project-l1:latest", "test_project_main_api:dev"],
    };

    it("after tilt down, drops this checkout's databases and deletes the project's networks and images", async () => {
      const tempDir = setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({
        removed: { ...ARTIFACTS, volumes: [] },
        kept: [],
      });
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk", "--purge", "--yes"], { from: "node" });

      try {
        expect(runTiltMock).toHaveBeenCalledWith("down", expect.anything(), expect.anything());
        // Exact names come from the project's stacks, including one it no longer has that is still on record.
        expect(listProjectArtifactsMock).toHaveBeenCalledWith("test-project", {
          stacks: ["retired"],
          knownNames: ["test-project", "test-project-admin"],
          roots: ["/here", tempDir],
        });
        // The shared Postgres volume stays: a linked worktree's down must not destroy the main checkout's data (#4698).
        expect(removeProjectArtifactsMock).toHaveBeenCalledWith({ ...ARTIFACTS, volumes: [] });
        expect(dropCheckoutDatabasesMock).toHaveBeenCalledWith("test-project", "");
        expect(runTiltMock.mock.invocationCallOrder[0]).toBeLessThan(
          removeProjectArtifactsMock.mock.invocationCallOrder[0] ?? 0,
        );
        // --purge covers the networks, so the separate network prune does not run as well.
        expect(pruneProjectNetworksMock).not.toHaveBeenCalled();
        const output = log.mock.calls.map((call) => call.join(" ")).join("\n");
        expect(output).toContain("Removed 3 Docker objects of test-project");
        expect(output).toContain(
          "Dropped test-project databases of this checkout: test_project_api",
        );
        expect(output).not.toContain(
          "volumes: test-project-database-management_test_project_postgres_data",
        );
      } finally {
        process.chdir(originalCwd);
        rmSync(tempDir, { recursive: true, force: true });
        log.mockRestore();
      }
    });

    it("in a linked worktree drops only that checkout's databases and keeps the shared volume (#4698)", async () => {
      const tempDir = setupTestProject();
      writeFileSync(join(tempDir, ".git"), "gitdir: /elsewhere/.git/worktrees/task\n", "utf8");
      writeFileSync(
        join(tempDir, ".flisk", ".project-id"),
        JSON.stringify({ id: "abcd1234", path: realpathSync(tempDir) }),
        "utf8",
      );
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({
        removed: { containers: [], volumes: [], networks: [], images: [] },
        kept: [],
      });
      dropCheckoutDatabasesMock.mockReturnValue({
        suffix: "_abcd1234",
        dropped: ["test_project_api_abcd1234"],
        kept: [],
        others: [],
      });
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        await downCommand.parseAsync(["node", "flisk", "--purge", "--yes"], { from: "node" });

        expect(dropCheckoutDatabasesMock).toHaveBeenCalledWith("test-project", "_abcd1234");
        expect(removeProjectArtifactsMock).toHaveBeenCalledWith({ ...ARTIFACTS, volumes: [] });
        const output = log.mock.calls.map((call) => call.join(" ")).join("\n");
        expect(output).toContain("test_project_api_abcd1234");
      } finally {
        process.chdir(originalCwd);
        rmSync(tempDir, { recursive: true, force: true });
        log.mockRestore();
      }
    });

    it("reports what Docker kept", async () => {
      setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({
        removed: { containers: [], volumes: [], networks: [], images: [] },
        kept: [{ kind: "volumes", name: "v1", reason: "volume is in use" }],
      });
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk", "--purge", "--yes"], { from: "node" });

      const output = log.mock.calls.map((call) => call.join(" ")).join("\n");
      expect(output).toContain("Kept volume v1: volume is in use");
      expect(output).toContain("Purge failed:");
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
    });

    it("drops checkout databases before tilt down removes the Postgres container (#984)", async () => {
      const tempDir = setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({
        removed: { ...ARTIFACTS, volumes: [] },
        kept: [],
      });
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        await downCommand.parseAsync(["node", "flisk", "--purge", "--yes"], { from: "node" });

        expect(dropCheckoutDatabasesMock.mock.invocationCallOrder[0]).toBeLessThan(
          runTiltMock.mock.invocationCallOrder[0] ?? 0,
        );
        expect(process.exitCode).toBeUndefined();
      } finally {
        process.exitCode = undefined;
        process.chdir(originalCwd);
        rmSync(tempDir, { recursive: true, force: true });
        log.mockRestore();
      }
    });

    it("sets exit code 1 when dropping checkout databases fails (#984)", async () => {
      const tempDir = setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({
        removed: { ...ARTIFACTS, volumes: [] },
        kept: [],
      });
      dropCheckoutDatabasesMock.mockReturnValue({
        suffix: "",
        dropped: [],
        kept: [{ name: "acme_db", reason: "database is being accessed by other users" }],
        others: [],
      });
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        await downCommand.parseAsync(["node", "flisk", "--purge", "--yes"], { from: "node" });

        const output = log.mock.calls.map((call) => call.join(" ")).join("\n");
        expect(output).toContain("Kept database acme_db");
        expect(output).toContain("Purge failed:");
        expect(process.exitCode).toBe(1);
      } finally {
        process.exitCode = undefined;
        process.chdir(originalCwd);
        rmSync(tempDir, { recursive: true, force: true });
        log.mockRestore();
      }
    });

    it("stops tilt up, then drops the databases, then runs tilt down (#984)", async () => {
      setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({ removed: ARTIFACTS, kept: [] });
      stopProjectTiltUpMock.mockReturnValue([4242]);
      vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk", "--purge", "--yes"], { from: "node" });

      const order = [waitForTiltUpExitMock, dropCheckoutDatabasesMock, runTiltMock].map(
        (mock) => mock.mock.invocationCallOrder[0] ?? 0,
      );
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(order).not.toContain(0);
    });

    // The ownership check reads the local name; deleting under the tracked one would hit another checkout (#984).
    it("uses the name this checkout runs as in every step", async () => {
      const tempDir = setupTestProject();
      writeFileSync(
        join(tempDir, ".flisk", "project.local.json"),
        JSON.stringify({ project: { name: "mine" } }),
      );
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({ removed: ARTIFACTS, kept: [] });
      vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk", "--purge", "--yes"], { from: "node" });

      const names = [
        previewDatabaseDropMock,
        dropCheckoutDatabasesMock,
        listProjectArtifactsMock,
        foreignOwnersMock,
      ].flatMap((mock) => mock.mock.calls.map(([name]) => name));
      expect(new Set(names)).toEqual(new Set(["mine"]));
    });

    it("without a terminal and without --yes stops and deletes nothing", async () => {
      const tempDir = setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);

      const output = await downFails(tempDir, ["--purge"]);

      expect(output).toContain("needs confirmation. Nothing was stopped or deleted.");
      expect(output).toContain("--yes");
      expect(stopProjectTiltUpMock).not.toHaveBeenCalled();
      expect(dropCheckoutDatabasesMock).not.toHaveBeenCalled();
      expect(removeProjectArtifactsMock).not.toHaveBeenCalled();
    });

    it("in a terminal shows what goes and does nothing when the answer is no", async () => {
      setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      const isTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
      Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        await downCommand.parseAsync(["node", "flisk", "--purge"], { from: "node" });
      } finally {
        if (isTTY) Object.defineProperty(process.stdin, "isTTY", isTTY);
        else Reflect.deleteProperty(process.stdin, "isTTY");
      }

      expect(promptConfirmMock).toHaveBeenCalledWith({ message: "Delete it?", initial: false });
      const output = log.mock.calls.map((call) => call.join(" ")).join("\n");
      expect(output).toContain("databases: test_project_api");
      expect(output).toContain("Nothing was stopped or deleted.");
      expect(dropCheckoutDatabasesMock).not.toHaveBeenCalled();
      expect(runTiltMock).not.toHaveBeenCalled();
    });

    it("with --json gives the reason when the purge did not finish", async () => {
      setupTestProject();
      const emit = vi.fn();
      createJsonEmitterMock.mockReturnValue(emit);
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      removeProjectArtifactsMock.mockReturnValue({
        removed: { containers: [], volumes: [], networks: [], images: [] },
        kept: [{ kind: "volumes", name: "v1", reason: "volume is in use" }],
      });
      vi.spyOn(process.stderr, "write").mockImplementation(() => true);

      await downCommand.parseAsync(["node", "flisk", "--purge", "--yes", "--json"], {
        from: "node",
      });

      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ ok: false }), [
        {
          code: "PURGE_INCOMPLETE",
          message: "Kept volume v1: volume is in use",
          suggestions: [],
        },
      ]);
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
    });

    it("with --dry-run lists what it would delete and deletes nothing", async () => {
      setupTestProject();
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk", "--purge", "--dry-run"], { from: "node" });

      expect(removeProjectArtifactsMock).not.toHaveBeenCalled();
      expect(runTiltMock).not.toHaveBeenCalled();
      const output = log.mock.calls.map((call) => call.join(" ")).join("\n");
      expect(output).toContain("--purge would delete");
      expect(output).toContain("databases: test_project_api");
      expect(dropCheckoutDatabasesMock).not.toHaveBeenCalled();
      expect(output).toContain("images: test-project-l1:latest, test_project_main_api:dev");
    });

    it("with a stopped Postgres never says the volume stays, because the purge starts it and may delete it (#984)", async () => {
      setupTestProject();
      folderHoldsProjectMock.mockReturnValue(false);
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);
      previewDatabaseDropMock.mockReturnValue({
        suffix: "",
        dropped: [],
        kept: [],
        others: [],
        skipped: "The shared Postgres container is stopped",
      });
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk", "--purge", "--dry-run"], { from: "node" });

      const output = log.mock.calls.map((call) => call.join(" ")).join("\n");
      expect(output).toContain("databases: all of this checkout's (Postgres is stopped");
      expect(output).toContain(
        "volumes: test-project-database-management_test_project_postgres_data",
      );
      expect(output).not.toContain("would keep");
    });

    it("refuses when another folder with this project name has containers, and removes nothing (#3961)", async () => {
      const tempDir = setupTestProject();
      foreignOwnersMock.mockReturnValue([
        { root: "/other/test-project", containers: ["test-project_postgres"] },
      ]);
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);

      const output = await downFails(tempDir, ["--purge"]);

      expect(removeProjectArtifactsMock).not.toHaveBeenCalled();
      expect(runTiltMock).not.toHaveBeenCalled();
      expect(output).toContain("/other/test-project");
      expect(output).toContain("Nothing was removed.");
    });

    it("also refuses with --dry-run, so the preview never lists another folder's data (#3961)", async () => {
      const tempDir = setupTestProject();
      foreignOwnersMock.mockReturnValue([
        { root: "/other/test-project", containers: ["test-project_postgres"] },
      ]);
      listProjectArtifactsMock.mockReturnValue(ARTIFACTS);

      await downFails(tempDir, ["--purge", "--dry-run"]);

      expect(listProjectArtifactsMock).not.toHaveBeenCalled();
      expect(removeProjectArtifactsMock).not.toHaveBeenCalled();
    });

    it("a plain down never asks which folders share the name", async () => {
      setupTestProject();
      foreignOwnersMock.mockReturnValue([{ root: "/other/test-project", containers: ["x"] }]);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk"], { from: "node" });

      expect(foreignOwnersMock).not.toHaveBeenCalled();
      expect(runTiltMock).toHaveBeenCalled();
    });

    it("without --purge keeps volumes and images", async () => {
      setupTestProject();
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      await downCommand.parseAsync(["node", "flisk"], { from: "node" });

      // Only a read for the report of what is still held; nothing is removed.
      expect(removeProjectArtifactsMock).not.toHaveBeenCalled();
    });
  });
});
