// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

export interface ShownError {
  message: string;
  suggestions: string[];
}

let lastShown: ShownError | undefined;
let isPlain = false;

/**
 * With `--json` the envelope carries the message and the suggestions, so stderr gets the message only: one plain line,
 * no emoji and no Suggestions block (#177, #541). Returns the previous setting.
 */
export function setPlainErrors(plain: boolean): boolean {
  const previous = isPlain;
  isPlain = plain;
  return previous;
}

/** Whether errors are printed as one plain line. */
export function usesPlainErrors(): boolean {
  return isPlain;
}

/** Remembers the error a command just printed, so a JSON failure object can carry the real reason. */
export function rememberShownError(error: ShownError): void {
  lastShown = error;
}

/** The last error printed with `showError`, or undefined when none was. */
export function lastShownError(): ShownError | undefined {
  return lastShown;
}

/** Clears the remembered error (tests). */
export function forgetShownError(): void {
  lastShown = undefined;
}
