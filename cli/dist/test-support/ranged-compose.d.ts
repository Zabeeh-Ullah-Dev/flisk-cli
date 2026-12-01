/** The Compose file from issue #156: three port-range forms plus the two the importer keeps. */
export declare const RANGED_COMPOSE: string;
/** The service.json files the pinned importer writes for RANGED_COMPOSE. */
export declare const RANGED_SERVICE_MANIFESTS: Record<string, Record<string, unknown>>;
/** Writes RANGED_SERVICE_MANIFESTS under `dir/services/probe/<service>/service.json`. */
export declare function writeRangedServiceManifests(dir: string): Record<string, string>;
