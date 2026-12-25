// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lockfile = vi.hoisted(() => ({
  generateNpmLockfile: vi.fn(),
  servicesMissingNpmLockfile: vi.fn(),
}));
vi.mock("../../utils/npm-lockfile.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/npm-lockfile.js")>()),
  ...lockfile,
}));

import { containerNpmLockfiles, type UpRun } from "../up-steps.js";

function makeRun(quiet = false): UpRun {
  return {
    options: { quiet },
    servicesToStart: [],
    fail: vi.fn((code: string, message: string) => {
      throw new Error(`${code}: ${message}`);
    }),
  } as unknown as UpRun;
}

describe("flisk up with a missing package-lock.json", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    lockfile.servicesMissingNpmLockfile.mockReturnValue([{ name: "web", dir: "/p/web" }]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("writes it and carries on", () => {
    lockfile.generateNpmLockfile.mockReturnValue({ ok: true, reason: "" });
    const run = makeRun();
    containerNpmLockfiles(run);
    expect(lockfile.generateNpmLockfile).toHaveBeenCalledWith("/p/web", expect.anything());
    expect(run.fail).not.toHaveBeenCalled();
  });

  it("stops with the reason and the command when npm cannot be reached", () => {
    const reason = "npm could not reach its registry: ENOTFOUND";
    lockfile.generateNpmLockfile.mockReturnValue({ ok: false, reason });
    const run = makeRun();
    expect(() => containerNpmLockfiles(run)).toThrow(
      `LOCKFILE_MISSING: web has no package-lock.json, and writing it failed: ${reason}`,
    );
    expect(run.fail).toHaveBeenCalledWith("LOCKFILE_MISSING", expect.any(String), [
      expect.stringContaining("flisk up"),
      expect.stringContaining("npm install --package-lock-only"),
    ]);
  });

  it("says to install Node.js when there is no npm", () => {
    lockfile.generateNpmLockfile.mockReturnValue({ ok: false, reason: "npm is not installed" });
    const run = makeRun(true);
    expect(() => containerNpmLockfiles(run)).toThrow("npm is not installed");
    expect(run.fail).toHaveBeenCalledWith(
      "LOCKFILE_MISSING",
      expect.any(String),
      expect.arrayContaining([expect.stringContaining("Install Node.js")]),
    );
    expect(console.log).not.toHaveBeenCalled();
  });
});
