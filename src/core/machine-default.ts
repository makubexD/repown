// What a clone repown hasn't pinned commits as, read once for doctor and the start screen
// (ADR-033). Read-only: global, then system, includes followed (ADR-030); never the clone's
// own config, since the question is what a clone WITHOUT a pin gets.

import type { Git, ConfigEntry, ConfigScope } from './git.ts';
import type { Registry } from './registry.ts';
import { hostileSet } from './guard/check.ts';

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
  /** The file the email comes from; null when there is no email. */
  readonly emailFile: string | null;
  /** On, a clone with no email of its own can't commit at all. */
  readonly useConfigOnly: boolean;
  readonly includeIfs: readonly IncludeIf[];
  /** The variables the guard refuses that are set in this shell: names only. */
  readonly env: readonly string[];
}

const SCOPES: readonly ConfigScope[] = ['global', 'system'];

export async function readMachineDefault(git: Git, env: NodeJS.ProcessEnv = process.env): Promise<MachineDefault> {
  const [global, system] = await Promise.all(SCOPES.map((scope) => git.configOrigins('^(user\\.(name|email)|includeif\\..*\\.path)$', scope)));
  const entries = [...global!, ...system!];
  const email = lastOf(global!, 'user.email') ?? lastOf(system!, 'user.email');
  const name = lastOf(global!, 'user.name') ?? lastOf(system!, 'user.name');
  return {
    name: name?.value ?? null,
    email: email?.value ?? null,
    emailFile: email?.file ?? null,
    useConfigOnly: await configOnly(git),
    includeIfs: entries.flatMap(includeIf),
    env: hostileSet(env),
  };
}

/** The recorded account whose commit email this is, ignoring case; null when none is. */
export function ownerOfEmail(email: string | null, registry: Registry): string | null {
  if (!email) return null;
  const wanted = email.toLowerCase();
  const found = Object.entries(registry.accounts).find(([, account]) => account.email.toLowerCase() === wanted);
  return found ? found[0] : null;
}

/** git reads a scope's file top to bottom, so its last value of a key wins. */
function lastOf(entries: readonly ConfigEntry[], key: string): ConfigEntry | undefined {
  return entries.filter((entry) => entry.key === key).at(-1);
}

async function configOnly(git: Git): Promise<boolean> {
  return (await git.getBoolConfig('user.useConfigOnly', 'global')) ?? (await git.getBoolConfig('user.useConfigOnly', 'system')) ?? false;
}

/** `includeif.<condition>.path`: git lowercases the section and the name, never the condition. */
function includeIf(entry: ConfigEntry): IncludeIf[] {
  if (!entry.key.startsWith('includeif.') || !entry.key.endsWith('.path')) return [];
  return [{ condition: entry.key.slice('includeif.'.length, -'.path'.length), path: entry.value, file: entry.file }];
}
