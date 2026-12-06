export interface DemoRootOptions {
    template?: string;
    project?: string;
    keep: boolean;
    /** Remove the demo folders recorded under ~/.flisk, then exit without starting a demo. */
    reset?: boolean;
    help: boolean;
    yes: boolean;
    /** Set when `--project` is present but its value cannot be a directory. */
    projectError?: string;
    /** The first root option the one-command flow does not know, without any `=value`. */
    unknownOption?: string;
    /** The first extra positional argument in a demo or reset invocation. */
    unexpectedOperand?: string;
}
/**
 * Reads the root options of the one-command flow: `flisk <template> [options]` and
 * `flisk --template <name> [options]`. Scanning stops at a subcommand or at `--`, so
 * `flisk run x -- tool --template=y` never starts the demo. Once `--reset` is read, extra
 * operands are recorded and scanning continues up to `--` so help can still take precedence.
 */
export declare function parseDemoRootOptions(argv: string[]): DemoRootOptions;
/** Why a `--project` value cannot be used as a directory, or undefined when it can. */
export declare function projectDestinationError(value: string | undefined): string | undefined;
/**
 * Ports to look at for this project's Tilt: the one set in the environment, the one a
 * previous `flisk up` saved, then the default range.
 */
export declare function tiltWatchPorts(saved: number | null | undefined, env?: NodeJS.ProcessEnv): number[];
