// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import { pageLogLines } from "../log-page.js";

const line = (seq: number, text: string, resource = "api") => ({
  seq,
  text,
  resource,
  time: null,
  level: null,
  source: null,
});
const base = { tail: 1, context: 0 };

describe("pageLogLines", () => {
  it("does not repeat or skip context between pages of matches", () => {
    const lines = [line(1, "ERR a"), line(2, "x"), line(3, "ERR b"), line(4, "y")];
    const first = pageLogLines(lines, { tail: 1, context: 2, after: 0, grep: /ERR/ });
    expect(first.lines.map((l) => l.seq)).toEqual([1, 2]);
    expect(first.nextCursor).toBe(2);
    const second = pageLogLines(lines, {
      tail: 1,
      context: 2,
      after: first.nextCursor,
      grep: /ERR/,
    });
    expect(second.lines.map((l) => l.seq)).toEqual([3, 4]);
    expect(second.nextCursor).toBe(4);
  });

  it("returns every match of one entry together, because a cursor cannot point inside it", () => {
    const lines = [line(1, "ERR a\nERR b\nERR c"), line(2, "ERR d")];
    const page = pageLogLines(lines, { ...base, after: 0, grep: /ERR/ });
    expect(page.lines.map((l) => l.text)).toEqual(["ERR a", "ERR b", "ERR c"]);
    expect(page.nextCursor).toBe(1);
  });

  it("moves past lines that do not match, and reports matches cut by tail", () => {
    const lines = [line(1, "ERR a"), line(2, "ERR b"), line(3, "z")];
    expect(pageLogLines(lines, { ...base, after: 2, grep: /ERR/ })).toEqual({
      lines: [],
      nextCursor: 3,
      truncated: false,
    });
    expect(pageLogLines(lines, { ...base, grep: /ERR/ })).toMatchObject({
      lines: [{ seq: 2, match: true }],
      truncated: true,
    });
    expect(pageLogLines(lines, { ...base, tail: 2, grep: /ERR/ }).truncated).toBe(false);
  });

  it("searches redacted text, so a secret cannot be found", () => {
    const page = pageLogLines([line(1, "token hunter2")], {
      ...base,
      grep: /hunter2/,
      redact: (window) => window.map((l) => ({ ...l, text: l.text.replace("hunter2", "***") })),
    });
    expect(page.lines).toEqual([]);
  });
});
