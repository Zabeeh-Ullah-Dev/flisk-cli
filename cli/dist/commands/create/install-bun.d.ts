/** npm 12 skips a package's install script unless it is allowed by name, and without its script Bun does not run. Older npm ignores the flag. */
export declare const BUN_NPM_COMMAND = "npm install -g --allow-scripts=bun bun";
/**
 * Asks to install Bun when it is the only thing missing and npm can do it. Returns true when Bun is ready to use. Nothing is
 * installed without a yes; the caller prints the command for a no, a failure, or a run with nobody to ask.
 */
export declare function offerBunInstall(missing: readonly string[], isInteractive: boolean, onPath?: (program: string) => boolean): Promise<boolean>;
