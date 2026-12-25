import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiscoveredResource } from "../../types/index.js";

const spawnSync = vi.fn();
vi.mock("node:child_process", () => ({ spawnSync }));

const { generateNpmLockfile, servicesMissingNpmLockfile } = await import("../npm-lockfile.js");

const dir = () => mkdtempSync(join(tmpdir(), "flisk-lock-"));

describe("generateNpmLockfile with npm mocked", () => {
  beforeEach(() => spawnSync.mockReset());

  it("says npm is not installed on ENOENT", () => {
    spawnSync.mockReturnValue({ error: Object.assign(new Error("x"), { code: "ENOENT" }) });
    expect(generateNpmLockfile(dir())).toEqual({ ok: false, reason: "npm is not installed" });
  });

  it("passes on another spawn error message", () => {
    spawnSync.mockReturnValue({ error: new Error("timed out") });
    expect(generateNpmLockfile(dir())).toEqual({ ok: false, reason: "timed out" });
  });

  it("reports the last lines of npm's output when it fails", () => {
    spawnSync.mockReturnValue({ status: 1, stdout: "a\nb\n", stderr: "c\nnpm ERR! offline\n" });
    expect(generateNpmLockfile(dir()).reason).toBe("c npm ERR! offline");
  });

  it("falls back to the exit code when npm printed nothing", () => {
    spawnSync.mockReturnValue({ status: 3, stdout: "", stderr: "" });
    expect(generateNpmLockfile(dir()).reason).toBe("npm exited with 3");
  });

  it("fails when npm succeeds but writes no lockfile", () => {
    spawnSync.mockReturnValue({ status: 0, stdout: "", stderr: "" });
    expect(generateNpmLockfile(dir())).toEqual({
      ok: false,
      reason: "npm wrote no package-lock.json",
    });
  });

  it("succeeds when npm writes the lockfile", () => {
    const d = dir();
    spawnSync.mockImplementation(() => {
      writeFileSync(join(d, "package-lock.json"), "{}");
      return { status: 0, stdout: "", stderr: "" };
    });
    expect(generateNpmLockfile(d)).toEqual({ ok: true, reason: "" });
  });
});

describe("generateNpmLockfile on each system", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["win32", true],
    ["linux", false],
  ])("starts npm on %s with shell: %s", (platform, shell) => {
    vi.stubGlobal("process", { ...process, platform });
    spawnSync.mockReset().mockReturnValue({ status: 3, stdout: "", stderr: "" });
    generateNpmLockfile(dir());
    expect(spawnSync.mock.calls[0]?.[2]).toMatchObject({ shell });
  });
});

describe("generateNpmLockfile on an unreliable connection", () => {
  const NETWORK_FAILURE = {
    status: 1,
    stdout: "",
    stderr: [
      "npm error code ECONNRESET",
      "npm error network request to https://registry.npmjs.org/next failed, reason: aborted",
      "npm error network 'proxy' config is set properly.  See: 'npm help config'",
      "npm error A complete log of this run can be found in: /home/me/.npm/_logs/debug-0.log",
    ].join("\n"),
  };

  beforeEach(() => {
    spawnSync.mockReset();
    vi.spyOn(Atomics, "wait").mockReturnValue("timed-out");
  });
  afterEach(() => vi.restoreAllMocks());

  it("tries again after a short drop, and says so", () => {
    const d = dir();
    const onRetry = vi.fn();
    spawnSync.mockReturnValueOnce(NETWORK_FAILURE).mockImplementationOnce(() => {
      writeFileSync(join(d, "package-lock.json"), "{}");
      return { status: 0, stdout: "", stderr: "" };
    });
    expect(generateNpmLockfile(d, { onRetry })).toEqual({ ok: true, reason: "" });
    expect(onRetry).toHaveBeenCalledExactlyOnceWith("npm could not reach its registry: ECONNRESET");
  });

  it("gives up after three attempts with a one-line reason", () => {
    spawnSync.mockReturnValue(NETWORK_FAILURE);
    expect(generateNpmLockfile(dir())).toEqual({
      ok: false,
      reason: "npm could not reach its registry: ECONNRESET",
    });
    expect(spawnSync).toHaveBeenCalledTimes(3);
  });

  it("does not try again when npm already spent its own retries", () => {
    vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(70_000);
    spawnSync.mockReturnValue(NETWORK_FAILURE);
    expect(generateNpmLockfile(dir()).ok).toBe(false);
    expect(spawnSync).toHaveBeenCalledTimes(1);
  });

  it("does not try again when the failure is not the network", () => {
    spawnSync.mockReturnValue({
      status: 1,
      stdout: "",
      stderr:
        "npm error code ETARGET\nnpm error notarget No matching version\nnpm error A complete log of this run can be found in: /x",
    });
    expect(generateNpmLockfile(dir()).reason).toBe(
      "npm error code ETARGET npm error notarget No matching version",
    );
    expect(spawnSync).toHaveBeenCalledTimes(1);
  });
});

describe("servicesMissingNpmLockfile", () => {
  function service(config: Record<string, unknown>, files: string[]): DiscoveredResource {
    const root = join(dir(), "web");
    mkdirSync(root);
    for (const file of files) writeFileSync(join(root, file), "{}");
    return {
      name: "web",
      configPath: join(root, "service.json"),
      config,
    } as unknown as DiscoveredResource;
  }
  const NEXT = { appType: "frontend", framework: "next" };

  it("names a Next.js service without a lockfile", () => {
    const web = service(NEXT, ["package.json"]);
    expect(servicesMissingNpmLockfile([web]).map(({ name }) => name)).toEqual(["web"]);
  });

  it.each([
    ["has its lockfile", NEXT, ["package.json", "package-lock.json"]],
    ["brings its own Dockerfile", { ...NEXT, dockerfile: "Dockerfile" }, ["package.json"]],
    ["is not Next.js", { appType: "frontend", framework: "react" }, ["package.json"]],
  ])("leaves out a service that %s", (_case, config, files) => {
    expect(servicesMissingNpmLockfile([service(config, files)])).toEqual([]);
  });
});
