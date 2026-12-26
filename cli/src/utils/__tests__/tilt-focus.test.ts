// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { makeResource } from "../../test-support/index.js";
import { focusedServices, parseTiltFocus, servicesLeftOut } from "../tilt-focus.js";

const tiltfiles = (...args: string[]) =>
  JSON.stringify({ items: [{ metadata: { name: "(Tiltfile)" }, spec: { args } }] });

const resources = [
  { ...makeResource("web", "frontend", { dependsOn: ["api"] }), stack: "main" },
  { ...makeResource("api", "backend"), stack: "main" },
  { ...makeResource("orders", "backend"), stack: "shop" },
];

describe("what the running stack was asked to start (#982)", () => {
  it("reads the services and stacks from Tilt's arguments", () => {
    expect(parseTiltFocus(tiltfiles("--focus=web,orders", "web"))).toEqual(["web", "orders"]);
  });

  it.each([
    ["no focus", tiltfiles()],
    ["an empty focus", tiltfiles("--focus=")],
    ["no arguments", JSON.stringify({ items: [{ metadata: { name: "(Tiltfile)" }, spec: {} }] })],
    ["no JSON", "Error: no Tilt"],
    ["no answer", null],
  ])("is not limited with %s", (_name, answer) => {
    expect(parseTiltFocus(answer)).toBeNull();
  });

  it("covers the named services and stacks, and what they depend on", () => {
    expect([...focusedServices(["web"], resources)]).toEqual(["web", "api"]);
    expect([...focusedServices(["shop"], resources)]).toEqual(["orders"]);
  });

  it("leaves out only services that Tilt keeps Disabled and nobody asked for", () => {
    const disabled = (...names: string[]) =>
      JSON.stringify({
        items: names.map((name) => ({
          metadata: { name },
          status: { disableStatus: { state: "Disabled" } },
        })),
      });
    expect([...servicesLeftOut(disabled("orders", "orders-done"), ["web"], resources)]).toEqual([
      "orders",
    ]);
    // `api` is needed by `web`, so a Disabled one is a problem and not a choice.
    expect([...servicesLeftOut(disabled("api"), ["web"], resources)]).toEqual([]);
    expect([...servicesLeftOut(disabled("orders"), null, resources)]).toEqual([]);
  });
});
