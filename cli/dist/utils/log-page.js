// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { applyLogCursor } from "./log-cursors.js";
import { selectLogContent } from "./tilt-logs.js";
/**
 * The page of `lines` that `flisk logs` reports, for local processes and Tilt alike. Without `after` it is the newest `tail`
 * lines. With `after` it is the oldest unread ones, and `nextCursor` never passes a line or match that was left out.
 */
export function pageLogLines(lines, { tail, after, grep, context, redact = (window) => window }) {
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
