# ADR: What to do with the 153 open issues

**Status:** Accepted
**Date:** 2026-12-25

## Context

The repository has 153 open issues and 4 open pull requests. Most of the issues were fixed long ago and stayed open, so nobody can see what is really left. Each one was checked against `main` at 6e2475a:

| Group | Issues |
| --- | --- |
| Fixed: the steps were run again on Linux and the problem is gone | 62 |
| Fixed: the merged fix, the new code or a contributor's check was read, not run | 31 |
| Belongs to [flisk-export](https://github.com/flisk-sh/flisk-export), the package that writes the deploy files | 12 |
| Real, with an ADR of its own | 5 |
| Real and small | 7 |
| Real, but not worth doing now, or a matter of taste | 15 |
| Repository rules and housekeeping | 13 |
| "Find 10 bugs" calls for contributors | 8 |

## Decision

ICE is impact × confidence × ease, each from 1 to 10. The scores are a judgement, not a measurement.

| Work | Impact | Confidence | Ease | ICE | Evidence |
| --- | --- | --- | --- | --- | --- |
| [Registering a folder never changes its code](adr-adopt-existing-folder.md) (#320) | 10 | 9 | 8 | **720** | [The ADR](adr-adopt-existing-folder.md) |
| Close the 93 fixed issues, each with a comment that says how it was checked | 7 | 8 | 9 | **504** | [The lists below](#the-fixed-issues) |
| The hook that stops AI agents from editing generated files also follows symlinks (#1214) | 6 | 9 | 9 | **486** | [A contributor saw it in a live session](https://github.com/flisk-sh/flisk-cli/issues/1214); run again here: an edit through a link is not stopped |
| [What `--purge` deletes](adr-purge-postgres.md) (#984, PR 1282) | 9 | 7 | 5 | **315** | [The ADR](adr-purge-postgres.md) |
| [Two databases of the same kind](adr-tool-host-ports.md) (#526, #527) | 6 | 8 | 6 | **288** | [The ADR](adr-tool-host-ports.md) |
| [A project inside a project](adr-nested-projects.md) (#118) | 5 | 8 | 7 | **280** | [The ADR](adr-nested-projects.md) |
| `flisk stack --move` says so when nothing changed (#802) | 3 | 9 | 9 | **243** | [#802](https://github.com/flisk-sh/flisk-cli/issues/802), run again: it says "Updated 1 resource" |
| One shape for `--json` errors: `data` is `null`, and stderr gets one line (#177, #541) | 4 | 8 | 7 | **224** | [#177](https://github.com/flisk-sh/flisk-cli/issues/177), run again |
| The MCP tools declare what they return (#302) | 4 | 8 | 5 | **160** | [#302](https://github.com/flisk-sh/flisk-cli/issues/302), run again: 0 of 25 tools do |
| `flisk up` asks Docker once per container, not every 2 seconds (#869) | 3 | 6 | 7 | **126** | None, read in the code only |
| After `flisk up --only`, the services left out are not reported as broken (#982). Reproduce it with Docker first | 5 | 5 | 4 | **100** | None, not reproduced here |

They are done in this order, one pull request each. The small ones need no ADR of their own.

One more came up on the same day. It is not part of what was accepted above, so it needs its own yes:

| Work | Impact | Confidence | Ease | ICE | Evidence |
| --- | --- | --- | --- | --- | --- |
| [The release starts the update of the Homebrew formula](#the-homebrew-formula) ([homebrew-tap#2](https://github.com/flisk-sh/homebrew-tap/issues/2)) | 4 | 8 | 8 | **256** | The formula was at 1.4.92 for hours after 1.4.94 was out, because GitHub had last started the tap's hourly schedule at 10:27 UTC |

The rest:

1. **flisk-export.** The 12 issues moved to that repository. Its `main` (0.12.0) already fixes 8 of them, and [flisk-export#104](https://github.com/flisk-sh/flisk-export/issues/104) tracks the release: npm still has 0.10.0, which this CLI uses. The other 4 are [#105](https://github.com/flisk-sh/flisk-export/issues/105), [#106](https://github.com/flisk-sh/flisk-export/issues/106) and [#107](https://github.com/flisk-sh/flisk-export/issues/107).
2. **Pull requests.** [1331](https://github.com/flisk-sh/flisk-cli/pull/1331) is closed with thanks: its issue (#1322) no longer happens on `main`. [1069](https://github.com/flisk-sh/flisk-cli/pull/1069) and [1070](https://github.com/flisk-sh/flisk-cli/pull/1070) wait for their author, because nobody else can sign off their commits.
3. **Not now.** #123, #130, #147, #297, #301, #342, #866, #868, #870, #875, #887, #894, #104, #185, #704 stay open. For #297, Node itself reads `--env-file` before Flisk starts.
4. **Repository rules.** #210, #236, #237, #455, #456, #458, #460, #461, #462, #463, #464, #466, #467 need a choice about settings or habits, not code.

## The Homebrew formula

**Decision.** As soon as `release-binaries.yml` has published the binaries, a job of its own sends the event `flisk-release` to [flisk-sh/homebrew-tap](https://github.com/flisk-sh/homebrew-tap). The tap's own workflow then does what its schedule does: it reads the latest release, installs and tests the formula on macOS and Linux, and pushes it. The schedule stays as the fallback, and a failure of the new job never fails a release.

**The token.** The job makes a token from the flisk-gel App, whose key is already in the `release` environment. The token lasts at most one hour, reaches the tap only, and has `contents: write`, which GitHub requires for this event. So it could also push commits, tags and releases to the tap, which means it could change what `brew install` downloads. It cannot change the tap's workflow files, and it reaches no other repository. The job checks out nothing and runs no code of this repository.

**Not chosen**

- Starting the tap's workflow with `workflow_dispatch`. That needs `actions: write`, which could not push code. The App has `actions: read` only, so the App would get a new permission in every repository it is installed in.
- A personal token as a secret. It does not expire by itself after an hour and belongs to one person.
- A shorter schedule in the tap. GitHub skips scheduled runs when it is busy, and that is the problem here.

**How to check it without a release.** `release-token-check.yml` makes the same token on `main` when that file changes, and every Monday. It fails when the App does not reach the tap.

## The fixed issues

85 of these 93 are closed, each with a comment, and pull request 1354 fixed #799. #331, #872, #889, #991, #992, #993 and #1010 stay open.


- Run again: #85, #100, #102, #106, #108, #112, #116, #127, #128, #137, #139, #151, #154, #176, #196, #285, #287, #289, #290, #292, #294, #303, #305, #306, #307, #308, #311, #312, #313, #314, #321, #323, #326, #328, #330, #331, #333, #338, #349, #353, #534, #535, #549, #586, #594, #599, #602, #604, #613, #696, #825, #876, #877, #893, #1005, #1009, #1010, #1205, #1208, #1209, #1313, #1322.
- Read only: #10, #17, #117, #148, #295, #465, #522, #591, #592, #596, #709, #723, #799, #801, #804, #807, #813, #861, #872, #873, #885, #889, #980, #983, #991, #992, #993, #994, #1113, #1203, #1213. Those that need Docker, Windows or macOS could not be run here.
