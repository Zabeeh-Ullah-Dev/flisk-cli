// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

/**
 * The offer to install Bun. The default API runs on Bun, so on a computer with only Node.js `flisk create` would otherwise end at
 * "bun is not installed" before the new user has anything. npm is there on such a computer, and it installs Bun.
 */

import { spawnSync } from "node:child_process";
import chalk from "chalk";
import { arrowSelect } from "../../utils/arrow-prompt.js";
import { isWindows } from "../../utils/platform.js";
import { clearFindOnPathCache, findOnPath } from "../../utils/which.js";

/** npm 12 skips a package's install script unless it is allowed by name, and without its script Bun does not run. Older npm ignores the flag. */
export const BUN_NPM_COMMAND = "npm install -g --allow-scripts=bun bun";

// On Windows npm is npm.cmd, which only a shell can start. Both commands are constants, so nothing needs quoting.
function run(command: string, stdio: "inherit" | "ignore"): boolean {
  const [program, ...args] = command.split(" ");
  const result = spawnSync(program, args, { stdio, shell: isWindows() });
  return !result.error && result.status === 0;
}

/**
 * Asks to install Bun when it is the only thing missing and npm can do it. Returns true when Bun is ready to use. Nothing is
 * installed without a yes; the caller prints the command for a no, a failure, or a run with nobody to ask.
 */
export async function offerBunInstall(
  missing: readonly string[],
  isInteractive: boolean,
  onPath: (program: string) => boolean = (program) => findOnPath(program) !== null,
): Promise<boolean> {
  if (!isInteractive || missing.length !== 1 || missing[0] !== "bun" || !onPath("npm")) {
    return false;
  }
  const answer = await arrowSelect<"install" | "skip">({
    message: "This project needs Bun, which is not on this computer. Install it now?",
    choices: [
      { title: "Yes, install Bun", value: "install", hint: `Runs: ${BUN_NPM_COMMAND}` },
      { title: "No, I will do it myself", value: "skip", hint: "Nothing is installed." },
    ],
  });
  if (answer !== "install") return false;

  console.log(chalk.dim(`\nRunning ${BUN_NPM_COMMAND} ...`));
  const isInstalled = run(BUN_NPM_COMMAND, "inherit");
  clearFindOnPathCache();
  if (!isInstalled) {
    console.log(chalk.yellow("npm could not install Bun. Its message is above."));
    return false;
  }
  if (!onPath("bun")) {
    console.log(
      chalk.yellow(
        "npm finished, but this terminal cannot find bun yet. Open a new terminal and try again.",
      ),
    );
    return false;
  }
  // npm also succeeds when `ignore-scripts` is set; the bun it leaves behind only prints an error.
  if (!run("bun --version", "ignore")) {
    console.log(
      chalk.yellow(
        `npm installed Bun without its install script, so it does not run. Repair it: ${BUN_NPM_COMMAND} --ignore-scripts=false`,
      ),
    );
    return false;
  }
  console.log(`${chalk.green("✔")} Bun is installed\n`);
  return true;
}
