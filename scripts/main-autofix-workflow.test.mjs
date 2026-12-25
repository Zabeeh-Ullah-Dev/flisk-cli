import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const workflow = parse(readFileSync(new URL("../.github/workflows/main-autofix.yml", import.meta.url), "utf8"));
const { build, propose } = workflow.jobs;

test("the job that runs the build has no secret, no environment and a read-only token", () => {
	assert.deepEqual(Object.keys(workflow.jobs), ["build", "propose"]);
	assert.deepEqual(workflow.permissions, { contents: "read" });
	assert.equal(build.permissions, undefined);
	assert.equal(build.environment, undefined);
	assert.doesNotMatch(JSON.stringify(build), /actions\/cache|\.\/\.github\/actions/, "it must not write a cache that other jobs read");
	assert.doesNotMatch(JSON.stringify(build), /secrets\.|github\.token|create-github-app-token/);
});

test("the job that holds the App token runs nothing from the build and pushes one fixed branch", () => {
	const actions = propose.steps.filter((step) => step.uses).map((step) => step.uses.split("@")[0]);
	assert.deepEqual(actions, ["actions/checkout", "actions/download-artifact", "actions/create-github-app-token"]);
	const runs = propose.steps.filter((step) => step.run);
	assert.equal(runs.length, 1);
	// Two lines of the pull request's text name the build; every other line must not call an interpreter or a built file.
	const code = runs[0].run.replace(/^ *('Tests added|"\\`bun install) .*$/gm, "");
	assert.doesNotMatch(code, /\b(bunx?|npm|npx|node|bash|sh|source|eval|exec)\b/);
	assert.deepEqual(runs[0].run.match(/git push .*/g), [
		'git push -q --force "https://x-access-token:${GH_TOKEN}@github.com/${REPO}.git" "HEAD:refs/heads/$branch"',
	]);
	assert.match(runs[0].run, /^branch=bot\/rebuild-cli-dist$/m);
});

/** Runs the propose step's own script in a small repository, up to and including the commit. */
function commitBuilt(change) {
	const root = mkdtempSync(join(tmpdir(), "main-autofix-"));
	const [repo, built] = [join(root, "repo"), join(root, "built")];
	const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
	try {
		mkdirSync(join(repo, "cli/dist"), { recursive: true });
		mkdirSync(join(repo, "cli/src/commands"), { recursive: true });
		writeFileSync(join(repo, ".gitignore"), "cli/dist\n");
		for (const file of ["cli/dist/old.js", "cli/dist/same.js", "cli/src/commands/command-specs.generated.ts"]) {
			writeFileSync(join(repo, file), "1\n");
		}
		git("init", "-q");
		git("add", "-f", ".");
		git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "main");
		cpSync(join(repo, "cli"), built, { recursive: true });
		change(built);
		const script = propose.steps.at(-1).run.split(/^git push /m)[0];
		execFileSync("bash", ["-c", script], {
			cwd: repo,
			env: { ...process.env, BUILT: built, MAIN_SHA: "0123456789" },
			stdio: "pipe",
		});
		return git("show", "--name-status", "--format=", "HEAD").split("\n");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

test("it commits new, changed and deleted build files, and nothing else", () => {
	const files = commitBuilt((built) => {
		rmSync(join(built, "dist/old.js"));
		writeFileSync(join(built, "dist/new.js"), "2\n");
		writeFileSync(join(built, "src/commands/command-specs.generated.ts"), "2\n");
		writeFileSync(join(built, "package.json"), "{}\n");
	});
	assert.deepEqual(files, [
		"A\tcli/dist/new.js",
		"D\tcli/dist/old.js",
		"M\tcli/src/commands/command-specs.generated.ts",
	]);
});

test("it stops when the build hands over a link", () => {
	assert.throws(
		() => commitBuilt((built) => symlinkSync("/etc/passwd", join(built, "dist/link.js"))),
		(error) => /not a plain file/.test(String(error.stdout)),
	);
});
