// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { writeSync } from "node:fs";
import type { MachineError } from "../types/index.js";
import { lastShownError, setPlainErrors } from "./last-error.js";
import { createMachineEnvelope, machineError } from "./machine-output.js";

export type JsonError = MachineError;

export type JsonEmitter = (data: Record<string, unknown>, errors?: JsonError[]) => void;

/** The live emitters, so a document written outside `emit` can silence every one of their exit hooks. */
const liveEmitters = new Set<() => void>();

/**
 * Tells every live emitter that a `{schemaVersion, data, errors}` document already reached stdout without going
 * through `emit` (for example `flisk up --wait --json` relaying the result line of the `flisk up --json` child it
 * spawned), so no exit hook writes a second document after it (#3848).
 */
export function markJsonEnvelopeWritten(): void {
  for (const markWritten of liveEmitters) markWritten();
}

/**
 * Returns an emitter that writes at most one `{schemaVersion, data, errors}` object to stdout. Every error entry
 * carries a `suggestions` array, so a consumer reads it without checking for the key first (#4522). If the process
 * exits before anything was emitted (a preflight `process.exit`, Tilt ending early), a failure object is written
 * so a JSON consumer never sees an empty stdout. Uses writeSync because `process.exit` does not flush async writes.
 * A failure with nothing to report but `ok: false` has `data: null`, as in every other command (#177).
 */
export function createJsonEmitter(failureCode: string, command: string): JsonEmitter {
  let emitted = false;
  setPlainErrors(true);
  liveEmitters.add(() => {
    emitted = true;
  });
  const emit: JsonEmitter = (data, errors = []) => {
    if (emitted) return;
    emitted = true;
    const normalized = errors.map((error) =>
      machineError(error.code, error.message, error.suggestions ?? []),
    );
    const hasReport = data.ok !== false || Object.keys(data).length > 1 || errors.length === 0;
    const envelope = createMachineEnvelope(hasReport ? data : null, normalized);
    writeSync(1, `${JSON.stringify(envelope)}\n`);
  };
  process.once("exit", (code) => {
    // The command usually printed why it stopped just before exiting: carry that, not only the exit code.
    const shown = lastShownError();
    emit({ ok: false }, [
      machineError(
        failureCode,
        shown?.message ??
          (code === 0
            ? `${command} exited before reporting a result`
            : `${command} exited with code ${code}`),
        shown?.suggestions,
      ),
    ]);
  });
  return emit;
}
