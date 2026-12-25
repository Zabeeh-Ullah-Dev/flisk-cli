# ADR: What `flisk down --purge` deletes from Postgres

**Status:** Accepted
**Date:** 2026-12-25

## Context

`flisk down --purge` promises to delete a project's data. In a Docker project it removes the Postgres container first, then cannot drop the databases, leaves the data volume, and exits 0 ([#984](https://github.com/flisk-sh/flisk-cli/issues/984)).

[PR 1282](https://github.com/flisk-sh/flisk-cli/pull/1282) by CodedStars-hub fixes the order. The review found that it can delete another checkout's data:

- The ownership check and the deletion can use two different project names, when a local name is set.
- It decides "this is the only checkout" from a record that only `flisk up` writes and that keeps 20 folders.

This was read in the code and in the review. It was not run: this needs Docker and Tilt.

## Options

ICE is impact × confidence × ease, each from 1 to 10. The scores are a judgement, not a measurement.

| Option | Impact | Confidence | Ease | ICE | Evidence |
| --- | --- | --- | --- | --- | --- |
| **A. Finish PR 1282 on our branch, and ask Postgres which checkouts it holds** | 9 | 7 | 5 | **315** | [PR 1282](https://github.com/flisk-sh/flisk-cli/pull/1282): its author reports 131 passing tests, and the review lists what is missing |
| B. Wait for the author | 9 | 4 | 8 | 288 | None, a guess |
| C. Never delete the volume, exit 1 and print the command that does | 5 | 6 | 7 | 210 | None, a guess |

A does what the command promises. C is what A falls back to when it cannot be sure.

## Decision

Option A. The author's commits stay, so the credit stays.

1. The project name is resolved once and passed to every step.
2. The order is: stop `tilt up`, drop this checkout's databases, run `tilt down`, delete the volume.
3. The volume is deleted only if Postgres answered and holds no other checkout's database. Otherwise it stays, and the command says why.
4. The command asks before the first deletion, unless `--yes` is given. Without a terminal and without `--yes` it deletes nothing.
5. It prints what it dropped. A purge that did not finish exits 1 and gives the reason, also with `--json`.
6. `--dry-run` writes nothing and lists what would go.

## Consequences

- Scripts that run `--purge` without `--yes` have to add it. The changelog says so.
- It merges only after a run with real Docker and Tilt in CI, with two checkouts of one project.
