// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { applyLogCursor, type CursorLine } from "./log-cursors.js";
import { selectLogContent } from "./tilt-logs.js";

export interface LogPageOptions<T> {
  /** The most lines to return; with `grep`, the most matching lines, not counting their context. */
  tail: number;
  after?: number | undefined;
  grep?: RegExp | undefined;
  context: number;
  /** Runs after lines are numbered and before `grep` sees them, so a secret can neither move a cursor nor be searched. */
  redact?: <L extends T & { seq: number }>(lines: L[]) => L[];
}

export interface LogPage<T> {
  lines: Array<T & { seq: number; match?: boolean }>;
  nextCursor: number;
  /** True when lines the caller may expect are missing: cut by `tail`, or already gone from the log at `after`. */
  truncated: boolean;
}

/**
 * The page of `lines` that `flisk logs` reports, for local processes and Tilt alike. Without `after` it is the newest `tail`
 * lines. With `after` it is the oldest unread ones, and `nextCursor` never passes a line or match that was left out.
 */
export function pageLogLines<T extends CursorLine>(
  lines: readonly T[],
  { tail, after, grep, context, redact = (window) => window }: LogPageOptions<T>,
): LogPage<T> {
  if (!grep) {
    const page = applyLogCursor(after === undefined ? lines.slice(-tail) : lines, after, tail);
    return {
      lines: redact(page.lines),
      nextCursor: page.nextCursor,
      truncated: page.truncated || (after === undefined && lines.length > tail),
    };
  }
  const page = applyLogCursor(lines, after);
  const selection = selectLogContent(redact(page.lines), grep, {
    context,
    limit: tail,
    from: after === undefined ? "end" : "start",
  });
  const hasNextPage = after !== undefined && selection.hasOmitted;
  return {
    lines: selection.lines,
    nextCursor: hasNextPage ? (selection.lines.at(-1)?.seq ?? page.nextCursor) : page.nextCursor,
    truncated: page.truncated || (after === undefined && selection.hasOmitted),
  };
}
