import { type CursorLine } from "./log-cursors.js";
export interface LogPageOptions<T> {
    /** The most lines to return; with `grep`, the most matching lines, not counting their context. */
    tail: number;
    after?: number | undefined;
    grep?: RegExp | undefined;
    context: number;
    /** Runs after lines are numbered and before `grep` sees them, so a secret can neither move a cursor nor be searched. */
    redact?: <L extends T & {
        seq: number;
    }>(lines: L[]) => L[];
}
export interface LogPage<T> {
    lines: Array<T & {
        seq: number;
        match?: boolean;
    }>;
    nextCursor: number;
    /** True when lines the caller may expect are missing: cut by `tail`, or already gone from the log at `after`. */
    truncated: boolean;
}
/**
 * The page of `lines` that `flisk logs` reports, for local processes and Tilt alike. Without `after` it is the newest `tail`
 * lines. With `after` it is the oldest unread ones, and `nextCursor` never passes a line or match that was left out.
 */
export declare function pageLogLines<T extends CursorLine>(lines: readonly T[], { tail, after, grep, context, redact }: LogPageOptions<T>): LogPage<T>;
