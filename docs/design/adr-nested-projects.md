# ADR: A Flisk project inside another one is not part of it

**Status:** Accepted
**Date:** 2026-12-25

## Context

`flisk project swarm` inside a project creates `swarm/`, which has its own `.flisk/project.json`. The outer project then lists and starts all four of its services as its own ([#118](https://github.com/flisk-sh/flisk-cli/issues/118)). Reproduced on `main` at 6e2475a.

The same issue says that services outside `discovery.paths` are listed too. That is on purpose for local projects, where `flisk create` puts `api/` and `web/` at the top.

## Options

ICE is impact × confidence × ease, each from 1 to 10. The scores are a judgement, not a measurement.

| Option | Impact | Confidence | Ease | ICE | Evidence |
| --- | --- | --- | --- | --- | --- |
| **A. Skip a folder that has its own `.flisk/project.json`** | 5 | 8 | 7 | **280** | [#118](https://github.com/flisk-sh/flisk-cli/issues/118), run again: the outer project lists all four inner services |
| B. List only what `discovery.paths` names | 6 | 4 | 4 | 96 | None, a guess |
| C. Refuse to create a project inside a project | 3 | 6 | 8 | 144 | None, a guess |

B would hide services that people run today.

## Decision

Option A. The outer project stops at a folder with its own `.flisk/project.json`, unless `discovery.paths` names that folder. The CLI and the Tilt side follow the same rule.

A folder that `repos` in `.flisk/project.json` clones into also stays part of the outer project. A service repository is often a Flisk project of its own ([layout C](../layout.md#layout-c-multi-repository-project-with-declared-service-repos-repos-in-fliskprojectjson)). This was found while implementing the ADR.

## Consequences

- Someone who relied on the outer project starting the inner one has to name the folder in `discovery.paths`. The changelog says so.
