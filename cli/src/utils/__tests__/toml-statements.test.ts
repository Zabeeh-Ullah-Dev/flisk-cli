// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { tomlStatements } from "../toml-statements.js";

const settings = (text: string) =>
  tomlStatements(text)?.map((s) => `${s.kind} ${s.path.join("/")} ${s.value}`.trim());

describe("tomlStatements", () => {
  it("reads headers, dotted and quoted keys with their table", () => {
    expect(
      settings(
        [
          "model = 'x' # comment",
          '"a b".c = 1',
          "",
          "[ mcp_servers . 'flisk' ] # note",
          "env = { A = \"1\", B = '2' }",
          "[[jobs]]",
          "at = 1979-05-27T07:32:00Z",
        ].join("\r\n"),
      ),
    ).toEqual([
      'pair model "x"',
      "pair a b/c 1",
      "header mcp_servers/flisk",
      'pair mcp_servers/flisk/env {A="1",B="2"}',
      "array-header jobs",
      "pair jobs/at 1979-05-27T07:32:00Z",
    ]);
  });

  it("is not misled by brackets and headers inside strings and arrays", () => {
    const text = [
      "args = [",
      '  ["a"], # ]',
      "  [ 'b' ],",
      "]",
      'note = """',
      "[mcp_servers.flisk]",
      '"""',
      "raw = '''",
      "[x]'''",
      "[real]",
    ].join("\n");
    expect(settings(text)).toEqual([
      'pair args [["a"],["b"]]',
      'pair note """\n[mcp_servers.flisk]\n"""',
      "pair raw '''\n[x]'''",
      "header real",
    ]);
  });

  it("gives offsets that cover whole lines", () => {
    const text = "# top\na = 1\n[t]\nb = 2";
    expect(tomlStatements(text)?.map((s) => text.slice(s.start, s.end))).toEqual([
      "a = 1\n",
      "[t]\n",
      "b = 2",
    ]);
  });

  it("keeps an escape that only TOML has", () => {
    expect(settings('a = "\\U0001F600"')).toEqual(['pair a "\\\\U0001F600"']);
  });

  it.each(["a", "a =", "= 1", "[a", "[a] b", "a = [1", "a = 1]", 'a = "x', "[]", "a. = 1"])(
    "returns null for %j",
    (text) => {
      expect(tomlStatements(text)).toBeNull();
    },
  );

  it("returns no statements for an empty file", () => {
    expect(tomlStatements("\n# only a comment")).toEqual([]);
  });
});
