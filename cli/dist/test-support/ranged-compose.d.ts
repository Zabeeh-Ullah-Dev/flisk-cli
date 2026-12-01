/** The Compose file from issue #156: three port-range forms plus the two the importer keeps. */
export declare const RANGED_COMPOSE: string;
/** The service.json files the pinned importer writes for RANGED_COMPOSE. */
export declare const RANGED_SERVICE_MANIFESTS: Record<string, Record<string, unknown>>;
/** Writes RANGED_SERVICE_MANIFESTS under `dir/services/probe/<service>/service.json`. */
export declare function writeRangedServiceManifests(dir: string): Record<string, string>;
/** One service's lines in the importer's printed plan for RANGED_COMPOSE. */
export interface RangedPlanService {
    name: string;
    port: number;
    publishNote: string;
}
/** The five services of RANGED_COMPOSE, in the order the importer prints them. */
export declare const RANGED_PLAN_SERVICES: RangedPlanService[];
/**
 * What the pinned importer prints for RANGED_COMPOSE, built from the service
 * table so the five near-identical service blocks are spelled out once.
 * "full" keeps the from:/health: lines the coverage summary reads; "trimmed"
 * drops them (the --json tests only need the plan and wrote lines).
 */
export declare function rangedPlan(detail: "trimmed" | "full"): string;
