// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

export type CommandRunner = (command: string, args: string[]) => string;
export type AsyncCommandRunner = (command: string, args: string[]) => Promise<string>;

const run: CommandRunner = (command, args) =>
  execFileSync(command, args, { encoding: "utf-8", stdio: "pipe", windowsHide: true });

// Unlike `run`, this lets the independent `down` probes overlap instead of blocking the event loop (#4173).
const execFileAsync = promisify(execFile);
export const runAsync: AsyncCommandRunner = async (command, args) => {
  const { stdout } = await execFileAsync(command, args, {
    encoding: "utf-8",
    windowsHide: true,
  });
  return stdout;
};

export interface ProcessEntry {
  pid: number;
  command: string;
}

/**
 * The one process-table read used by every down discovery path. Throws when `ps` cannot be read so callers can choose
 * between "no process" and "could not look"; the Windows caller treats the platform as having no process table.
 */
export function readProcessTable(
  platform = process.platform,
  commandRunner: CommandRunner = run,
): ProcessEntry[] {
  if (platform === "win32") return [];
  return parseProcessTable(commandRunner("ps", ["-axo", "pid=,command="]));
}

export function parseProcessTable(output: string): ProcessEntry[] {
  const entries: ProcessEntry[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\S.*)$/.exec(line);
    if (!match) continue;
    entries.push({ pid: Number(match[1]), command: match[2] ?? "" });
  }
  return entries;
}

/** The program a command line starts, without its folders. */
export function processExecutable(command: string): string {
  return (command.split(/\s+/)[0] ?? "").split(/[\\/]/).at(-1) ?? "";
}

const PROJECT_TILTFILE_SUFFIX = "/.flisk/.flisk-out/Tiltfile";

/**
 * The win32 counterpart of `ps -axo pid=,command=`: Tilt processes as `pid<TAB>commandLine`, following the PowerShell
 * pattern of `tilt-process.ts`. Reading the command line here (rather than filtering in PowerShell) keeps the Tiltfile
 * matching identical on every platform, including paths with spaces.
 */
const WINDOWS_TILT_PROCESS_SCRIPT =
  "Get-CimInstance Win32_Process -Filter \"Name = 'tilt.exe'\" -ErrorAction SilentlyContinue | " +
  'ForEach-Object { "$($_.ProcessId)`t$($_.CommandLine)" }';

interface WindowsTiltProcess {
  pid: number;
  commandLine: string;
}

/** Null means the process list could not be read, as opposed to an empty list meaning nothing is running. */
function windowsTiltProcesses(commandRunner: CommandRunner): WindowsTiltProcess[] | null {
  let output: string;
  try {
    output = commandRunner("powershell.exe", [
      "-NoProfile",
      "-Command",
      WINDOWS_TILT_PROCESS_SCRIPT,
    ]);
  } catch {
    return null;
  }
  const processes: WindowsTiltProcess[] = [];
  // Windows PowerShell may write UTF-16 to a redirected stdout; dropping the NUL bytes keeps plain ASCII fields intact.
  for (const line of output.replace(/\0/g, "").split(/\r?\n/)) {
    const match = /^\s*(\d+)\t(.*)$/.exec(line);
    if (!match) continue;
    processes.push({ pid: Number(match[1]), commandLine: match[2] ?? "" });
  }
  return processes;
}

const TILT_UP = /(?:^|\s)up(?:\s|$)/i;
const FILE_FLAG_PATH = /(?:^|\s)(?:-f|--file)\s+(?:"([^"]+)"|(\S+))(?=\s|$)/i;

function normalizeWindowsPath(path: string): string {
  return path.replace(/\\/g, "/");
}

/** The executable at the start of a Windows command line, quoted paths included. */
function windowsExe(commandLine: string): string {
  const trimmed = commandLine.trimStart();
  if (trimmed.startsWith('"')) return trimmed.slice(1, trimmed.indexOf('"', 1));
  return trimmed.split(/\s+/)[0] ?? "";
}

function isTiltUpCommandLine(commandLine: string): boolean {
  return /(?:^|[\\/])tilt(?:\.exe)?$/i.test(windowsExe(commandLine)) && TILT_UP.test(commandLine);
}

/** True for a `tilt up` whose `-f`/`--file` is exactly this Tiltfile (also when the path was quoted or used `/`). */
function matchesWindowsTiltUp(process: WindowsTiltProcess, tiltfilePath: string): boolean {
  if (!isTiltUpCommandLine(process.commandLine)) return false;
  const match = FILE_FLAG_PATH.exec(normalizeWindowsPath(process.commandLine));
  const flagValue = match?.[1] ?? match?.[2];
  if (!flagValue) return false;
  return (
    normalizeWindowsPath(flagValue).toLowerCase() ===
    normalizeWindowsPath(tiltfilePath).toLowerCase()
  );
}

/** The Flisk Tiltfile a `tilt up` command line was started with, or null for any other command. */
function tiltfileFromWindowsCommandLine(commandLine: string): string | null {
  if (!isTiltUpCommandLine(commandLine)) return null;
  const match = FILE_FLAG_PATH.exec(normalizeWindowsPath(commandLine));
  const flagValue = match?.[1] ?? match?.[2];
  if (!flagValue) return null;
  const tiltfile = normalizeWindowsPath(flagValue);
  return tiltfile.endsWith(PROJECT_TILTFILE_SUFFIX) ? tiltfile : null;
}

/** Project roots with a `tilt up` on their Flisk Tiltfile among the Windows processes (duplicates kept out). */
export function windowsTiltUpRoots(commandRunner: CommandRunner = run): string[] {
  const roots: string[] = [];
  for (const process of windowsTiltProcesses(commandRunner) ?? []) {
    const tiltfile = tiltfileFromWindowsCommandLine(process.commandLine);
    if (!tiltfile) continue;
    const root = tiltfile.slice(0, -PROJECT_TILTFILE_SUFFIX.length).replace(/\//g, "\\");
    if (!roots.includes(root)) roots.push(root);
  }
  return roots;
}

/**
 * Like {@link findProjectTiltUpPids}, but null when the process list cannot be read (`ps` or PowerShell fails),
 * so a caller can tell "no tilt up" from "could not look".
 */
export function lookupProjectTiltUpPids(
  tiltfilePath: string,
  platform = process.platform,
  commandRunner: CommandRunner = run,
): number[] | null {
  if (platform === "win32") {
    const processes = windowsTiltProcesses(commandRunner);
    if (processes === null) return null;
    return processes
      .filter((process) => matchesWindowsTiltUp(process, tiltfilePath))
      .map((p) => p.pid);
  }
  let entries: ProcessEntry[];
  try {
    entries = readProcessTable(platform, commandRunner);
  } catch {
    return null;
  }
  // An empty table can also mean `ps` failed inside the reader; the caller cannot tell either way, and treats it as none.
  return tiltUpPidsIn(entries, tiltfilePath);
}

export function tiltUpPidsIn(entries: ProcessEntry[], tiltfilePath: string): number[] {
  const pids: number[] = [];
  for (const { pid, command } of entries) {
    const target = ` -f ${tiltfilePath}`;
    const at = command.indexOf(target);
    const boundary = command[at + target.length];
    if (
      processExecutable(command) === "tilt" &&
      /^\S+\s+up\s/.test(command) &&
      at > 0 &&
      (boundary === undefined || boundary === " ")
    ) {
      pids.push(pid);
    }
  }
  return pids;
}

/**
 * PIDs of `tilt up` processes started for this project's Tiltfile. Matching on the Tiltfile path keeps another
 * project's Tilt (or a Tilt the user started by hand) untouched.
 */
export function findProjectTiltUpPids(
  tiltfilePath: string,
  platform = process.platform,
  commandRunner: CommandRunner = run,
): number[] {
  return lookupProjectTiltUpPids(tiltfilePath, platform, commandRunner) ?? [];
}

export function stopProjectTiltUp(
  tiltfilePath: string,
  platform = process.platform,
  commandRunner: CommandRunner = run,
): number[] {
  const pids = findProjectTiltUpPids(tiltfilePath, platform, commandRunner);
  for (const pid of pids) {
    try {
      if (platform === "win32") commandRunner("taskkill.exe", ["/PID", String(pid), "/F"]);
      else commandRunner("kill", ["-TERM", String(pid)]);
    } catch {
      // Already gone.
    }
  }
  return pids;
}

/** True while the process exists (another user's process counts as existing). Spawn-free on every platform. */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists, we just lack permission to signal it.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Seams for {@link waitForTiltUpExit}; the lookups are replaceable so tests spawn nothing. */
export interface WaitForTiltUpExitOptions {
  /** Total milliseconds to wait before giving up. Defaults to 8000. */
  timeoutMs?: number;
  /** Delay between liveness polls in milliseconds. Defaults to 100. */
  pollMs?: number;
  /** The one final process-table check, after the known pids are gone or the timeout passes. */
  findPids?: (tiltfilePath: string) => number[];
  /** Process liveness predicate, injectable for tests. */
  isAlive?: (pid: number) => boolean;
}

/**
 * Wait (up to `timeoutMs`) for the stopped `tilt up` processes to exit after TERM, so `tilt down` does not race a
 * live Tilt. The caller already knows the pids it stopped, so the wait polls their liveness with no spawns (on
 * Windows too, where the process table cannot be polled cheaply) and reads the process table once at the end:
 * that final check catches a `tilt up` started after the stop, and it outranks a known pid that stayed alive only
 * because the pid was reused by another process.
 */
export async function waitForTiltUpExit(
  tiltfilePath: string,
  pids: number[] = [],
  options: WaitForTiltUpExitOptions = {},
): Promise<boolean> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const pollMs = options.pollMs ?? 100;
  const findPids = options.findPids ?? findProjectTiltUpPids;
  const isAlive = options.isAlive ?? isProcessAlive;
  const deadline = Date.now() + timeoutMs;
  let known = [...new Set(pids)];
  for (;;) {
    while (known.some((pid) => isAlive(pid)) && Date.now() < deadline) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(pollMs, Math.max(0, deadline - Date.now()))),
      );
    }
    const remaining = findPids(tiltfilePath);
    if (remaining.length === 0) return true;
    if (Date.now() >= deadline) return false;
    // The known pids are gone but a different `tilt up` is running for this Tiltfile; wait for that one too.
    // A remaining pid already proven dead cannot be waited on, so it does not loop the table check.
    const next = remaining.filter((pid) => !known.includes(pid));
    if (next.length === 0) return true;
    known = next;
  }
}
