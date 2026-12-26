export interface ShownError {
    message: string;
    suggestions: string[];
}
/**
 * With `--json` the envelope carries the message and the suggestions, so stderr gets the message only: one plain line,
 * no emoji and no Suggestions block (#177, #541). Returns the previous setting.
 */
export declare function setPlainErrors(plain: boolean): boolean;
/** Whether errors are printed as one plain line. */
export declare function usesPlainErrors(): boolean;
/** Remembers the error a command just printed, so a JSON failure object can carry the real reason. */
export declare function rememberShownError(error: ShownError): void;
/** The last error printed with `showError`, or undefined when none was. */
export declare function lastShownError(): ShownError | undefined;
/** Clears the remembered error (tests). */
export declare function forgetShownError(): void;
