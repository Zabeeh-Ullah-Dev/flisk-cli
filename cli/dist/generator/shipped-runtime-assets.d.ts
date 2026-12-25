/**
 * SHA-256 (with LF line endings) of every version of each `docker-templates` script that a Flisk release has shipped,
 * oldest first. A project that committed one of these unedited can be updated safely; any other content is the team's own.
 *
 * Changed one of the scripts? Append its new hash and keep the old ones: projects still have them.
 */
export declare const SHIPPED_RUNTIME_ASSET_HASHES: Readonly<Record<string, readonly string[]>>;
/** Whether `content` is a version of the `docker-templates` script `name` that Flisk itself shipped, so nobody edited it. */
export declare function isShippedRuntimeAsset(name: string, content: Buffer): boolean;
