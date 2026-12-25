import type { DiscoveredResource } from "../types/index.js";
import { type ReadinessProbe } from "./service-manifest-health.js";
/**
 * Containers in a local-process run (mixed runtime). A project whose app runs as local processes often keeps its database and
 * cache in Docker: Postgres and Redis from a Compose file, the API and the website with `npm run dev`. A service with an `image`
 * and no `command` joins such a run: `flisk up` starts it with `docker run` next to the local processes, in `dependsOn` order,
 * with no Tilt, no Traefik and no generated files. The supervisor treats the `docker run` line like any other command, so logs,
 * readiness, restarts and `flisk down` work the same way.
 *
 * The container is published on 127.0.0.1 at `port`, plus each `extraPorts` entry, so the local processes reach it at
 * localhost. `port` is also the port the container listens on, except for a tool from the catalog: its image always listens on
 * the catalog's port, so two MySQL servers run side by side with a different `port` each (#526, #527). A dependent never reaches it by service name: there is no shared Docker network.
 */
/**
 * Label on every container a mixed run starts, so `flisk down` finds them even when the supervisor was killed. The same
 * label is put on named volumes Docker creates for those containers; Docker does not relabel a volume that already
 * exists, so a shared or pre-existing volume never becomes one Flisk may claim.
 */
export declare const NATIVE_CONTAINER_LABEL = "sh.flisk.native-root";
/** True for a service a mixed run starts as a container: a ready-made `image`, no `command`, nothing to build. */
export declare function isNativeContainerService(resource: DiscoveredResource): boolean;
/**
 * A container in a local-process run that answers no HTTP: no HTTP health path (none declared, or the health check is disabled
 * or a command or port probe). Its address is `localhost:<port>`, not a web link. A `webUi: true` container is always HTTP.
 * Shared by the run plan (`url`) and `flisk status` / `flisk networks`, so every surface prints the same address.
 */
export declare function isNonHttpNativeContainer(resource: DiscoveredResource): boolean;
/**
 * The port the service listens on inside its container. A catalog tool listens on the catalog's port whatever `port` says
 * (#527), unless its own command, entrypoint or settings name the changed port (`redis-server --port 6380`).
 */
export declare function nativeContainerPort(config: Record<string, unknown>): number | undefined;
/** Where each published TCP port of a container is on this computer: container port to host port. */
export declare function publishedHostPorts(config: Record<string, unknown>): Map<number, number>;
/** The readiness probe seen from this computer: a container's port probe is opened on the published port. */
export declare function nativeReadinessProbe(config: Record<string, unknown>, isContainer: boolean): ReadinessProbe | undefined;
/**
 * A catalog tool's `provides` as a local process needs it. The manifest names the tool by its name on the Docker network
 * (`mysql://root:flisk@mysql:3306/app`), which a process on this computer cannot look up, so the name becomes 127.0.0.1 and the
 * port becomes the published one. Anything else in the value stays as written.
 */
export declare function localProvides(resource: DiscoveredResource): Record<string, string>;
/** The container name for a service: one per project and service, so a second `flisk up` replaces the first. */
export declare function nativeContainerName(projectName: string, service: string): string;
/** Quotes one word for /bin/sh. */
export declare function shellQuote(word: string): string;
export declare function dockerRunArgs(resource: DiscoveredResource, options: {
    projectName: string;
    projectRoot: string;
    envKeys: readonly string[];
    envVars?: Readonly<Record<string, string | undefined>>;
    /** Receives each `${VAR}` that resolved to nothing and had no default, so `flisk up` can warn about it. */
    onMissing?: (name: string) => void;
}): {
    args: string[];
    errors: string[];
};
/**
 * The shell line the supervisor runs for a container service. A container left by a run that was killed is removed first, and
 * `exec` makes `docker run` the process the supervisor signals: it passes SIGTERM to the container and `--rm` removes it.
 */
export declare function dockerRunLine(args: readonly string[], containerName: string, platform?: NodeJS.Platform): string;
/** True when the Docker daemon answers. */
export declare function isDockerRunning(): boolean;
/** Removes every container a mixed run of this project started. Used by `flisk down` after the supervisor is gone. */
export declare function removeNativeContainers(projectRoot: string): string[];
