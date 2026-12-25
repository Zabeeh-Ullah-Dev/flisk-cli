import { type NodeStartScript } from "./inferred-node-project.js";
/**
 * How `flisk resource <name> --register-existing` starts a folder that has no service.json yet. The folder holds the
 * user's own code, so registration writes service.json and nothing else (#320), and refuses what it cannot start.
 */
export declare function resolveAdoptedStart(options: {
    resourceName: string;
    resourceType: string;
    /** The folder relative to the project root, as shown to the user. */
    displayPath: string;
    fullPath: string;
    /** Whether the other services of the project run in Docker, which cannot be mixed with a local process. */
    isDockerProject: boolean;
    /** Whether the project already has a local process, so a service with a Dockerfile would not start beside it. */
    hasLocalServices: boolean;
    /** The given flags that only matter for a template (`--feature prisma`) and would be dropped without a word here. */
    templateFlags: readonly string[];
}): NodeStartScript;
/** The only file registration writes in the folder. */
export declare function createAdoptedServiceJson(options: {
    resourceName: string;
    resourceType: string;
    stackName: string;
    port: number;
    command: string;
    framework: string | undefined;
}): Record<string, unknown>;
