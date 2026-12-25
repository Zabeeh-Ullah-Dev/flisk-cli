# ADR: Registering an existing folder never changes its code

**Status:** Accepted
**Date:** 2026-12-25

## Context

`flisk resource <name> --register-existing` says it registers a folder "without creating templates". If the folder has no `service.json`, it writes the whole template over the user's files ([#320](https://github.com/flisk-sh/flisk-cli/issues/320)).

Checked on `main` at 6e2475a, in a folder with the user's own files:

| File | After the command |
| --- | --- |
| `package.json` | Replaced. The user's name, scripts and dependencies are gone |
| `src/index.ts`, `tsconfig.json` | Replaced |
| `Dockerfile`, `server.js` | Kept |
| `biome.json`, `tests/`, `tsconfig.test.json` | Added |

The command exits 0 and says "Resource created successfully". A folder that already has a `service.json` is safe.

## Options

ICE is impact × confidence × ease, each from 1 to 10. The scores are a judgement, not a measurement.

| Option | Impact | Confidence | Ease | ICE | Evidence |
| --- | --- | --- | --- | --- | --- |
| **A. Write only `service.json`, and read the start command from `package.json`** | 10 | 9 | 8 | **720** | [#320](https://github.com/flisk-sh/flisk-cli/issues/320), run again: the table above. [`flisk up`](../../cli/src/utils/inferred-node-project.ts) already reads the command this way |
| B. Refuse a folder without a `service.json` | 7 | 6 | 9 | 378 | None, a guess |
| C. Write the template, but skip files that exist | 5 | 6 | 7 | 210 | None, a guess |

B is safe but makes the option useless for its main purpose. C mixes template files into a working app.

## Decision

Option A.

1. The command writes `service.json` and no other file in that folder.
2. The start command comes from the `dev` script, or `start` if there is no `dev`, with the package manager of the lockfile. `flisk up` in a plain Node folder already does this.
3. If there is no such script, the command stops and writes nothing. It says what is missing. If the folder has a `Dockerfile`, or the project's services run in Docker, it prints the `--type bring-your-own --dockerfile` command that registers the folder as a container.
4. `--dry-run` lists the same single file.

## Consequences

- A test compares every file in the folder before and after.
- Anyone who used the option to add a template to an existing folder has to create a new resource instead.
