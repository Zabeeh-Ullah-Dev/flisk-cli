import type { ImportPlannedWrite } from "./plan.js";
/**
 * A Compose `ports:` entry whose host side or container side is a range (#156): the importer
 * drops the range and writes a bare `extraPorts` entry for the first port instead, so
 * `"3000-3002:80"` becomes `127.0.0.1:80:80` with no skip line. The importer lives in its own
 * repo (flisk-import), so this module finds the ranges in the Compose file itself and lets
 * `flisk import` name them (summary.ts) and remove the rewritten mapping (run.ts).
 */
export interface ComposePortRange {
    service: string;
    /** The entry as written, protocol suffix included when present. */
    raw: string;
    /** The host address, or null when the entry names no host IP. */
    hostIp: string | null;
    /** The first host port of the range. */
    hostFirst: number;
    /** The first container port of the range, or of the single container port. */
    containerFirst: number;
    protocol: string;
}
/** One short-syntax `ports:` entry, range or not, as the Compose file wrote it. */
interface ComposePortEntry {
    raw: string;
    hostIp: string | null;
    /** The host side as written (a port, a range, or a `${...}` template); null for a bare container port. */
    hostText: string | null;
    /** A single literal host port; null for a range, a variable, or a bare container port. */
    hostPort: number | null;
    hostRangeFirst: number | null;
    /** The first container port; null when the container side is a variable. */
    containerFirst: number | null;
    protocol: string;
    isRange: boolean;
}
/** The `ports:` entries of one Compose service. */
interface ComposeServicePorts {
    service: string;
    entries: ComposePortEntry[];
}
/**
 * Reads the short-syntax `ports:` entries of every service in a Compose file, line by line like
 * `customNetworkNames` in summary.ts: a service ends at the next key at its indent or above, and
 * a `ports:` list ends at the next key above its items. YAML anchors are resolved (an alias reads
 * as the anchored value); long-syntax entries and `ports:` outside a service block are ignored.
 */
export declare function parseComposeServicePorts(composeText: string): ComposeServicePorts[];
/** The port-range entries of a Compose file, in file order. */
export declare function parseComposePortRanges(composeText: string): ComposePortRange[];
export type ReadComposeFile = (path: string) => string | null;
/** One service the importer planned, with the service.json it wrote or keeps. */
export interface PlannedServiceWrite {
    name: string;
    /** The write path, plus the plan's action when known (`exists-kept` is never repaired). */
    write?: {
        path: string;
        action?: ImportPlannedWrite["action"];
    };
}
/**
 * Removes the `extraPorts` entries the importer synthesized from a Compose port range: for each
 * range mapping, an entry for its container port that no non-range mapping to that port explains
 * is the rewritten mapping, so it goes (and the key goes when the list empties). The service's
 * `port` stays: it is the container port, routed, not published on 127.0.0.1. A service the plan
 * renamed is matched by its normalized name; one that cannot be matched, whose file the importer
 * kept (`exists-kept`), or whose manifest cannot be read, is left alone. Best effort throughout: a failure leaves the file as the importer
 * wrote it. Returns the paths that changed.
 */
export declare function syncImportedPortRanges(services: PlannedServiceWrite[], dir: string, files: string[], options?: {
    readFile?: ReadComposeFile;
    writeFile?: (path: string, content: string) => void;
}): string[];
export {};
