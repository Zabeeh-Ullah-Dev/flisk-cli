// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it, vi } from "vitest";
import { APPROVE_URL, deployWithShip, SignInEndedError } from "../ship-deploy.js";

type Answer = { status?: number; body?: unknown; isError?: boolean } | "offline";
const data = (value: unknown): Answer => ({
  body: { result: { untrusted: true, source: "ship", data: value } },
});
const refused = (error: string, message?: string): Answer => ({
  body: { error, message },
  isError: true,
});
const PENDING: Answer = { body: { pending: { id: "p1" } } };
const shop = (deployment: string | null, status: string | null = "live") => ({
  id: "1",
  repo: "Octo/Shop",
  status,
  url: null,
  deployment,
});
const LIVE = data({ status: "live", url: "https://shop.flisk.sh" });

const outcome = (status: string, reason?: string): Answer => ({ body: { status, reason } });
const DONE = outcome("done");

/** Answers each action from its own list; the last answer repeats. */
function gateway(answers: Record<string, Answer[]>) {
  const calls: { action: string; args: unknown }[] = [];
  const fetchFn = vi.fn(async (url: unknown, init?: RequestInit) => {
    const asked = /\/agent\/pending\/(.+)$/.exec(String(url))?.[1];
    const { action, args } = asked
      ? { action: "outcome", args: asked }
      : JSON.parse(String(init?.body)).params.arguments;
    calls.push({ action, args });
    const list = answers[action] ?? [];
    const answer = list.length > 1 ? list.shift() : list[0];
    if (!answer || answer === "offline") throw new TypeError("fetch failed");
    if (asked) return Response.json(answer.body, { status: answer.status ?? 200 });
    return Response.json(
      {
        jsonrpc: "2.0",
        id: 1,
        result: {
          content: [{ type: "text", text: JSON.stringify(answer.body) }],
          isError: answer.isError ?? false,
        },
      },
      { status: answer.status ?? 200 },
    );
  });
  const waits: number[] = [];
  const onApprovalNeeded = vi.fn(async () => {});
  const onStarted = vi.fn();
  const deploy = () =>
    deployWithShip({
      repository: "octo/shop",
      accessToken: "fat_secret",
      fetch: fetchFn as unknown as typeof fetch,
      wait: async (milliseconds) => {
        waits.push(milliseconds);
      },
      onApprovalNeeded,
      onStarted,
    });
  return { deploy, calls, waits, onApprovalNeeded, onStarted, fetchFn };
}

describe("deployWithShip", () => {
  it("waits for the yes, then for the address", async () => {
    const world = gateway({
      projects: [data([shop("old")]), data([shop("new", "queued")])],
      deploy: [PENDING],
      outcome: [outcome("waiting"), DONE],
      deployment: [data({ status: "running" }), LIVE],
    });
    expect(await world.deploy()).toEqual({ id: "new", url: "https://shop.flisk.sh/" });
    expect(world.onApprovalNeeded).toHaveBeenCalledExactlyOnceWith(APPROVE_URL);
    expect(world.onStarted).toHaveBeenCalledOnce();
    expect(world.calls.find(({ action }) => action === "deploy")?.args).toEqual({
      repo: "octo/shop",
    });
    expect(world.calls).toContainEqual({ action: "outcome", args: "p1" });
    expect(world.calls.at(-1)).toEqual({ action: "deployment", args: { id: "new" } });
    expect(world.waits).toEqual([10_000, 10_000, 10_000, 10_000]);
  });

  it("goes on after a few checks that got no answer", async () => {
    const world = gateway({
      projects: [data([]), refused("upstream", "ship answered 502"), data([shop("new")])],
      deploy: [PENDING],
      outcome: ["offline", DONE],
      deployment: ["offline", LIVE],
    });
    expect(await world.deploy()).toMatchObject({ id: "new" });
  });

  it("gives up when no check gets an answer", async () => {
    const world = gateway({ projects: [data([])], deploy: [PENDING], outcome: ["offline"] });
    await expect(world.deploy()).rejects.toMatchObject({ code: "SHIP_UNREACHABLE" });
    expect(world.waits).toHaveLength(4);
  });

  it("says that the deploy may still go on when only the check was refused", async () => {
    const world = gateway({
      projects: [data([]), data([shop("new")])],
      deploy: [PENDING],
      outcome: [DONE],
      deployment: [refused("daily_limit")],
    });
    await expect(world.deploy()).rejects.toMatchObject({
      code: "SHIP_BUSY",
      message: expect.stringContaining("may still go on"),
    });
  });

  it("does not ask for a second sign-in once the deploy was asked for", async () => {
    const world = gateway({
      projects: [data([])],
      deploy: [PENDING],
      outcome: [{ status: 401, body: {} }],
    });
    const failure = await world.deploy().catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "SIGN_IN_ENDED" });
    expect(failure).not.toBeInstanceOf(SignInEndedError);
  });

  it("asks for nothing while another deploy is running", async () => {
    const world = gateway({ projects: [data([shop("old", "running")])] });
    await expect(world.deploy()).rejects.toMatchObject({ code: "DEPLOY_RUNNING" });
    expect(world.calls).toHaveLength(1);
  });

  it.each<[string, Answer]>([
    ["the gateway dropped the request", outcome("expired")],
    ["it still waits after 10 minutes", outcome("waiting")],
  ])("stops when nobody approved it: %s", async (_why, answer) => {
    const world = gateway({
      projects: [data([shop("old")])],
      deploy: [PENDING],
      outcome: [answer],
    });
    await expect(world.deploy()).rejects.toMatchObject({ code: "NOT_APPROVED" });
    expect(world.onStarted).not.toHaveBeenCalled();
  });

  it.each<[string, Answer, { code: string; message: unknown }]>([
    [
      "the person refused it",
      outcome("refused"),
      { code: "DEPLOY_REFUSED", message: "You refused the deploy. Nothing was deployed." },
    ],
    [
      "the gateway says a word this version does not know",
      outcome("postponed"),
      { code: "SHIP_REFUSED", message: expect.stringContaining("does not understand") },
    ],
  ])("stops at once and claims no approval: %s", async (_why, answer, error) => {
    // A second look would find a deploy, so this fails if the command goes on.
    const world = gateway({
      projects: [data([shop("old")]), data([shop("new")])],
      deploy: [PENDING],
      outcome: [answer, DONE],
      deployment: [LIVE],
    });
    await expect(world.deploy()).rejects.toMatchObject(error);
    expect(world.onStarted).not.toHaveBeenCalled();
  });

  it("says at once why Ship refused an approved deploy", async () => {
    const world = gateway({
      projects: [data([shop(null, null)])],
      deploy: [PENDING],
      outcome: [outcome("failed", "on ship.flisk.si, connect\u001b[2J a free provider")],
    });
    await expect(world.deploy()).rejects.toMatchObject({
      code: "DEPLOY_NOT_STARTED",
      message:
        "You approved it, but the deploy did not start: on ship.flisk.si, connect a free provider",
    });
    expect(world.waits).toHaveLength(1);
  });

  it("follows a deploy that started although the gateway got no answer in time", async () => {
    const world = gateway({
      projects: [data([shop("old")]), data([shop("new", "running")])],
      deploy: [PENDING],
      outcome: [outcome("failed", "ship did not answer in time")],
      deployment: [LIVE],
    });
    expect(await world.deploy()).toMatchObject({ id: "new" });
  });

  it("never shows an earlier deploy, also with a second project of the same repository", async () => {
    const other = { ...shop("other"), id: "2" };
    const world = gateway({
      projects: [data([other, shop("old")]), data([other, shop("new", "queued")])],
      deploy: [PENDING],
      outcome: [DONE],
      deployment: [LIVE],
    });
    expect(await world.deploy()).toMatchObject({ id: "new" });
  });

  it.each<[string, Answer]>([
    ["is still running", outcome("running")],
    ["is done but not in the list", DONE],
  ])("does not say that nobody approved it when the request %s", async (_when, answer) => {
    const world = gateway({
      projects: [data([shop("old")])],
      deploy: [PENDING],
      outcome: [answer],
    });
    await expect(world.deploy()).rejects.toMatchObject({ code: "DEPLOY_TIMEOUT" });
  });

  it("stops when the gateway does not know the request", async () => {
    const world = gateway({
      projects: [data([])],
      deploy: [PENDING],
      outcome: [{ status: 404, body: { error: "not_found" } }],
    });
    await expect(world.deploy()).rejects.toMatchObject({
      code: "SHIP_REFUSED",
      message: expect.stringContaining("cannot find this request"),
    });
  });

  it("does not take a deploy that somebody else started for its own", async () => {
    const world = gateway({
      projects: [data([shop("old")]), data([shop("theirs", "running")])],
      deploy: [PENDING],
      outcome: [outcome("waiting")],
    });
    await expect(world.deploy()).rejects.toMatchObject({ code: "NOT_APPROVED" });
  });

  it("shows the reason and the last log lines of a failed deploy, without control characters", async () => {
    const log = `${Array.from({ length: 50 }, (_, line) => `line ${line}`).join("\n")}\n\u001b]0;x\u0007\u001b[31mnpm\r failed\n`;
    const world = gateway({
      projects: [data([]), data([shop("new")])],
      deploy: [PENDING],
      outcome: [DONE],
      deployment: [data({ status: "failed", reason: "build\u001b[2J failed", log })],
    });
    const failure = await world.deploy().catch((error: unknown) => error as Error);
    expect(failure).toMatchObject({ code: "DEPLOY_FAILED" });
    const { message } = failure as Error;
    expect(message).toMatch(/^The deploy failed: build failed\nline 31\n/);
    expect(message).toMatch(/npm {1,2}failed$/);
    expect(message).not.toMatch(/(?!\n)\p{Cc}/u);
  });

  it("removes colour codes that the gateway already broke", async () => {
    const world = gateway({
      projects: [data([]), data([shop("new")])],
      deploy: [PENDING],
      outcome: [DONE],
      deployment: [data({ status: "failed", log: " [31mnpm ERR! [0m took [5m] [1;32mok" })],
    });
    await expect(world.deploy()).rejects.toThrow("The deploy failed\nnpm ERR! took [5m]ok");
  });

  it.each<[string, Answer]>([
    ["DEPLOY_STOPPED", data({ status: "replaced" })],
    ["SHIP_FAILED", data({ status: "live", url: "javascript:alert(1)" })],
    ["DEPLOY_TIMEOUT", data({ status: "running" })],
  ])("ends with %s", async (code, deployment) => {
    const world = gateway({
      projects: [data([]), data([shop("new")])],
      deploy: [PENDING],
      outcome: [DONE],
      deployment: [deployment],
    });
    await expect(world.deploy()).rejects.toMatchObject({ code });
  });

  it.each<[string, Answer]>([
    ["SIGN_IN_ENDED", { status: 401, body: {} }],
    ["SHIP_NOT_ALLOWED", refused("not_ticked")],
    ["SHIP_BUSY", refused("daily_limit")],
    ["SHIP_UNREACHABLE", { status: 429, body: {} }],
    ["SHIP_UNREACHABLE", "offline"],
    ["SHIP_REFUSED", refused("args", "no")],
    ["SHIP_REFUSED", { body: "text" }],
  ])("stops with %s before asking for anything", async (code, projects) => {
    const world = gateway({ projects: [projects] });
    const failure = await world.deploy().catch((error: unknown) => error);
    expect(failure).toMatchObject({ code });
    expect(JSON.stringify(failure) + String(failure)).not.toContain("fat_secret");
    expect(world.calls).toHaveLength(1);
  });
});
