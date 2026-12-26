// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

interface Schema {
  type?: string | string[];
  properties?: Record<string, Schema>;
  items?: Schema;
  required?: string[];
}

function typeOf(value: unknown): string {
  if (value === null) return "null";
  return Array.isArray(value) ? "array" : typeof value;
}

/** Where `value` breaks `schema`, for the JSON Schema keywords the MCP output schemas use. Empty means it fits. */
export function schemaMismatches(schema: Schema, value: unknown, at = "$"): string[] {
  const types = schema.type === undefined ? [] : [schema.type].flat();
  const actual = typeOf(value);
  if (types.length > 0 && !types.includes(actual)) {
    return [`${at} is ${actual}, not ${types.join(" or ")}`];
  }
  if (Array.isArray(value)) {
    const { items } = schema;
    return items ? value.flatMap((item, i) => schemaMismatches(items, item, `${at}[${i}]`)) : [];
  }
  if (actual !== "object") return [];
  const record = value as Record<string, unknown>;
  return [
    ...(schema.required ?? [])
      .filter((key) => !(key in record))
      .map((key) => `${at}.${key} is missing`),
    ...Object.entries(schema.properties ?? {})
      .filter(([key]) => record[key] !== undefined)
      .flatMap(([key, property]) => schemaMismatches(property, record[key], `${at}.${key}`)),
  ];
}
