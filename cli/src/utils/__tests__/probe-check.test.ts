// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it, vi } from "vitest";
import { createProbeCheck, waitForTiltResourcesReady } from "../up-readiness.js";

const NEVER_RAN = { ExitCode: 127, Output: "sh: curl: not found" };
const RAN = { ExitCode: 1, Output: "connection refused" };
const TIMED_OUT = { ExitCode: -1, Output: "Health check exceeded timeout (3s)" };

type Probe = typeof RAN;

/** A Docker with these containers. `probes` is read on every inspect, so a test can change it. */
function fakeDocker(containers: Array<{ id: string; service: string; probes: Probe[] }>) {
  const docker = vi.fn(async (args: string[]) =>
    args[0] === "ps"
      ? containers.map(({ id, service }) => `${id}\t${service}\n`).join("")
      : JSON.stringify(
          containers
            .filter(({ id }) => args.includes(id))
            .map(({ id, probes }) => ({
              Id: id,
              State: { Status: "running", Health: { FailingStreak: probes.length, Log: probes } },
            })),
        ),
  );
  const inspects = () => docker.mock.calls.filter(([args]) => args[0] === "inspect");
  return { docker, inspects };
}

describe("createProbeCheck (#869)", () => {
  it("asks Docker twice for any number of services, and once about a container whose probe ran", async () => {
    const a = { id: "a1", service: "a", probes: [NEVER_RAN] };
    const { docker, inspects } = fakeDocker([
      a,
      { id: "b1", service: "b", probes: [RAN] },
      { id: "c1", service: "c", probes: [NEVER_RAN, NEVER_RAN] },
    ]);
    const check = createProbeCheck(docker);

    expect([...(await check(["a", "b", "c"]))]).toEqual(["a", "c"]);
    expect(docker).toHaveBeenCalledTimes(2);

    // The command appeared in a, so its failure counts from now on.
    a.probes = [NEVER_RAN, RAN];
    expect([...(await check(["a", "b", "c"]))]).toEqual(["c"]);
    expect(docker).toHaveBeenCalledTimes(4);
    expect(inspects().map(([args]) => args)).toEqual([
      ["inspect", "a1", "b1", "c1"],
      ["inspect", "a1", "c1"],
    ]);
  });

  it("asks nothing when no service is unhealthy", async () => {
    const { docker } = fakeDocker([]);
    expect((await createProbeCheck(docker)([])).size).toBe(0);
    expect(docker).not.toHaveBeenCalled();
  });

  it("asks again while the log proves nothing, and about a new container", async () => {
    const api = { id: "a1", service: "api", probes: [TIMED_OUT] };
    const { docker, inspects } = fakeDocker([api]);
    const check = createProbeCheck(docker);

    expect((await check(["api"])).size).toBe(0);
    api.probes = [NEVER_RAN];
    expect([...(await check(["api"]))]).toEqual(["api"]);

    api.id = "a2";
    api.probes = [RAN];
    expect((await check(["api"])).size).toBe(0);
    expect(inspects()).toHaveLength(3);
  });

  it("says no when a service has two containers, or Docker does not answer", async () => {
    const { docker } = fakeDocker([
      { id: "a1", service: "api", probes: [NEVER_RAN] },
      { id: "a2", service: "api", probes: [NEVER_RAN] },
    ]);
    expect((await createProbeCheck(docker)(["api"])).size).toBe(0);
    expect((await createProbeCheck(async () => "")(["api"])).size).toBe(0);
  });

  it("gives the wait its answer about the unhealthy services only", async () => {
    const item = (name: string, healthStatus: string) => ({
      metadata: { name },
      status: {
        updateStatus: "ok",
        runtimeStatus: "ok",
        composeResourceInfo: { healthStatus },
      },
    });
    const checkProbes = vi.fn(async () => new Set(["sidecar"]));
    const result = await waitForTiltResourcesReady(10350, {
      fetchJson: async () =>
        JSON.stringify({ items: [item("api", "healthy"), item("sidecar", "unhealthy")] }),
      deferred: new Set(),
      disabledHealth: new Set(),
      optionalHealth: new Set(),
      checkProbes,
    });
    expect(result.ready).toBe(true);
    expect(checkProbes).toHaveBeenCalledWith(["sidecar"]);
  });
});
