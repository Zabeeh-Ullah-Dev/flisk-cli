// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createTempProject, runFlisk } from "../../test-support/index.js";
import { schemaMismatches } from "../../test-support/schema-mismatches.js";
import { createMcpServer } from "../server.js";
import { TOOL_OUTPUT_SCHEMAS } from "../tools/output-schemas.js";
import { createFliskTools, type RunFlisk } from "../tools.js";

const tools = createFliskTools();

/** Runs the real CLI for the tools that start one. */
const realFlisk: RunFlisk = async (args, options) => {
  const result = runFlisk(args, { cwd: options?.cwd ?? process.cwd() });
  return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr };
};

describe("MCP output schemas (#302)", () => {
  it("tools/list gives every tool a title and an output schema, and no schema is left over", async () => {
    const server = createMcpServer(tools, { name: "flisk", version: "0.0.0" });
    const reply = await server.handleLine('{"jsonrpc":"2.0","id":1,"method":"tools/list"}');
    const listed = JSON.parse(reply ?? "").result.tools as Array<Record<string, unknown>>;
    for (const tool of listed) {
      expect(tool.title, String(tool.name)).toBeTruthy();
      expect(tool.outputSchema, String(tool.name)).toMatchObject({ type: "object" });
    }
    expect(Object.keys(TOOL_OUTPUT_SCHEMAS).sort()).toEqual(tools.map(({ name }) => name).sort());
  });

  it.each([
    ["resource_list", {}],
    ["stack_list", {}],
    ["agent_list", {}],
    ["project_info", {}],
    ["project_templates", {}],
    ["network_list", {}],
    ["config_verify", {}],
    ["config_explain", { file: "services/main/api/service.json" }],
    ["config_regenerate", {}],
    ["runtime_check", {}],
    ["tool_add", { tool: "docker" }],
    ["tool_add", { tool: "angular" }],
    ["tool_add", { tool: "aws" }],
    ["resource_create", { name: "web", type: "frontend", stack: "main" }],
    ["stack_assign", { stack: "main", resources: ["loose"] }],
    ["stack_assign", { stack: "main", resources: ["nope"] }],
    ["resource_run", { resource: "nope", command: ["echo"], confirm: true }],
    ["agent_sessions", { resource: "nope" }],
  ])("%s %j returns what its schema says", async (name, args) => {
    const projectPath = createTempProject({
      stacks: { main: { api: { appType: "backend", schemaVersion: 1, port: 4000 } } },
      resources: { loose: { appType: "backend", schemaVersion: 1, port: 4001 } },
    });
    const tool = createFliskTools(realFlisk).find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`no tool ${name}`);
    const takesPath = "projectPath" in (tool.inputSchema.properties as object);
    const result = await tool.handler(takesPath ? { ...args, projectPath } : args);
    expect(schemaMismatches(tool.outputSchema ?? {}, result.data)).toEqual([]);
  });

  it("an answer that is no envelope still fits the schema", async () => {
    for (const stdout of ["", "{broken"]) {
      const silent = createFliskTools(async () => ({ exitCode: 1, stdout, stderr: "boom" }));
      const down = silent.find((tool) => tool.name === "down");
      const result = await down?.handler({});
      expect(result?.isError).toBe(true);
      expect(schemaMismatches(down?.outputSchema ?? {}, result?.data)).toEqual([]);
    }
  });

  it("finds a wrong type and a missing field", () => {
    const schema = TOOL_OUTPUT_SCHEMAS.stack_list ?? {};
    expect(schemaMismatches(schema, { schemaVersion: 1, data: { stacks: {} } })).toEqual([
      "$.errors is missing",
      "$.data.stacks is object, not array",
    ]);
  });
});
