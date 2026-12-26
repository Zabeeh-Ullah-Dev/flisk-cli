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
/** Splits a TOML file into its statements, or returns null when it is not valid TOML. */
export declare function tomlStatements(text: string): TomlStatement[] | null;
