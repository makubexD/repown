// Pure: the summary, the menu and the clone list, and the command an action
// stands for. Drawing and running live in home-run.ts.

import { relative } from 'node:path';
import { registryPath, type Registry } from '../core/registry.ts';
import type { Result } from '../core/result.ts';
import type { Choice } from './engine.ts';
import { HOME_DEPTH, type HomeClone, type HomeState } from './home-context.ts';
import {
  BATCH_EACH, BATCH_INTRO, BATCH_SETUP, BATCH_SIGNIN, batchConflicted, batchHint, batchLeftOut,
  CD_NOTE, CHECK_MACHINE, HELPER_LINE, HINT_ACCOUNT, HINT_DOCTOR, HINT_FIX, HINT_NEW_CLONES, NEW_CLONES,
  HINT_REMOVE, NONE_RECORDED, NOT_SET_UP, QUIT, RECORD_ACCOUNT, REMOVE_ACCOUNT, SET_UP, SETUP_CLONE, SHOW_HELP, STOP_GH,
  clonesNone, clonesOthers, clonesOwned, clonesReady, clonesSome, couldNotRead, defaultLine, moreClones, newClonesNote, notSetUpOwned, recordedLine, setupHint, shellLine, unreadableLine,
} from './home-text.ts';
import { ownerOfEmail, withoutEmail } from '../core/machine-default.ts';
import { askedAbout } from '../core/new-clones.ts';
import { addAccountArgv, printable, type NewAccount } from './setup-flow.ts';

/** Shown choices. `back` returns to the menu; the others run a command or leave. */
export const MENU = {
  setup: 'setup', batch: 'batch', newClones: 'new-clones', fix: 'fix', account: 'account', remove: 'remove', doctor: 'doctor', help: 'help', quit: 'quit',
} as const;

export const BACK = 'back';

const LIST_CAP = 20;

export type HomeAction =
  | { readonly kind: 'setup'; readonly path: string }
  | { readonly kind: 'fix' }
  | { readonly kind: 'newClones' }
  | ({ readonly kind: 'account' } & NewAccount)
  | { readonly kind: 'remove'; readonly login: string }
  | { readonly kind: 'doctor' };

export interface CloneList {
  readonly clones: readonly Choice[];
  readonly more: string | null;
}

export function summaryLines(home: HomeState): string[] {
  return [
    row('Accounts', accountsText(home.registry)),
    ...(home.ghIsHelper ? [row('Helper', HELPER_LINE)] : []),
    ...defaultLines(home),
    ...(home.machine.env.length > 0 ? [row('Shell', shellLine(home.machine.env))] : []),
    ...clonesLines(home),
  ];
}

/** Read-only (ADR-033): the address is the user's own, shown in their own terminal. */
function defaultText(home: HomeState): string {
  const { email } = home.machine;
  if (!email) return 'none set: ' + withoutEmail(home.machine);
  const owner = home.registry.ok ? ownerOfEmail(email, home.registry.value) : undefined;
  return printable(defaultLine(email, owner));
}

function defaultLines(home: HomeState): string[] {
  const others = otherOwners(home);
  return [row('Default', defaultText(home)), ...(others.length > 0 ? [row('', newClonesNote(others.map(printable)))] : [])];
}

/**
 * The recorded accounts, other than the default address's own, that own a clone here not set
 * up, and that no `hasconfig` rule names (ADR-036): their next clone may start with the
 * default too. Only a pointer: doctor asks git, this screen starts no process for it.
 */
function otherOwners(home: HomeState): string[] {
  const { registry, machine } = home;
  if (!registry.ok || !machine.email || !ownerOfEmail(machine.email, registry.value)) return [];
  const owners = home.clones.filter((clone) => !clone.setUp).map((clone) => ownerAccount(clone, registry));
  return [...new Set(owners)].filter((login): login is string => login !== null && pointedAt(login, registry.value, machine)).sort();
}

/**
 * An account doctor would ask git about (so "doctor checks" is true), whose address is not
 * the default, and whose login no `hasconfig` rule holds as an owner (`/login/` or `:login/`).
 */
function pointedAt(login: string, registry: Registry, machine: HomeState['machine']): boolean {
  const account = registry.accounts[login];
  if (!account || !askedAbout(login, account)) return false;
  if (account.email.toLowerCase() === machine.email?.toLowerCase()) return false;
  const owner = ['/' + login + '/', ':' + login + '/'];
  return !machine.includeIfs.some((rule) => rule.condition.startsWith('hasconfig:') && owner.some((part) => rule.condition.includes(part)));
}

export function homeNote(home: HomeState): string | null {
  return home.clones.length === 0 ? CD_NOTE : null;
}

export function menuItems(home: HomeState): Choice[] {
  return [...setupItem(home), ...batchItem(home), ...newClonesItem(home), ...fixItem(home), RECORD, ...removeItem(home), ...AFTER_REMOVE];
}

/** A clone not set up that a recorded account owns, with that account as it is recorded. */
export interface OwnedClone {
  readonly path: string;
  readonly account: string;
}

/**
 * What the batch setup would run on (ADR-034): ADR-033's owned count, in path order, less any
 * clone already pinned to another account or holding another email of its own: setup's own
 * screen shows what it would replace, so those are set up one at a time.
 */
export function ownedPending(home: HomeState): OwnedClone[] {
  return ownedOf(home).filter((entry) => !entry.conflict).map(({ path, account }) => ({ path, account }));
}

interface Owned extends OwnedClone {
  readonly conflict: boolean;
}

function ownedOf(home: HomeState): Owned[] {
  const owned = home.clones.filter((clone) => !clone.setUp).flatMap((clone) => {
    const account = ownerAccount(clone, home.registry);
    return account ? [{ path: clone.path, account, conflict: conflicts(clone, account, home.registry) }] : [];
  });
  return owned.sort((a, b) => relative(home.cwd, a.path).localeCompare(relative(home.cwd, b.path)));
}

/** The clone already says it is someone else's: another pin, or another email of its own. */
function conflicts(clone: HomeClone, login: string, registry: Result<Registry>): boolean {
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  if (clone.pinnedTo && !same(clone.pinnedTo, login)) return true;
  const email = registry.ok ? registry.value.accounts[login]?.email : undefined;
  return !!clone.localEmail && !!email && !same(clone.localEmail, email);
}

/** A clone's path as the batch shows it: relative to this folder, escaped. */
export function shownPath(cwd: string, path: string): string {
  return printable(relative(cwd, path) || '.');
}

/** The review before anything runs: by account, up to LIST_CAP clones each, then the command. */
export function batchReview(home: HomeState): string[] {
  const owned = ownedPending(home);
  const accounts = [...new Set(owned.map((entry) => entry.account))].sort((a, b) => a.localeCompare(b));
  const lines = [BATCH_INTRO];
  for (const account of accounts) lines.push(...accountBlock(home.cwd, account, owned.filter((entry) => entry.account === account)));
  lines.push(BATCH_EACH);
  const conflicted = ownedOf(home).length - owned.length;
  const left = home.clones.filter((clone) => !clone.setUp).length - owned.length - conflicted;
  return [...lines, ...(conflicted > 0 ? [batchConflicted(conflicted)] : []), ...(left > 0 ? [batchLeftOut(left)] : [])];
}

function accountBlock(cwd: string, account: string, entries: readonly OwnedClone[]): string[] {
  const shown = entries.slice(0, LIST_CAP).map((entry) => '    ' + shownPath(cwd, entry.path));
  const more = entries.length > LIST_CAP ? ['    and ' + (entries.length - LIST_CAP) + ' more'] : [];
  return ['  ' + printable(account) + ' (' + entries.length + ')', ...shown, ...more];
}

/** Setup's own command for one clone: `--` before the account, so a dash-led login stays one. */
export function batchArgv(entry: OwnedClone): string[] {
  return ['setup', '--guard', '--auto-upstream', '--no-input', '--cwd=' + entry.path, '--', entry.account];
}

export interface BatchResult {
  readonly path: string;
  readonly code: number;
  /** The first thing in the way of the next push, read after the run; null when nothing is. */
  readonly blocker: string | null;
}

/** setup's exit code when Ctrl-C stopped its steps. */
export const INTERRUPTED = 130;

/**
 * How many were set up of those planned, then each clone with something in the way, each that
 * failed, the one interrupted, and that the sign-in was not checked: "set up" never claims more.
 */
export function batchSummary(results: readonly BatchResult[], cwd: string, planned: number): string[] {
  const by = (keep: (result: BatchResult) => boolean): BatchResult[] => results.filter(keep);
  const done = by((result) => result.code === 0);
  const blocked = done.filter((result) => result.blocker);
  const failed = by((result) => result.code !== 0 && result.code !== INTERRUPTED);
  const stopped = by((result) => result.code === INTERRUPTED);
  const extras = countsOf([[blocked.length, 'with something in the way of the next push'], [failed.length, 'failed'], [stopped.length, 'interrupted'], [planned - results.length, 'not run']]);
  return [
    'set up ' + done.length + ' of ' + planned + (planned === 1 ? ' clone' : ' clones') + (extras ? '; ' + extras : ''),
    ...blocked.map((result) => shownPath(cwd, result.path) + ': the next push will fail: ' + printable(result.blocker!) + ' (run repown in it)'),
    ...failed.map((result) => shownPath(cwd, result.path) + ': setup exited ' + result.code + ' (above): run repown in it'),
    ...stopped.map((result) => shownPath(cwd, result.path) + ': interrupted: run repown in it'),
    BATCH_SIGNIN,
  ];
}

function countsOf(counts: readonly (readonly [number, string])[]): string {
  return counts.filter(([count]) => count > 0).map(([count, what]) => count + ' ' + what).join(', ');
}

function batchItem(home: HomeState): Choice[] {
  const count = ownedPending(home).length;
  return count > 0 ? [{ value: MENU.batch, label: BATCH_SETUP, hint: batchHint(count) }] : [];
}

/** A recorded account's choice value; prefixed so no login (`back`, say) is ever another choice. */
const ACCOUNT_VALUE = 'account:';

export function accountOfChoice(value: string): string | null {
  return value.startsWith(ACCOUNT_VALUE) ? value.slice(ACCOUNT_VALUE.length) : null;
}

/** The recorded accounts, each with the name and email it commits as. */
export function accountChoices(home: HomeState): Choice[] {
  if (!home.registry.ok) return [];
  const accounts = home.registry.value.accounts;
  return Object.keys(accounts).sort().map((login) => ({
    value: ACCOUNT_VALUE + login, label: printable(login), hint: printable(accounts[login]!.name + ' <' + accounts[login]!.email + '>'),
  }));
}

export function listedClones(home: HomeState): CloneList {
  const ordered = orderClones(home);
  const shown = ordered.slice(0, LIST_CAP);
  const rest = ordered.length - shown.length;
  return { clones: shown.map((clone) => cloneChoice(home, clone)), more: rest > 0 ? moreClones(rest) : null };
}

/**
 * The command the action stands for. `--cwd=<path>` is how setup's own plans spell
 * it. `accounts add` is the very command setup runs for a new account: every answer
 * as a flag, and `--` before the login, so a login that starts with a dash stays the account.
 */
export function commandFor(action: HomeAction): readonly string[] {
  if (action.kind === 'setup') return ['setup', '--cwd=' + action.path];
  if (action.kind === 'fix') return ['fix'];
  if (action.kind === 'newClones') return ['new-clones', 'on'];
  if (action.kind === 'account') return addAccountArgv(action);
  if (action.kind === 'remove') return ['accounts', 'remove', '--', action.login];
  return ['doctor'];
}

function accountsText(registry: Result<Registry>): string {
  if (!registry.ok) return couldNotRead(registryPath());
  return accountsSummary(registry.value);
}

function accountsSummary(registry: Registry): string {
  const names = Object.keys(registry.accounts).sort();
  const unread = registry.unreadable.length;
  if (unread > 0) return unreadableLine(names.length, unread, registryPath());
  return names.length === 0 ? NONE_RECORDED : recordedLine(names.map(printable));
}

/** The clones not set up: how many a recorded account owns, and how many none does. */
export interface PendingSplit {
  readonly owned: number;
  readonly others: number;
}

/**
 * ADR-035. Nothing is owned when the registry could not be read: `others` is then only
 * "not known to be owned", so the row must not say whose those are.
 */
export function pendingSplit({ clones, registry }: HomeState): PendingSplit {
  const pending = clones.filter((clone) => !clone.setUp);
  const owned = pending.filter((clone) => ownerAccount(clone, registry) !== null).length;
  return { owned, others: pending.length - owned };
}

/** One row while nothing is owned, as before ADR-035; otherwise a line per group that has any. */
function clonesLines(home: HomeState): string[] {
  const total = home.clones.length;
  if (total === 0) return [row('Clones', clonesNone(HOME_DEPTH))];
  const { owned, others } = pendingSplit(home);
  const ready = total - owned - others;
  if (owned === 0) return [row('Clones', clonesSome(total, others, ready))];
  return [row('Clones', clonesReady(total, ready)), row('', clonesOwned(owned)), ...(others > 0 ? [row('', clonesOthers(others))] : [])];
}

/**
 * The recorded account that owns the push URL, as it is recorded: logins compare without case,
 * as hosts do, and an account recorded for one host never owns a clone on another.
 */
function ownerAccount(clone: HomeClone, registry: Result<Registry>): string | null {
  if (!clone.owner || !registry.ok) return null;
  const owner = clone.owner.toLowerCase();
  const found = Object.entries(registry.value.accounts).find(([login, account]) =>
    login.toLowerCase() === owner && (!account.host || account.host === clone.ownerHost));
  return found ? found[0] : null;
}

function setupItem(home: HomeState): Choice[] {
  if (home.clones.length === 0) return [];
  const { owned, others } = pendingSplit(home);
  return [{ value: MENU.setup, label: SETUP_CLONE, hint: setupHint(owned, others, home.clones.length) }];
}

/** Only when every entry reads: accounts remove refuses to rewrite a file it can't fully read. */
function removeItem(home: HomeState): Choice[] {
  if (!home.registry.ok || home.registry.value.unreadable.length > 0) return [];
  return accountChoices(home).length > 0 ? [{ value: MENU.remove, label: REMOVE_ACCOUNT, hint: HINT_REMOVE }] : [];
}

/** While the pointer under Default shows (ADR-036): the command asks git, and fixes what it finds (ADR-037). */
function newClonesItem(home: HomeState): Choice[] {
  return otherOwners(home).length > 0 ? [{ value: MENU.newClones, label: NEW_CLONES, hint: HINT_NEW_CLONES }] : [];
}

function fixItem(home: HomeState): Choice[] {
  if (!home.ghIsHelper) return [];
  return [{ value: MENU.fix, label: STOP_GH, hint: HINT_FIX }];
}

const RECORD: Choice = { value: MENU.account, label: RECORD_ACCOUNT, hint: HINT_ACCOUNT };

const AFTER_REMOVE: readonly Choice[] = [
  { value: MENU.doctor, label: CHECK_MACHINE, hint: HINT_DOCTOR },
  { value: MENU.help, label: SHOW_HELP },
  { value: MENU.quit, label: QUIT },
];

/** Not set up and owned by a recorded account first, then the other clones not set up, then those set up (ADR-035). */
function orderClones(home: HomeState): HomeClone[] {
  const group = (clone: HomeClone): string => clone.setUp ? '2' : ownerAccount(clone, home.registry) ? '0' : '1';
  const rank = (clone: HomeClone): string => group(clone) + relative(home.cwd, clone.path);
  return [...home.clones].sort((a, b) => rank(a).localeCompare(rank(b)));
}

function cloneChoice(home: HomeState, clone: HomeClone): Choice {
  return { value: clone.path, label: printable(relative(home.cwd, clone.path)), hint: cloneHint(home, clone) };
}

function cloneHint(home: HomeState, clone: HomeClone): string {
  if (clone.setUp) return SET_UP;
  const account = ownerAccount(clone, home.registry);
  return account ? notSetUpOwned(printable(account)) : NOT_SET_UP;
}

function row(label: string, value: string): string {
  return label.padEnd(10) + ' ' + value;
}
