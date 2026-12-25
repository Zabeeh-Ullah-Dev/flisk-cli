import type { DiscoveredResource, ServiceRuntimeState } from "../types/index.js";
/** The services and stacks in Tilt's `--focus` argument. Null when the run was not limited, or the answer cannot be read. */
export declare function parseTiltFocus(tiltfilesJson: string | null): string[] | null;
/** True when Tilt keeps a resource Disabled. Without one nothing was left out, so nobody has to ask for the focus. */
export declare function hasDisabledResource(uiResourcesJson: string): boolean;
/** What the Tilt on `port` was asked to start, given its resources. */
export declare function readTiltFocus(port: number, uiResourcesJson: string): Promise<string[] | null>;
/** The services a focus covers: the ones it names, by name or by stack, and everything those depend on. */
export declare function focusedServices(focus: readonly string[], resources: readonly DiscoveredResource[]): Set<string>;
/** The services Tilt keeps Disabled because the run was not asked for them. Empty when the run was not limited. */
export declare function servicesLeftOut(uiResourcesJson: string, focus: readonly string[] | null, resources: readonly DiscoveredResource[]): Set<string>;
/** The state `flisk status` shows for a service in {@link servicesLeftOut}. */
export declare const LEFT_OUT_STATE: ServiceRuntimeState;
