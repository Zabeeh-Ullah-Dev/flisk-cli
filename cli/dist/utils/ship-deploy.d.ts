import { JsonCommandError } from "./json-command.js";
/** The person approves here. Not taken from the server's answer, because it is opened in their browser. */
export declare const APPROVE_URL = "https://account.flisk.si/waiting";
export interface Deployment {
    id: string;
    url: string;
}
export interface ShipDeployOptions {
    repository: string;
    accessToken: string;
    onApprovalNeeded: (url: string) => Promise<void>;
    onStarted: () => void;
    origin?: string;
    fetch?: typeof fetch;
    wait?: (milliseconds: number) => Promise<void>;
}
/** A request that got no usable answer, which says nothing about a deploy that was asked for before. */
declare class RequestError extends JsonCommandError {
}
/** The server no longer knows the sign-in. Thrown only while nothing has been asked for, so signing in and starting again is safe. */
export declare class SignInEndedError extends RequestError {
    constructor();
}
export declare function deployWithShip(options: ShipDeployOptions): Promise<Deployment>;
export {};
