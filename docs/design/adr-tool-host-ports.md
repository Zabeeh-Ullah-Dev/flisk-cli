# ADR: Two databases of the same kind in one project

**Status:** Accepted
**Date:** 2026-12-25

## Context

In a local-process project, adding MySQL twice gives both port 3306, and `flisk up` refuses to start ([#526](https://github.com/flisk-sh/flisk-cli/issues/526)). Its advice is to change `port` in `service.json`. That makes it worse: Flisk then publishes `3307:3307`, while MySQL listens on 3306, so the port leads nowhere and the service still looks healthy ([#527](https://github.com/flisk-sh/flisk-cli/issues/527)).

The first part was reproduced on `main` at 6e2475a. The second was read in `cli/src/utils/native-container.ts`, which uses `port` for both sides.

## Options

ICE is impact × confidence × ease, each from 1 to 10. The scores are a judgement, not a measurement.

| Option | Impact | Confidence | Ease | ICE | Evidence |
| --- | --- | --- | --- | --- | --- |
| **A. `port` is the computer's port; the container's port comes from the tool catalog** | 6 | 8 | 6 | **288** | [#526](https://github.com/flisk-sh/flisk-cli/issues/526), run again. The author of the proposal [says a fix is ready](https://github.com/flisk-sh/flisk-cli/issues/527) |
| B. A new `containerPort` field in `service.json` | 6 | 6 | 4 | 144 | None, a guess |
| C. Refuse a second tool of the same kind | 2 | 6 | 9 | 108 | None, a guess |

B can be added later if someone needs an image that is not in the catalog.

## Decision

Option A, as Zabeeh-Ullah-Dev proposed in #527.

1. `flisk tool add` takes the next free port when the usual one belongs to another resource, and prints it.
2. For a tool from the catalog, Flisk publishes `port` on the computer to the tool's own port in the container.
3. Images that are not from the catalog keep today's behaviour.
4. Services on the computer get the computer's port in their connection address. Containers keep using the tool's own port.

## Consequences

- Projects with one MySQL do not change.
- A test starts two tools and connects to both.
