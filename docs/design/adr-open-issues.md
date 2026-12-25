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

The rest:

1. **flisk-export.** The 12 issues move to that repository. The newest version on npm is 0.10.0, which this CLI already uses, so nothing can be fixed here until that package has a release.
2. **Pull requests.** [1331](https://github.com/flisk-sh/flisk-cli/pull/1331) is closed with thanks: its issue (#1322) no longer happens on `main`. [1069](https://github.com/flisk-sh/flisk-cli/pull/1069) and [1070](https://github.com/flisk-sh/flisk-cli/pull/1070) wait for their author, because nobody else can sign off their commits.
3. **Not now.** #123, #130, #147, #297, #301, #342, #866, #868, #870, #875, #887, #894, #104, #185, #704 stay open. For #297, Node itself reads `--env-file` before Flisk starts.
4. **Repository rules.** #210, #236, #237, #455, #456, #458, #460, #461, #462, #463, #464, #466, #467 need a choice about settings or habits, not code.

## The fixed issues

- Run again: #85, #100, #102, #106, #108, #112, #116, #127, #128, #137, #139, #151, #154, #176, #196, #285, #287, #289, #290, #292, #294, #303, #305, #306, #307, #308, #311, #312, #313, #314, #321, #323, #326, #328, #330, #331, #333, #338, #349, #353, #534, #535, #549, #586, #594, #599, #602, #604, #613, #696, #825, #876, #877, #893, #1005, #1009, #1010, #1205, #1208, #1209, #1313, #1322.
- Read only: #10, #17, #117, #148, #295, #465, #522, #591, #592, #596, #709, #723, #799, #801, #804, #807, #813, #861, #872, #873, #885, #889, #980, #983, #991, #992, #993, #994, #1113, #1203, #1213. Those that need Docker, Windows or macOS could not be run here.
