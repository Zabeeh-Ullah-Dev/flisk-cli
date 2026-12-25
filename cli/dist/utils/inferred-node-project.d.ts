import type { DiscoveredResource } from "../types/index.js";
interface InferredNodeProject {
    kind: "service";
    service: DiscoveredResource;
    command: string;
    script: string;
}
/** Infer a Node project from package.json when no Flisk project exists. Returns null if not applicable. */
export declare function inferNodeProject(cwd: string): InferredNodeProject | null;
/** How a Node folder starts: its `dev` script, else `start`, run with the package manager of its lockfile. */
export interface NodeStartScript {
    command: string;
    /** The port written in the script (`--port 5000`), when there is one. */
    port: number | undefined;
    scriptKey: "dev" | "start";
}
/** {@link nodeStartScript} of the package.json in `cwd`; null when there is no readable package.json or no such script. */
export declare function readNodeStartScript(cwd: string): NodeStartScript | null;
/** The home-based state root for an inferred project. */
export declare function inferredStateRoot(cwd: string): string;
export {};
