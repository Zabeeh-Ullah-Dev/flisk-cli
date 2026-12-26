// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { runChecks } from "../mcp-check/run.js";
import type {
  HttpRequest,
  HttpResponse,
  McpCheckReport,
  McpTransport,
  RpcResponse,
} from "../mcp-check/types.js";

const TARGET = "http://fake.test/mcp";

const NO_ANSWER: RpcResponse = { status: 0, message: null, error: "connect ECONNREFUSED" };

function ok(result: unknown): RpcResponse {
  return { status: 200, message: { jsonrpc: "2.0", id: 1, result } };
}

function rpcError(code: number, message: string): RpcResponse {
  return { status: 200, message: { jsonrpc: "2.0", id: 1, error: { code, message } } };
}

function httpResponse(status: number): HttpResponse {
  return { status, contentType: "", body: Buffer.alloc(0), sessionId: null };
}

interface Script {
  rpc: Record<string, RpcResponse>;
  http: (target: string, request: HttpRequest) => HttpResponse;
}

const ECHO_TOOL = {
  name: "echo",
  annotations: { readOnlyHint: true },
  inputSchema: { type: "object", properties: {} },
};

// A server that passes every check. Each test overrides only the answer it wants to break.
function healthy(overrides: Record<string, RpcResponse> = {}): Script {
  return {
    rpc: {
      initialize: ok({ serverInfo: { name: "fake" }, capabilities: { tools: {} } }),
      "tools/list": ok({ tools: [ECHO_TOOL] }),
      "tools/list (json-only)": ok({ tools: [ECHO_TOOL] }),
      "tools/call": ok({ content: [{ type: "text", text: "hi" }] }),
      "prompts/list": rpcError(-32601, "Method not found"),
      "no/such_method": rpcError(-32601, "Method not found"),
      ...overrides,
    },
    http: (_target, request) => httpResponse(request.method === "GET" ? 405 : 400),
  };
}

// A scripted transport: no socket, no retries, and a record of every call the driver makes.
function fake(script: Script): McpTransport & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async http(target, request = {}) {
      calls.push(`http:${request.method ?? "POST"}`);
      return script.http(target, request);
    },
    async rpc(method, _params, request = {}) {
      calls.push(`rpc:${method}`);
      const key =
        method === "tools/list" && request.accept === "application/json"
          ? "tools/list (json-only)"
          : method;
      return script.rpc[key] ?? NO_ANSWER;
    },
    async notify(method) {
      calls.push(`notify:${method}`);
    },
  };
}

function byName(report: McpCheckReport, name: string) {
  return report.checks.find((check) => check.check === name);
}

describe("runChecks", () => {
  it("passes every check against a healthy server and skips tools/call by default", async () => {
    const report = await runChecks(fake(healthy()), TARGET, { icon: false });
    expect(report.didPass).toBe(true);
    expect(report.failures).toBe(0);
    expect(report.serverName).toBe("fake");
    expect(byName(report, "readOnlyHint echo")?.didPass).toBe(true);
    expect(byName(report, "tools/call")?.isSkipped).toBe(true);
  });

  it("calls each tool once when asked to", async () => {
    const transport = fake(healthy());
    const report = await runChecks(transport, TARGET, { icon: false, call: true });
    expect(report.didPass).toBe(true);
    expect(byName(report, "tools/call echo")?.didPass).toBe(true);
    expect(transport.calls.filter((call) => call === "rpc:tools/call")).toHaveLength(1);
  });

  it("stops after initialize when nothing answers at the address", async () => {
    const transport = fake(healthy({ initialize: NO_ANSWER }));
    const report = await runChecks(transport, TARGET, { icon: false });
    expect(report.didPass).toBe(false);
    expect(report.failures).toBe(1);
    expect(report.serverName).toBeNull();
    expect(transport.calls).toEqual(["rpc:initialize"]);
  });

  it("fails tools/list when the server answers with an error status", async () => {
    const report = await runChecks(
      fake(healthy({ "tools/list": { status: 500, message: null } })),
      TARGET,
      { icon: false },
    );
    expect(byName(report, "tools/list")?.didPass).toBe(false);
    expect(report.failures).toBe(1);
  });

  it("fails a tool that is not annotated read-only", async () => {
    const unannotated = { name: "echo", inputSchema: { type: "object", properties: {} } };
    const report = await runChecks(
      fake(healthy({ "tools/list": ok({ tools: [unannotated] }) })),
      TARGET,
      { icon: false },
    );
    expect(byName(report, "readOnlyHint echo")?.didPass).toBe(false);
    expect(report.failures).toBe(1);
  });

  it("fails a sample call that comes back with isError", async () => {
    const report = await runChecks(
      fake(
        healthy({
          "tools/call": ok({ isError: true, content: [{ type: "text", text: "boom" }] }),
        }),
      ),
      TARGET,
      { icon: false, call: true },
    );
    expect(byName(report, "tools/call echo")?.didPass).toBe(false);
    expect(report.failures).toBe(1);
  });

  it("passes a call that returns an empty content list, and fails one with no content array", async () => {
    const empty = await runChecks(
      fake(
        healthy({
          "tools/call": ok({ content: [], structuredContent: { items: [] }, isError: false }),
        }),
      ),
      TARGET,
      { icon: false, call: true },
    );
    expect(byName(empty, "tools/call echo")?.didPass).toBe(true);

    const missing = await runChecks(
      fake(healthy({ "tools/call": ok({ isError: false }) })),
      TARGET,
      { icon: false, call: true },
    );
    const check = byName(missing, "tools/call echo");
    expect(check?.didPass).toBe(false);
    expect(check?.detail).toContain("no content array in the result");
  });

  // A tool that takes a required address gets `https://example.com`; a server may still reject it.
  const SITE_TOOL = {
    name: "check_site",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", format: "uri" } },
      required: ["url"],
    },
  };

  function siteServer(callAnswer: RpcResponse): Script {
    return healthy({
      "tools/list": ok({ tools: [SITE_TOOL] }),
      "tools/list (json-only)": ok({ tools: [SITE_TOOL] }),
      "tools/call": callAnswer,
    });
  }

  it("names a rejected generated sample instead of failing the server", async () => {
    const report = await runChecks(
      fake(
        siteServer(
          ok({
            isError: true,
            content: [
              { type: "text", text: "https://example.com is not a web address this tool accepts" },
            ],
          }),
        ),
      ),
      TARGET,
      { icon: false, call: true },
    );
    const call = byName(report, "tools/call check_site");
    expect(call?.isSkipped).toBe(true);
    expect(call?.detail).toContain("needs arguments");
    expect(call?.detail).toContain("https://example.com");
    expect(call?.detail).toContain("is not a web address this tool accepts");
    expect(report.didPass).toBe(true);
    expect(report.failures).toBe(0);
  });

  it.each([
    [
      "https://example.com is not a web address. Pass a domain or page address such as example.com or https://example.com/docs.",
      true,
    ],
    ["Invalid URL: https://example.com", true],
    ["missing required argument: url", true],
    ["Authentication required to fetch URL https://example.com", false],
    ["expected 1 row while reading https://example.com", false],
  ])("treats %j as a rejected sample: %s", async (text, rejected) => {
    const report = await runChecks(
      fake(siteServer(ok({ isError: true, content: [{ type: "text", text }] }))),
      TARGET,
      { icon: false, call: true },
    );
    expect(Boolean(byName(report, "tools/call check_site")?.isSkipped)).toBe(rejected);
    expect(report.didPass).toBe(rejected);
  });

  it("keeps an isError execution failure visible when the sample was valid", async () => {
    const report = await runChecks(
      fake(
        siteServer(
          ok({ isError: true, content: [{ type: "text", text: "database unavailable" }] }),
        ),
      ),
      TARGET,
      { icon: false, call: true },
    );
    const call = byName(report, "tools/call check_site");
    expect(call?.isSkipped).toBeFalsy();
    expect(call?.didPass).toBe(false);
    expect(report.didPass).toBe(false);
    expect(report.failures).toBe(1);
  });

  it("skips a tool that refuses the sample with invalid params", async () => {
    const report = await runChecks(
      fake(siteServer(rpcError(-32602, "url: must be a reachable address"))),
      TARGET,
      { icon: false, call: true },
    );
    const call = byName(report, "tools/call check_site");
    expect(call?.isSkipped).toBe(true);
    expect(call?.detail).toContain("must be a reachable address");
    expect(report.didPass).toBe(true);
  });

  it("still fails a non-parameter error from a tool that takes required arguments", async () => {
    const report = await runChecks(fake(siteServer(rpcError(-32603, "internal error"))), TARGET, {
      icon: false,
      call: true,
    });
    expect(byName(report, "tools/call check_site")?.didPass).toBe(false);
    expect(report.failures).toBe(1);
  });

  it.each([
    "connect ECONNREFUSED: connection refused",
    "database error: expected 1 row, got 0",
    "authentication required by upstream",
    "invalid database credentials",
  ])("keeps a server failure visible: %s", async (text) => {
    const report = await runChecks(
      fake(siteServer(ok({ isError: true, content: [{ type: "text", text }] }))),
      TARGET,
      { icon: false, call: true },
    );
    expect(byName(report, "tools/call check_site")?.didPass).toBe(false);
    expect(byName(report, "tools/call check_site")?.isSkipped).toBeUndefined();
  });
});

describe("lists with more than one page (#1374)", () => {
  /** Answers `method` page by page: `pages[cursor]` for a cursor, `pages.first` without one. */
  function paged(method: string, pages: Record<string, RpcResponse>, overrides = {}) {
    const transport = fake(healthy(overrides));
    const { rpc } = transport;
    let requests = 0;
    return Object.assign(transport, {
      requests: () => requests,
      async rpc(name: string, params?: unknown, request: HttpRequest = {}) {
        if (name !== method || request.accept) return rpc(name, params, request);
        requests += 1;
        const cursor = (params as { cursor?: string } | undefined)?.cursor;
        return pages[cursor ?? "first"] ?? pages.any ?? NO_ANSWER;
      },
    });
  }
  const writer = { ...ECHO_TOOL, name: "writer", annotations: { readOnlyHint: false } };

  it("checks the tools of every page", async () => {
    const transport = paged("tools/list", {
      first: ok({ tools: [ECHO_TOOL], nextCursor: "p2" }),
      p2: ok({ tools: [writer] }),
    });
    const report = await runChecks(transport, TARGET, { icon: false });
    expect(byName(report, "tools/list")?.didPass).toBe(true);
    expect(byName(report, "tools/list")?.detail).toContain("[echo, writer]");
    expect(byName(report, "readOnlyHint writer")?.didPass).toBe(false);
  });

  it("gets the prompts of every page", async () => {
    const transport = paged(
      "prompts/list",
      {
        first: ok({ prompts: [{ name: "one" }], nextCursor: "p2" }),
        p2: ok({ prompts: [{ name: "two" }] }),
      },
      {
        initialize: ok({ serverInfo: { name: "fake" }, capabilities: { tools: {}, prompts: {} } }),
        "prompts/get": ok({ messages: [{}] }),
      },
    );
    const report = await runChecks(transport, TARGET, { icon: false });
    expect(byName(report, "prompts/get two")?.didPass).toBe(true);
    expect(report.didPass).toBe(true);
  });

  it("fails undeclared prompts when their second page is refused", async () => {
    const transport = paged("prompts/list", {
      first: ok({ prompts: [{ name: "one" }], nextCursor: "p2" }),
      p2: rpcError(-32602, "bad cursor"),
    });
    const report = await runChecks(transport, TARGET, { icon: false });
    expect(byName(report, "prompts/list")?.didPass).toBe(false);
    expect(byName(report, "prompts/list")?.detail).toContain("did not declare prompts");
  });

  it("fails when a later page fails, a cursor repeats or the list never ends", async () => {
    const first = ok({ tools: [ECHO_TOOL], nextCursor: "p2" });
    const broken = paged("tools/list", { first, p2: rpcError(-32602, "bad cursor") });
    const brokenReport = await runChecks(broken, TARGET, { icon: false });
    expect(byName(brokenReport, "tools/list")?.didPass).toBe(false);
    expect(byName(brokenReport, "tools/list")?.detail).toContain("page 2 has no tools array");
    expect(byName(brokenReport, "readOnlyHint echo")?.didPass).toBe(true);

    const looping = paged("tools/list", { first, any: first });
    const loopingReport = await runChecks(looping, TARGET, { icon: false });
    expect(byName(loopingReport, "tools/list")?.didPass).toBe(false);
    expect(byName(loopingReport, "tools/list")?.detail).toContain("repeats an earlier nextCursor");
    expect(looping.requests()).toBe(2);

    const pages = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`c${i}`, ok({ tools: [], nextCursor: `c${i + 1}` })]),
    );
    const endless = paged("tools/list", { ...pages, first: pages.c0 });
    const endlessReport = await runChecks(endless, TARGET, { icon: false });
    expect(byName(endlessReport, "tools/list")?.didPass).toBe(false);
    expect(byName(endlessReport, "tools/list")?.detail).toContain("stopped after 20 pages");
    expect(endless.requests()).toBe(20);
  });
});
