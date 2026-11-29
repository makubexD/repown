// The rule that makes a new clone commit and sign in as its owner's account, planned, written
// and removed through git itself (ADR-037). Two places are written, and only after the caller
// has shown the plan: a new `~/.gitconfig-<login>` file, and `includeIf` rules in the global
// git config, which `git config --global` appends at the end, where they are read last
// (measured). A run takes back only what that run added, and `off` only what the global file
// itself holds: a rule or a file it can't vouch for is left, and said.

import { rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Git } from './git.ts';
import type { MachineDefault } from './machine-default.ts';
import { FORMS, PREFIX, readNewClones, ruleCondition, wrongForms, type CloneForm, type NewClones } from './new-clones.ts';
import { err, ok, type Result } from './result.ts';
import { gitIgnoresHasconfig } from './version.ts';

type KeyValue = readonly [key: string, value: string];

const USERNAME_KEY = 'credential.https://github.com.username';

export interface RulePlan {
  readonly login: string;
  /** The file to create, as an absolute path. */
  readonly file: string;
  /** Its content, as git lists it. */
  readonly values: readonly KeyValue[];
  /** False when the file is already there with exactly these values. */
  readonly writeFile: boolean;
  /** Rule keys this run adds: the only ones a failed run removes. */
  readonly add: readonly string[];
  /** Rule keys already in the global file with repown's path, but read too early: moved to the end. */
  readonly move: readonly string[];
}

export type Planned =
  | { readonly kind: 'nothing' }
  | { readonly kind: 'plan'; readonly plan: RulePlan }
  | { readonly kind: 'refused'; readonly reason: string };

/** The rule's `path` value: git expands `~/` from the home folder. */
export function shownFile(login: string): string {
  return '~/.gitconfig-' + login;
}

/** The config key of the rule for one URL form of one account. */
export function ruleKey(form: CloneForm, login: string): string {
  return 'includeIf.' + ruleCondition(form, login) + '.path';
}

/** The URL prefix a rule key is for, as a user reads it: `https://github.com/octocat`. */
export function ruleUrl(key: string): string {
  return key.slice('includeIf.hasconfig:remote.*.url:'.length, -'/**.path'.length);
}

/** The identity and the github.com username a new clone of this account's repository gets. */
export function ruleValues(entry: Pick<NewClones, 'login' | 'name' | 'email'>): KeyValue[] {
  return [['user.name', entry.name], ['user.email', entry.email], [USERNAME_KEY, entry.login]];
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
  const blocked = cantApply(machine) ?? unwritable(entry) ?? (gitIgnoresHasconfig(await git.version() ?? '') ? 'this git is older than 2.36, which ignores the rule' : null);
  if (blocked) return refused(blocked);
  const home = await git.homeDir();
  if (!home) return refused('git could not say where your home folder is');
  const file = join(home, '.gitconfig-' + entry.login);
  const state = await fileState(file, ruleValues(entry), git);
  if (state === 'other') return refused(file + ' exists with other content (repown new-clones off ' + entry.login + ' removes one repown wrote)');
  return withRules(entry, { file, writeFile: state === 'absent' }, wrong.map(({ form }) => ruleKey(form, entry.login)), git);
}

function refused(reason: string): Planned {
  return { kind: 'refused', reason };
}

/** A value no process argument can carry: said up front, so nothing is half-written. */
function unwritable(entry: NewClones): string | null {
  return [entry.name, entry.email].some((value) => value.includes('\0')) ? 'its recorded name or address holds a character git can\'t store' : null;
}

/**
 * Sorts each rule key: added when the global file has none, moved to the end when it holds
 * repown's path already (read too early to win), refused when it includes another file or is
 * set more than once. Ownership is read from the global file itself, never a file it includes.
 */
async function withRules(entry: NewClones, target: Pick<RulePlan, 'file' | 'writeFile'>, keys: readonly string[], git: Git): Promise<Planned> {
  const add: string[] = [];
  const move: string[] = [];
  for (const key of keys) {
    const own = await git.globalValues(key);
    if (!own.ok) return refused('the global git config could not be read (' + own.error + ')');
    const other = [...own.value, ...await git.getAllConfigRaw(key, 'global')].find((value) => value !== shownFile(entry.login));
    if (other !== undefined) return refused('a rule for ' + ruleUrl(key) + ' already includes ' + other);
    if (own.value.length > 1) return refused('the rule for ' + ruleUrl(key) + ' is set more than once in the global git config');
    (own.value.length === 1 ? move : add).push(key);
  }
  return { kind: 'plan', plan: { login: entry.login, ...target, values: ruleValues(entry), add, move } };
}

type FileState = 'absent' | 'ours' | 'other';

/** Whether the file is there, and whether it holds exactly these values. */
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

/** Deletes a file repown wrote; false when it is still there (Windows can hold a new file briefly). */
async function removeFile(file: string): Promise<boolean> {
  try {
    await rm(file, { force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // Reported by the caller through the return value: the file is named to the user.
  }
  return !(await exists(file));
}

export interface Applied {
  /** git now sends this account as the github.com username for an https clone of its repository. */
  readonly signsIn: boolean;
}

/**
 * Writes the plan, then asks git again: a rule that did not make new clones commit as the
 * account is taken back, and that is an error. A write that fails, or throws, takes back the
 * ones before it.
 */
export async function applyRule(plan: RulePlan, entry: NewClones, git: Git): Promise<Result<Applied>> {
  const written = await write(plan, git);
  if (!written.ok) return takenBack(plan, git, written.error);
  const [after] = await readNewClones({ accounts: { [entry.login]: { name: entry.name, email: entry.email } }, unreadable: [] });
  if (!after || !after.answers.ok || wrongForms(after).length > 0) {
    return takenBack(plan, git, 'new clones still would not commit as ' + entry.email + ' with the rule in place');
  }
  const sent = await git.usernameWithRemote(PREFIX.https + entry.login + '/repository.git');
  return ok({ signsIn: sent.ok && sent.value?.toLowerCase() === entry.login.toLowerCase() });
}

async function write(plan: RulePlan, git: Git): Promise<Result<void>> {
  try {
    if (plan.writeFile && !(await createFile(plan, git))) return err('could not write ' + plan.file);
    for (const key of plan.move) {
      if (!(await git.unsetGlobal(key))) return err('could not move a rule in the global git config');
    }
    for (const key of [...plan.move, ...plan.add]) {
      if (!(await git.setConfig(key, shownFile(plan.login), 'global'))) return err('could not write the global git config');
    }
    return ok(undefined);
  } catch (cause) {
    return err('could not write: ' + (cause instanceof Error ? cause.message : String(cause)));
  }
}

/** Written beside the target and renamed into place, so the file is whole or absent, never partial. */
async function createFile(plan: RulePlan, git: Git): Promise<boolean> {
  const draft = plan.file + '.repown-new';
  if (!(await removeFile(draft))) return false;
  for (const [key, value] of plan.values) {
    if (!(await git.addConfig(key, value, { file: draft }))) { await removeFile(draft); return false; }
  }
  await rename(draft, plan.file);
  return true;
}

/**
 * Takes back what this run wrote and nothing else: the rules it added, the file it created
 * and its draft. A rule it moved was there before, so it is put back if the move lost it.
 */
async function takenBack(plan: RulePlan, git: Git, reason: string): Promise<Result<never>> {
  let clean = true;
  for (const key of plan.add) {
    const own = await git.globalValues(key);
    if (own.ok && own.value.length === 1 && own.value[0] === shownFile(plan.login)) clean = await git.unsetGlobal(key) && clean;
  }
  for (const key of plan.move) {
    const own = await git.globalValues(key);
    if (own.ok && own.value.length === 0) clean = await git.setConfig(key, shownFile(plan.login), 'global') && clean;
  }
  if (plan.writeFile) clean = await removeFile(plan.file + '.repown-new') && await removeFile(plan.file) && clean;
  return err(reason + (clean ? '; what this run wrote has been removed' : '; not everything could be undone: check ' + plan.file + ' and your global git config'));
}

/** `ours`: deleted with the rules. `other`: left, repown can't vouch for it. `used`: left, a rule outside the global file includes it. */
export type RemovalFile = 'absent' | 'ours' | 'other' | 'used';

export interface Removal {
  readonly login: string;
  /** The rules the global file itself holds with repown's path for this account. */
  readonly rules: readonly string[];
  readonly file: string;
  readonly fileState: RemovalFile;
}

/** What `off` would remove for this login. Read-only; an error when git could not be read. */
export async function planRemoval(login: string, git: Git): Promise<Result<Removal>> {
  const rules: string[] = [];
  let elsewhere = false;
  for (const key of FORMS.map((form) => ruleKey(form, login))) {
    const own = await git.globalValues(key);
    if (!own.ok) return err('the global git config could not be read (' + own.error + ')');
    const mine = own.value.filter((value) => value === shownFile(login)).length;
    if (mine === 1 && own.value.length === 1) rules.push(key);
    elsewhere ||= (await git.getAllConfigRaw(key, 'global')).filter((value) => value === shownFile(login)).length > mine || (mine > 0 && own.value.length > 1);
  }
  // Asked after the config was read: an unreadable config is the reason to give, not this.
  const home = await git.homeDir();
  if (!home) return err('git could not say where your home folder is');
  const file = join(home, '.gitconfig-' + login);
  return ok({ login, rules, file, fileState: await removalFile(file, login, elsewhere, git) });
}

/**
 * Whether `off` may delete the file: only one with the three keys repown writes and this
 * login as its username (the recorded name or address may have changed since), and only when
 * no rule outside the global file still includes it.
 */
async function removalFile(file: string, login: string, elsewhere: boolean, git: Git): Promise<RemovalFile> {
  if (!(await exists(file))) return 'absent';
  const held = await git.fileEntries(file);
  if (!held.ok) return 'other';
  const keys = held.value.map(([key]) => key).sort().join(' ');
  const wanted = ['user.name', 'user.email', USERNAME_KEY].sort().join(' ');
  const username = held.value.find(([key]) => key === USERNAME_KEY)?.[1];
  if (keys !== wanted || username !== login) return 'other';
  return elsewhere ? 'used' : 'ours';
}

/** Removes what `planRemoval` listed. An error names what could not be removed. */
export async function removeRule(removal: Removal, git: Git): Promise<Result<void>> {
  for (const key of removal.rules) {
    if (!(await git.unsetGlobal(key))) return err('could not remove the rule for ' + ruleUrl(key) + ' from the global git config');
  }
  if (removal.fileState === 'ours' && !(await removeFile(removal.file))) return err('could not delete ' + removal.file);
  return ok(undefined);
}
