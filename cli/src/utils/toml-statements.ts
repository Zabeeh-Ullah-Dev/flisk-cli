// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

/**
 * One `[table]` header or `key = value` pair of a TOML file. This is not a TOML parser: it finds where each statement
 * starts and ends and which key it sets, so a config file can be edited in place without touching the rest of it.
 */
export interface TomlStatement {
  kind: "header" | "array-header" | "pair";
  /** The full key: for a pair, the path of its table and its own key. */
  path: string[];
  /** The path of the table the statement is in; for a header, its own path. */
  table: string[];
  /** The value without comments and layout, with every one-line string in double quotes; "" for a header. */
  value: string;
  /** Offsets of the statement's lines: from the start of its first line to just after its last line break. */
  start: number;
  end: number;
}

const BLANK = /[ \t\r]*/y;
const BARE_KEY = /[A-Za-z0-9_-]+/y;
const BASIC_STRING = /"(?:[^"\\\n]|\\.)*"/y;
const LITERAL_STRING = /'[^'\n]*'/y;
const MULTILINE_STRING = /"""(?:[^\\]|\\[\s\S])*?"{3,5}|'''[\s\S]*?'{3,5}/y;
const COMMENT = /#[^\n]*/y;
const PLAIN = /[^\s#"'[\]{},]+/y;

/** Splits a TOML file into its statements, or returns null when it is not valid TOML. */
export function tomlStatements(text: string): TomlStatement[] | null {
  let pos = 0;
  const take = (pattern: RegExp): string | null => {
    pattern.lastIndex = pos;
    const match = pattern.exec(text);
    if (!match) return null;
    pos = pattern.lastIndex;
    return match[0];
  };
  const takeString = (): string | null => {
    const literal = take(LITERAL_STRING);
    if (literal !== null) return literal.slice(1, -1);
    const basic = take(BASIC_STRING);
    if (basic === null) return null;
    try {
      return JSON.parse(basic) as string;
    } catch {
      return basic.slice(1, -1); // An escape that only TOML has, such as \U0001F600: keep it as written.
    }
  };
  const takeKey = (): string[] | null => {
    const path: string[] = [];
    for (;;) {
      take(BLANK);
      const part = take(BARE_KEY) ?? takeString();
      if (part === null) return null;
      path.push(part);
      take(BLANK);
      if (text[pos] !== ".") return path;
      pos += 1;
    }
  };
  const takeValue = (): string | null => {
    const tokens: string[] = [];
    let depth = 0;
    while (pos < text.length) {
      take(BLANK);
      take(COMMENT);
      const char = text[pos];
      if (char === undefined) break;
      if (char === "\n") {
        if (depth === 0) break;
        pos += 1;
        continue;
      }
      const multiline = take(MULTILINE_STRING);
      const string = multiline === null ? takeString() : null;
      if (multiline !== null) tokens.push(multiline);
      else if (string !== null) tokens.push(JSON.stringify(string));
      else if ("[]{},".includes(char)) {
        if (char === "[" || char === "{") depth += 1;
        if (char === "]" || char === "}") {
          depth -= 1;
          if (tokens.at(-1) === ",") tokens.pop();
        }
        if (depth < 0) return null;
        tokens.push(char);
        pos += 1;
      } else {
        const plain = take(PLAIN);
        if (plain === null) return null;
        tokens.push(plain);
      }
    }
    return depth === 0 && tokens.length > 0 ? tokens.join("") : null;
  };

  const statements: TomlStatement[] = [];
  let table: string[] = [];
  while (pos < text.length) {
    const start = pos;
    take(BLANK);
    if (text[pos] === "\n" || text[pos] === "#" || pos >= text.length) {
      take(COMMENT);
      pos += 1;
      continue;
    }
    let statement: Omit<TomlStatement, "start" | "end">;
    if (text[pos] === "[") {
      const isArray = text[pos + 1] === "[";
      const close = isArray ? "]]" : "]";
      pos += close.length;
      const path = takeKey();
      if (!path || !text.startsWith(close, pos)) return null;
      pos += close.length;
      table = path;
      statement = { kind: isArray ? "array-header" : "header", path, table, value: "" };
    } else {
      const key = takeKey();
      if (!key || text[pos] !== "=") return null;
      pos += 1;
      const value = takeValue();
      if (value === null) return null;
      statement = { kind: "pair", path: [...table, ...key], table, value };
    }
    take(BLANK);
    take(COMMENT);
    if (pos < text.length && text[pos] !== "\n") return null;
    pos = Math.min(pos + 1, text.length);
    statements.push({ ...statement, start, end: pos });
  }
  return statements;
}
