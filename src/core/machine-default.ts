// What a clone repown hasn't pinned commits as, read once for doctor and the start screen
// (ADR-033). Read-only. git's effective config is read from a fresh, empty folder outside any
// repository: no clone's own config takes part, and no `includeIf` folder rule applies, so
// the answer is the same wherever repown runs. That read sees what a `--global` read can miss:
// the XDG file beside ~/.gitconfig, and values set for every command (`-c`, GIT_CONFIG_*).

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Git, type ConfigEntry } from './git.ts';
import type { Registry } from './registry.ts';
import { hostileSet } from './guard/check.ts';
import { copyableCommand } from './shell.ts';

export interface IncludeIf {
  /** What git tests, as written after `includeIf.`: `gitdir:~/work/`, `hasconfig:…`. */
  readonly condition: string;
  /** The file it includes, as written. */
  readonly path: string;
  /** The config file that holds the rule. */
  readonly file: string;
}

export interface MachineDefault {
  readonly name: string | null;
  readonly email: string | null;
  /** The file the email comes from; null when there is none, or it is set for every command. */
  readonly emailFile: string | null;
  /** Only matters with no email: on, git refuses to commit instead of making one up. */
  readonly useConfigOnly: boolean;
  /** `EMAIL` is set, which git uses when no `user.email` is (the value is never kept). */
  readonly emailVariable: boolean;
  /** Global and system first, as git reads them. Listed, never applied here. */
  readonly includeIfs: readonly IncludeIf[];
  /** The variables the guard refuses that are set in this shell: names only. */
  readonly env: readonly string[];
}

export async function readMachineDefault(env: NodeJS.ProcessEnv = process.env): Promise<MachineDefault> {
  const dir = await mkdtemp(join(tmpdir(), 'repown-default-'));
  try {
    return { ...await readFrom(new Git(dir)), emailVariable: !!env['EMAIL'], env: hostileSet(env) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type FromConfig = Omit<MachineDefault, 'emailVariable' | 'env'>;

async function readFrom(git: Git): Promise<FromConfig> {
  const [name, email, useConfigOnly, files] = await Promise.all([
    git.getConfig('user.name'), git.getConfig('user.email'),
    git.getBoolConfig('user.useConfigOnly'), git.configOrigins('^(user\\.email|includeif\\..*\\.path)$'),
  ]);
  const fromFile = files.filter((entry) => entry.key === 'user.email').at(-1);
  // A value set for every command wins over every file, and has none.
  const emailFile = fromFile && fromFile.value === email ? fromFile.file : null;
  return { name, email, emailFile, useConfigOnly: useConfigOnly ?? false, includeIfs: files.flatMap(includeIf) };
}

/**
 * What a commit in such a clone gets with no `user.email` (measured, git 2.50): useConfigOnly
 * on refuses; otherwise git takes `EMAIL`, or makes one up from the user and host name.
 */
export function withoutEmail(machine: MachineDefault): string {
  if (machine.useConfigOnly) return "useConfigOnly is on, so a clone repown hasn't pinned can't commit";
  return machine.emailVariable ? 'git uses the EMAIL variable instead' : "git makes one up from this machine's user and host name";
}

/**
 * How to make such a clone refuse to commit instead, printed and never run; null when it
 * already does. useConfigOnly alone changes nothing while a default email is set.
 */
export function refuseAdvice(machine: MachineDefault): string | null {
  if (!machine.email && machine.useConfigOnly) return null;
  const turnOn = copyableCommand(['git', 'config', '--global', 'user.useConfigOnly', 'true']) ?? '';
  const lead = 'to make a clone repown hasn\'t pinned refuse to commit instead: ';
  if (!machine.email) return lead + turnOn;
  const where = machine.emailFile ? 'remove user.email from ' + machine.emailFile : 'stop setting user.email for every command';
  return lead + where + ', then ' + turnOn;
}

/** The recorded account whose commit email this is, ignoring case; null when none is. */
export function ownerOfEmail(email: string | null, registry: Registry): string | null {
  if (!email) return null;
  const wanted = email.toLowerCase();
  const found = Object.entries(registry.accounts).find(([, account]) => account.email.toLowerCase() === wanted);
  return found ? found[0] : null;
}

/** `includeif.<condition>.path`: git lowercases the section and the name, never the condition. */
function includeIf(entry: ConfigEntry): IncludeIf[] {
  if (!entry.key.startsWith('includeif.') || !entry.key.endsWith('.path')) return [];
  return [{ condition: entry.key.slice('includeif.'.length, -'.path'.length), path: entry.value, file: entry.file }];
}
