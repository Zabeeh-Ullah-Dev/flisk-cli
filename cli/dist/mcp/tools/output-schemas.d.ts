/**
 * The `outputSchema` of each MCP tool (#302): the envelope every tool returns, with the top-level fields of its `data`.
 * A client may refuse a result that does not match, so a field is never required (many appear only in some runs), other
 * fields are allowed, and what a list item holds is said in words. docs/reference/machine-readable-cli.md has the details.
 */
type JsonSchema = Record<string, unknown>;
export declare const TOOL_OUTPUT_SCHEMAS: Readonly<Record<string, JsonSchema>>;
export {};
