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

/**
 * A `credential.<url>.username` for a github.com URL with a path (an organisation's): git
 * matches the path, and the last matching entry in read order wins (measured, ADR-033).
 */
export interface ScopedUsername {
  readonly url: string;
  readonly user: string;
  readonly file: string;
  /** A path-free entry read after it wins, so it applies to no clone. */
  readonly overridden: boolean;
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
  /** The username git sends to github.com from such a clone; null when the helper picks. */
  readonly pushUser: string | null;
  readonly pushFile: string | null;
  /** Usernames for github.com paths: who clones under them push as instead, or overridden. */
  readonly scopedUsernames: readonly ScopedUsername[];
}

const GITHUB = 'https://github.com';

export async function readMachineDefault(env: NodeJS.ProcessEnv = process.env): Promise<MachineDefault> {
  return outsideAnyRepository(async (git) => {
    const [identity, push] = await Promise.all([readFrom(git), readPush(git)]);
    return { ...identity, ...push, emailVariable: !!env['EMAIL'], env: hostileSet(env) };
  });
}

/** Runs `read` with a git in a fresh, empty folder outside any repository, removed afterwards. */
export async function outsideAnyRepository<T>(read: (git: Git) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'repown-default-'));
  try {
    return await read(new Git(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type Push = Pick<MachineDefault, 'pushUser' | 'pushFile' | 'scopedUsernames'>;
type FromConfig = Omit<MachineDefault, 'emailVariable' | 'env' | keyof Push>;

/**
 * Who git signs in to github.com as without a clone's pin. git applies every matching
 * `credential.<url>.username` in the order it reads config, and the last wins (measured):
 * the path counts in the match, and only reaching the helper depends on useHttpPath.
 */
async function readPush(git: Git): Promise<Push> {
  const entries = (await git.configOrigins('^credential\\..*username$')).flatMap(forGithub);
  const pathFree = entries.filter((entry) => entry.path === null);
  const last = pathFree.at(-1);
  const scoped = entries.flatMap((entry, at) => entry.path === null ? [] : [{
    url: entry.url, user: entry.user, file: entry.file, overridden: pathFree.some((later) => entries.indexOf(later) > at),
  }]);
  return { pushUser: last?.user ?? null, pushFile: last?.file ?? null, scopedUsernames: scoped };
}

interface GithubUsername {
  readonly url: string;
  readonly path: string | null;
  readonly user: string;
  readonly file: string;
}

/**
 * A username entry that applies to github.com over https: the bare key, or a URL git matches
 * against `https://github.com/...` (host in any case, a trailing slash, no user part; measured).
 */
function forGithub(entry: ConfigEntry): GithubUsername[] {
  if (entry.key === 'credential.username') return [{ url: GITHUB, path: null, user: entry.value, file: entry.file }];
  const url = entry.key.slice('credential.'.length, -'.username'.length);
  const found = /^https:\/\/github\.com(\/(.*))?$/i.exec(url);
  if (!found) return [];
  const path = found[2] ? found[2] : null;
  return [{ url, path, user: entry.value, file: entry.file }];
}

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
 * How to make such a clone refuse to commit instead: optional (pinning each clone is the fix),
 * printed and never run; null when it already refuses. useConfigOnly alone changes nothing
 * while a default email is set. `showPath` draws the file as the caller shows paths.
 */
export function refuseAdvice(machine: MachineDefault, showPath: (path: string) => string = (path) => path): string | null {
  if (!machine.email && machine.useConfigOnly) return null;
  const turnOn = copyableCommand(['git', 'config', '--global', 'user.useConfigOnly', 'true']) ?? '';
  const lead = "optional: to make a clone repown hasn't pinned refuse to commit instead: ";
  if (!machine.email) return lead + turnOn;
  const where = machine.emailFile ? 'remove user.email from ' + showPath(machine.emailFile) : 'stop setting user.email for every command';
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
