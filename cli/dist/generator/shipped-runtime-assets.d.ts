/**
 * SHA-256 (with LF line endings) of every version of each `docker-templates` script that a Flisk release has shipped,
 * oldest first. A project that committed one of these unedited can be updated safely; any other content is the team's own.
 *
 * Changed one of the scripts? Append its new hash and keep the old ones: projects still have them.
 */
export declare const SHIPPED_RUNTIME_ASSET_HASHES: Readonly<Record<string, readonly string[]>>;
/**
 * SHA-256 of the known `install-deps.sh` copies whose only edit is `bun install --ignore-scripts`. The Flisk starters come
 * with one, as a guard against install scripts of dependencies. Flisk updates such a copy but never takes the flag away.
 *
 * Changed install-deps.sh? Append the hash of `withIgnoreScripts(<the new script>)` and keep the old ones.
 */
export declare const GUARDED_INSTALL_DEPS_HASHES: readonly string[];
/** Whether `content` is a version of the `docker-templates` script `name` that Flisk itself shipped, so nobody edited it. */
export declare function isShippedRuntimeAsset(name: string, content: Buffer): boolean;
/** Whether `content` is Flisk's `install-deps.sh`, of any known version, with only `--ignore-scripts` added. */
export declare function isGuardedInstallDeps(name: string, content: Buffer): boolean;
/** `install-deps.sh` with `--ignore-scripts` on its `bun install`, and without the remark on why that flag is missing. */
export declare function withIgnoreScripts(script: Buffer): Buffer;
