// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ arrowSelect: vi.fn(), spawnSync: vi.fn() }));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawnSync: mocks.spawnSync,
}));
vi.mock("../../../utils/arrow-prompt.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../utils/arrow-prompt.js")>()),
  arrowSelect: mocks.arrowSelect,
}));

import { offerBunInstall } from "../install-bun.js";

describe("the offer to install Bun", () => {
  let programs: Set<string>;
  const onPath = (program: string) => programs.has(program);
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    programs = new Set(["node", "npm"]);
    mocks.arrowSelect.mockReset().mockResolvedValue("install");
    mocks.spawnSync.mockReset().mockImplementation(() => {
      programs.add("bun");
      return { status: 0 };
    });
    log = vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("installs it with npm after a yes", async () => {
    expect(await offerBunInstall(["bun"], true, onPath)).toBe(true);
    expect(mocks.spawnSync).toHaveBeenNthCalledWith(
      1,
      "npm",
      ["install", "-g", "--allow-scripts=bun", "bun"],
      expect.objectContaining({ stdio: "inherit" }),
    );
  });

  it("installs nothing after a no", async () => {
    mocks.arrowSelect.mockResolvedValue("skip");
    expect(await offerBunInstall(["bun"], true, onPath)).toBe(false);
    expect(mocks.spawnSync).not.toHaveBeenCalled();
  });

  it.each([
    ["there is no terminal to ask in", ["bun"], false, ["node", "npm"]],
    ["another program is missing too", ["bun", "go"], true, ["node", "npm"]],
    ["only another program is missing", ["go"], true, ["node", "npm"]],
    ["npm is not there to install it", ["bun"], true, ["node"]],
  ])("does not ask when %s", async (_case, missing, isInteractive, present) => {
    programs = new Set(present);
    expect(await offerBunInstall(missing, isInteractive, onPath)).toBe(false);
    expect(mocks.arrowSelect).not.toHaveBeenCalled();
    expect(mocks.spawnSync).not.toHaveBeenCalled();
  });

  it("says so when npm fails, for example without permission", async () => {
    mocks.spawnSync.mockReturnValue({ status: 243 });
    expect(await offerBunInstall(["bun"], true, onPath)).toBe(false);
    expect(log.mock.calls.flat().join("\n")).toContain("npm could not install Bun");
  });

  it("says to open a new terminal when the new bun is not on PATH", async () => {
    mocks.spawnSync.mockReturnValue({ status: 0 });
    expect(await offerBunInstall(["bun"], true, onPath)).toBe(false);
    expect(log.mock.calls.flat().join("\n")).toContain("Open a new terminal");
  });

  it("does not call it installed when npm skipped Bun's install script", async () => {
    mocks.spawnSync.mockImplementation((program: string) => {
      programs.add("bun");
      return { status: program === "npm" ? 0 : 1 };
    });
    expect(await offerBunInstall(["bun"], true, onPath)).toBe(false);
    const text = log.mock.calls.flat().join("\n");
    expect(text).toContain("--ignore-scripts=false");
    expect(text).not.toContain("Bun is installed");
  });
});
