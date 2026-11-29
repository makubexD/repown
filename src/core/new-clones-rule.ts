// The rule that makes a new clone commit and sign in as its owner's account, planned, written
// and removed through git itself (ADR-037). Two places are written, and only after the caller
// has shown the plan: a new `~/.gitconfig-<login>` file, and `includeIf` rules in the global
// git config, which `git config --global` appends at the end, where they are read last
// (measured). What it added is the only thing it removes.

import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Git } from './git.ts';
import type { MachineDefault } from './machine-default.ts';
import { FORMS, readNewClones, ruleCondition, wrongForms, type NewClones } from './new-clones.ts';
import { err, ok, type Result } from './result.ts';
import { gitIgnoresHasconfig } from './version.ts';

type KeyValue = readonly [key: string, value: string];

export interface RulePlan {
  readonly login: string;
  /** The file to create, as an absolute path. */
  readonly file: string;
  /** Its content, as git lists it. */
  readonly values: readonly KeyValue[];
  /** False when the file is already there with exactly these values. */
  readonly writeFile: boolean;
  /** One `includeIf.<condition>.path` key per URL form whose answer is wrong. */
  readonly rules: readonly string[];
}

export type Planned =
  | { readonly kind: 'nothing' }
  | { readonly kind: 'plan'; readonly plan: RulePlan }
  | { readonly kind: 'refused'; readonly reason: string };

/** The rule's `path` value: git expands `~/` from the home folder. */
export function shownFile(login: string): string {
  return '~/.gitconfig-' + login;
}

/** The identity and the github.com username a new clone of this account's repository gets. */
export function ruleValues(entry: Pick<NewClones, 'login' | 'name' | 'email'>): KeyValue[] {
  return [['user.name', entry.name], ['user.email', entry.email], ['credential.https://github.com.username', entry.login]];
}

type Default = Pick<MachineDefault, 'email' | 'emailFile'>;

/** Why no file can change the answer: a value set for every command outranks them all. Null when one can. */
export function cantApply(machine: Default): string | null {
  return machine.email && !machine.emailFile
    ? 'the default address is set for every git command (-c or GIT_CONFIG_*), which outranks any file'
    : null;
}

/** What `on` would write for this account, why it can't, or that nothing is wrong. Read-only. */
export async function planRule(entry: NewClones, machine: Default, git: Git): Promise<Planned> {
  if (!entry.answers.ok) return refused('git could not be asked who its new clones commit as (' + entry.answers.error + ')');
  const wrong = wrongForms(entry);
  if (wrong.length === 0) return { kind: 'nothing' };
  const blocked = cantApply(machine) ?? (gitIgnoresHasconfig(await git.version() ?? '') ? 'this git is older than 2.36, which ignores the rule' : null);
  if (blocked) return refused(blocked);
  const home = await git.homeDir();
  if (!home) return refused('git could not say where your home folder is');
  const rules = wrong.map(({ form }) => 'includeIf.' + ruleCondition(form, entry.login) + '.path');
  return withFile(entry, join(home, '.gitconfig-' + entry.login), rules, git);
}

function refused(reason: string): Planned {
  return { kind: 'refused', reason };
}

/** Refuses a file with other content, and a rule for the same URL that includes another file. */
async function withFile(entry: NewClones, file: string, rules: readonly string[], git: Git): Promise<Planned> {
  const values = ruleValues(entry);
  const state = await fileState(file, values, git);
  if (state === 'other') return refused(file + ' exists with other content');
  for (const key of rules) {
    const taken = (await git.getAllConfigRaw(key, 'global')).find((value) => value !== shownFile(entry.login));
    if (taken !== undefined) return refused('a rule for ' + key.slice('includeIf.hasconfig:remote.*.url:'.length, -'/**.path'.length) + ' already includes ' + taken);
  }
  return { kind: 'plan', plan: { login: entry.login, file, values, writeFile: state === 'absent', rules } };
}

type FileState = 'absent' | 'ours' | 'other';

/** Whether the file is there, and whether it holds exactly what repown writes for this account. */
async function fileState(file: string, values: readonly KeyValue[], git: Git): Promise<FileState> {
  if (!(await exists(file))) return 'absent';
  const held = await git.fileEntries(file);
  if (!held.ok) return 'other';
  const text = (pairs: readonly KeyValue[]): string => pairs.map(([key, value]) => key + '\n' + value).sort().join('\0');
  return text(held.value) === text(values) ? 'ours' : 'other';
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    // Not there, or not readable: either way there is no file of ours to compare with.
    return false;
  }
}

/**
 * Writes the plan, then asks git again: a rule that did not make new clones commit as the
 * account is removed, and that is an error. Any write that fails undoes the ones before it.
 */
export async function applyRule(plan: RulePlan, entry: NewClones, git: Git): Promise<Result<void>> {
  const written = await write(plan, git);
  if (!written.ok) return undone(plan, entry, git, written.error);
  const [after] = await readNewClones({ accounts: { [entry.login]: { name: entry.name, email: entry.email } }, unreadable: [] });
  if (after && after.answers.ok && wrongForms(after).length === 0) return ok(undefined);
  return undone(plan, entry, git, 'new clones still would not commit as ' + entry.email + ' with the rule in place');
}

async function write(plan: RulePlan, git: Git): Promise<Result<void>> {
  if (plan.writeFile) {
    for (const [key, value] of plan.values) {
      if (!(await git.addConfig(key, value, { file: plan.file }))) return err('could not write ' + plan.file);
    }
  }
  for (const key of plan.rules) {
    if (!(await git.setConfig(key, shownFile(plan.login), 'global'))) return err('could not write the global git config');
  }
  return ok(undefined);
}

/** Takes back what this run wrote: its rules, and the file only if this run created it. */
async function undone(plan: RulePlan, entry: NewClones, git: Git, reason: string): Promise<Result<never>> {
  for (const key of plan.rules) await dropRule(key, entry.login, git);
  if (plan.writeFile && await fileState(plan.file, plan.values, git) === 'ours') await rm(plan.file, { force: true });
  return err(reason + '; what was written has been removed');
}

/** Removes the rule only while it still includes repown's file. True when it removed one. */
async function dropRule(key: string, login: string, git: Git): Promise<boolean> {
  const held = await git.getAllConfigRaw(key, 'global');
  if (held.length !== 1 || held[0] !== shownFile(login)) return false;
  return git.unsetConfig(key, 'global');
}

export interface Removal {
  /** The rules that include repown's file for this account. */
  readonly rules: readonly string[];
  readonly file: string | null;
  /** `ours`: removed with the rules. `other`: left, its content is no longer what repown wrote. */
  readonly fileState: FileState;
}

/** What `off` would remove for this account. Read-only. */
export async function planRemoval(entry: Pick<NewClones, 'login' | 'name' | 'email'>, git: Git): Promise<Removal> {
  const keys = FORMS.map((form) => 'includeIf.' + ruleCondition(form, entry.login) + '.path');
  const held = await Promise.all(keys.map((key) => git.getAllConfigRaw(key, 'global')));
  const rules = keys.filter((_, at) => held[at]!.length === 1 && held[at]![0] === shownFile(entry.login));
  const home = await git.homeDir();
  const file = home ? join(home, '.gitconfig-' + entry.login) : null;
  return { rules, file, fileState: file ? await fileState(file, ruleValues(entry), git) : 'absent' };
}

/** Removes what `planRemoval` listed. An error names what could not be removed. */
export async function removeRule(removal: Removal, login: string, git: Git): Promise<Result<void>> {
  for (const key of removal.rules) {
    if (!(await dropRule(key, login, git))) return err('could not remove a rule from the global git config');
  }
  if (removal.file && removal.fileState === 'ours') await rm(removal.file, { force: true });
  return ok(undefined);
}
