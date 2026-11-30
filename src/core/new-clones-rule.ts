// The rule that makes a new clone commit as its owner's account, planned, written and removed
// through git itself (ADR-037). Two places are written, and only after the caller has shown
// the plan: a new `~/.gitconfig-<login>` file, and `includeIf` rules in the global git config,
// which `git config --global` appends at the end, where they are read last (measured).
//
// What keeps it safe: a run takes back only what that run wrote (tracked as it writes, never
// inferred from the plan); every read that decides a write or a deletion is a Result, and a
// read that failed refuses; `off` removes only rules the global file itself holds, and deletes
// the file only when nothing git reads still includes it.

import { rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { ConfigEntry, Git } from './git.ts';
import type { MachineDefault } from './machine-default.ts';
import { FORMS, readNewClones, ruleCondition, wrongForms, type CloneForm, type NewClones } from './new-clones.ts';
import { err, ok, type Result } from './result.ts';
import { gitIgnoresHasconfig } from './version.ts';

type KeyValue = readonly [key: string, value: string];

const USERNAME_KEY = 'credential.https://github.com.username';
/** Every key through which git includes a file. */
const INCLUDES = '^(include|includeif\\..*)\\.path$';

export interface RulePlan {
  readonly login: string;
  /** The file to create, as an absolute path. */
  readonly file: string;
  /** Its content, as git lists it. */
  readonly values: readonly KeyValue[];
  /** False when the file is already there with exactly these values. */
  readonly writeFile: boolean;
  /** Rule keys this run adds. */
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

/** git prints a key's section in lower case and keeps its subsection: compared that way. */
function sameKey(a: string, b: string): boolean {
  const plain = (key: string): string => key.replace(/^includeif\./i, 'includeif.');
  return plain(a) === plain(b);
}

/**
 * Sorts each rule key: added when the global file has none, moved to the end when it holds
 * repown's path already (read too early to win), refused when any file git reads includes
 * another path for it, or the global file sets it more than once. What a write would touch is
 * read from the global file itself, never a file it includes.
 */
async function withRules(entry: NewClones, target: Pick<RulePlan, 'file' | 'writeFile'>, keys: readonly string[], git: Git): Promise<Planned> {
  const everywhere = await git.effectiveEntries(INCLUDES);
  if (!everywhere.ok) return refused('your git config could not be read (' + everywhere.error + ')');
  const add: string[] = [];
  const move: string[] = [];
  for (const key of keys) {
    const own = await git.globalValues(key);
    if (!own.ok) return refused('the global git config could not be read (' + own.error + ')');
    const other = [...own.value, ...everywhere.value.filter((held) => sameKey(held.key, key)).map((held) => held.value)].find((value) => value !== shownFile(entry.login));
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

/** What a run has written so far: the only things it takes back. */
interface Written {
  created: boolean;
  readonly added: string[];
  /** Moved rules that were unset and not yet written back. */
  readonly lost: string[];
}

/**
 * Writes the plan, then asks git again: a rule that did not make new clones commit as the
 * account is taken back, and that is an error. A write that fails, or throws, takes back the
 * ones before it.
 */
export async function applyRule(plan: RulePlan, entry: NewClones, git: Git): Promise<Result<void>> {
  const done: Written = { created: false, added: [], lost: [] };
  const written = await write(plan, done, git);
  if (!written.ok) return takenBack(plan, done, git, written.error);
  const [after] = await readNewClones({ accounts: { [entry.login]: { name: entry.name, email: entry.email } }, unreadable: [] });
  if (after && after.answers.ok && wrongForms(after).length === 0) return ok(undefined);
  return takenBack(plan, done, git, 'new clones still would not commit as ' + entry.email + ' with the rule in place');
}

async function write(plan: RulePlan, done: Written, git: Git): Promise<Result<void>> {
  try {
    if (plan.writeFile) {
      if (!(await createFile(plan, git))) return err('could not write ' + plan.file);
      done.created = true;
    }
    return await writeRules(plan, done, git);
  } catch (cause) {
    return err('could not write: ' + (cause instanceof Error ? cause.message : String(cause)));
  }
}

/** One rule at a time, so a move never leaves more than one rule unset. */
async function writeRules(plan: RulePlan, done: Written, git: Git): Promise<Result<void>> {
  const set = (key: string): Promise<boolean> => git.setConfig(key, shownFile(plan.login), 'global');
  for (const key of plan.move) {
    if (!(await git.unsetGlobal(key))) return err('could not move a rule in the global git config');
    done.lost.push(key);
    if (!(await set(key))) return err('could not write the global git config');
    done.lost.pop();
  }
  for (const key of plan.add) {
    if (!(await set(key))) return err('could not write the global git config');
    done.added.push(key);
  }
  return ok(undefined);
}

/**
 * Written beside the target and renamed into place, so the file is whole or absent, never
 * partial. False when a file appeared there since the plan: it is not repown's to replace.
 */
async function createFile(plan: RulePlan, git: Git): Promise<boolean> {
  const draft = plan.file + '.repown-new';
  if (await exists(plan.file) || !(await removeFile(draft))) return false;
  for (const [key, value] of plan.values) {
    if (!(await git.addConfig(key, value, { file: draft }))) { await removeFile(draft); return false; }
  }
  await rename(draft, plan.file);
  return true;
}

/** Takes back what `done` records and nothing else. A read that fails is not "clean". */
async function takenBack(plan: RulePlan, done: Written, git: Git, reason: string): Promise<Result<never>> {
  let clean = await removeFile(plan.file + '.repown-new');
  for (const key of done.added) {
    const own = await git.globalValues(key);
    const ours = own.ok && own.value.length === 1 && own.value[0] === shownFile(plan.login);
    clean = ours && await git.unsetGlobal(key) && clean;
  }
  for (const key of done.lost) clean = await git.setConfig(key, shownFile(plan.login), 'global') && clean;
  if (done.created) clean = await removeFile(plan.file) && clean;
  return err(reason + (clean ? '; what this run wrote has been removed' : '; not everything could be undone: check ' + plan.file + ' and your global git config'));
}

export interface Removal {
  readonly login: string;
  readonly home: string;
  readonly file: string;
  /** The rules the global file itself holds with repown's path for this account. */
  readonly rules: readonly string[];
  /** `ours`: the three keys repown writes, with this login. `other`: repown can't vouch for it. */
  readonly fileState: FileState;
  /** Config files with another rule that includes the file: while any does, the file stays. */
  readonly includedBy: readonly string[];
}

/** What `off` would remove for this login. Read-only; an error when git could not be read. */
export async function planRemoval(login: string, git: Git): Promise<Result<Removal>> {
  const rules: string[] = [];
  for (const key of FORMS.map((form) => ruleKey(form, login))) {
    const own = await git.globalValues(key);
    if (!own.ok) return err('the global git config could not be read (' + own.error + ')');
    if (own.value.length === 1 && own.value[0] === shownFile(login)) rules.push(key);
  }
  // Asked after the config was read: an unreadable config is the reason to give, not this.
  const home = await git.homeDir();
  if (!home) return err('git could not say where your home folder is');
  const file = join(home, '.gitconfig-' + login);
  const including = await references(file, home, git);
  if (!including.ok) return err('your git config could not be read (' + including.error + ')');
  return ok({ login, home, file, rules, fileState: await removalFile(file, login, git), includedBy: filesBeyond(including.value, rules) });
}

/** Every include rule, in any file git reads, whose path is this file. */
async function references(file: string, home: string, git: Git): Promise<Result<ConfigEntry[]>> {
  const all = await git.effectiveEntries(INCLUDES);
  if (!all.ok) return all;
  const same = (path: string): string => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
  const expanded = (value: string): string => value.startsWith('~/') ? join(home, value.slice(2)) : value;
  return ok(all.value.filter((entry) => same(expanded(entry.value)) === same(file)));
}

/** The files holding a reference other than the rules `off` removes (one entry per rule). */
function filesBeyond(entries: readonly ConfigEntry[], rules: readonly string[]): string[] {
  const left = [...entries];
  for (const key of rules) {
    const at = left.findIndex((entry) => sameKey(entry.key, key));
    if (at >= 0) left.splice(at, 1);
  }
  return [...new Set(left.map((entry) => entry.file))];
}

/**
 * Whether the file is one repown wrote: exactly the three keys, with this login as the
 * username (the recorded name or address may have changed since).
 */
async function removalFile(file: string, login: string, git: Git): Promise<FileState> {
  if (!(await exists(file))) return 'absent';
  const held = await git.fileEntries(file);
  if (!held.ok) return 'other';
  const keys = held.value.map(([key]) => key).sort().join(' ');
  const wanted = ['user.name', 'user.email', USERNAME_KEY].sort().join(' ');
  const username = held.value.find(([key]) => key === USERNAME_KEY)?.[1];
  return keys === wanted && username === login ? 'ours' : 'other';
}

export interface Removed {
  readonly rules: number;
  readonly deleted: boolean;
  /** Files with a rule that still includes the file, read after the rules were removed. */
  readonly includedBy: readonly string[];
}

/**
 * Removes the rules, then looks again: the file is deleted only when it is repown's and
 * nothing git reads includes it any more. An error names what could not be done.
 */
export async function removeRule(removal: Removal, git: Git): Promise<Result<Removed>> {
  for (const key of removal.rules) {
    if (!(await git.unsetGlobal(key))) return err('could not remove the rule for ' + ruleUrl(key) + ' from the global git config');
  }
  const kept = { rules: removal.rules.length, deleted: false };
  if (removal.fileState !== 'ours') return ok({ ...kept, includedBy: removal.includedBy });
  const including = await references(removal.file, removal.home, git);
  if (!including.ok) return err('the rules were removed, but ' + removal.file + ' was kept: what still includes it could not be read (' + including.error + ')');
  if (including.value.length > 0) return ok({ ...kept, includedBy: [...new Set(including.value.map((entry) => entry.file))] });
  if (!(await removeFile(removal.file))) return err('the rules were removed, but ' + removal.file + ' could not be deleted');
  return ok({ rules: removal.rules.length, deleted: true, includedBy: [] });
}
