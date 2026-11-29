// Pure: the summary, the menu and the clone list, and the command an action
// stands for. Drawing and running live in home-run.ts.

import { relative } from 'node:path';
import { registryPath, type Registry } from '../core/registry.ts';
import type { Result } from '../core/result.ts';
import type { Choice } from './engine.ts';
import { HOME_DEPTH, type HomeClone, type HomeState } from './home-context.ts';
import {
  BATCH_EACH, BATCH_INTRO, BATCH_SETUP, batchHint, batchLeftOut,
  CD_NOTE, CHECK_MACHINE, HELPER_LINE, HINT_ACCOUNT, HINT_DOCTOR, HINT_FIX,
  HINT_REMOVE, NONE_RECORDED, NOT_SET_UP, QUIT, RECORD_ACCOUNT, REMOVE_ACCOUNT, SET_UP, SETUP_CLONE, SHOW_HELP, STOP_GH,
  clonesNone, clonesSome, couldNotRead, defaultLine, moreClones, recordedLine, setupHint, shellLine, unreadableLine,
} from './home-text.ts';
import { ownerOfEmail, withoutEmail } from '../core/machine-default.ts';
import { addAccountArgv, printable, type NewAccount } from './setup-flow.ts';

/** Shown choices. `back` returns to the menu; the others run a command or leave. */
export const MENU = {
  setup: 'setup', batch: 'batch', fix: 'fix', account: 'account', remove: 'remove', doctor: 'doctor', help: 'help', quit: 'quit',
} as const;

export const BACK = 'back';

const LIST_CAP = 20;

export type HomeAction =
  | { readonly kind: 'setup'; readonly path: string }
  | { readonly kind: 'fix' }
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
    row('Default', defaultText(home)),
    ...(home.machine.env.length > 0 ? [row('Shell', shellLine(home.machine.env))] : []),
    row('Clones', clonesText(home)),
  ];
}

/** Read-only (ADR-033): the address is the user's own, shown in their own terminal. */
function defaultText(home: HomeState): string {
  const { email } = home.machine;
  if (!email) return 'none set: ' + withoutEmail(home.machine);
  const owner = home.registry.ok ? ownerOfEmail(email, home.registry.value) : undefined;
  return printable(defaultLine(email, owner));
}

export function homeNote(home: HomeState): string | null {
  return home.clones.length === 0 ? CD_NOTE : null;
}

export function menuItems(home: HomeState): Choice[] {
  return [...setupItem(home), ...batchItem(home), ...fixItem(home), RECORD, ...removeItem(home), ...AFTER_REMOVE];
}

/** A clone not set up that a recorded account owns, with that account as it is recorded. */
export interface OwnedClone {
  readonly path: string;
  readonly account: string;
}

/** What the batch setup would run on (ADR-034): ADR-033's owned count, in path order. */
export function ownedPending(home: HomeState): OwnedClone[] {
  return home.clones
    .filter((clone) => !clone.setUp)
    .flatMap((clone) => { const account = ownerAccount(clone, home.registry); return account ? [{ path: clone.path, account }] : []; })
    .sort((a, b) => relative(home.cwd, a.path).localeCompare(relative(home.cwd, b.path)));
}

/** The review before anything runs: by account, up to LIST_CAP clones each, then the command. */
export function batchReview(home: HomeState): string[] {
  const owned = ownedPending(home);
  const accounts = [...new Set(owned.map((entry) => entry.account))].sort((a, b) => a.localeCompare(b));
  const lines = [BATCH_INTRO];
  for (const account of accounts) lines.push(...accountBlock(home.cwd, account, owned.filter((entry) => entry.account === account)));
  lines.push(BATCH_EACH);
  const left = home.clones.filter((clone) => !clone.setUp).length - owned.length;
  return left > 0 ? [...lines, batchLeftOut(left)] : lines;
}

function accountBlock(cwd: string, account: string, entries: readonly OwnedClone[]): string[] {
  const shown = entries.slice(0, LIST_CAP).map((entry) => '    ' + printable(relative(cwd, entry.path)));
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

/** The counts, then each clone with something in the way, then each whose setup failed. */
export function batchSummary(results: readonly BatchResult[], cwd: string): string[] {
  const failed = results.filter((result) => result.code !== 0);
  const blocked = results.filter((result) => result.code === 0 && result.blocker);
  const ready = results.length - failed.length - blocked.length;
  const counts = [ready + ' ready', ...(blocked.length ? [blocked.length + ' with something in the way of the next push'] : []), ...(failed.length ? [failed.length + ' failed'] : [])];
  const name = (result: BatchResult): string => printable(relative(cwd, result.path));
  return [
    'set up ' + results.length + (results.length === 1 ? ' clone: ' : ' clones: ') + counts.join(', '),
    ...blocked.map((result) => name(result) + ': the next push will fail: ' + printable(result.blocker!) + ' (run repown in it)'),
    ...failed.map((result) => name(result) + ': setup exited ' + result.code + ' (above)'),
  ];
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
  return { clones: shown.map((clone) => cloneChoice(home.cwd, clone)), more: rest > 0 ? moreClones(rest) : null };
}

/**
 * The command the action stands for. `--cwd=<path>` is how setup's own plans spell
 * it. `accounts add` is the very command setup runs for a new account: every answer
 * as a flag, and `--` before the login, so a login that starts with a dash stays the account.
 */
export function commandFor(action: HomeAction): readonly string[] {
  if (action.kind === 'setup') return ['setup', '--cwd=' + action.path];
  if (action.kind === 'fix') return ['fix'];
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

function clonesText({ clones, registry }: HomeState): string {
  if (clones.length === 0) return clonesNone(HOME_DEPTH);
  const pending = clones.filter((clone) => !clone.setUp);
  const owned = pending.filter((clone) => ownerAccount(clone, registry) !== null).length;
  return clonesSome(clones.length, pending.length, clones.length - pending.length, owned);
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
  const pending = home.clones.filter((clone) => !clone.setUp).length;
  return [{ value: MENU.setup, label: SETUP_CLONE, hint: setupHint(pending, home.clones.length) }];
}

/** Only when every entry reads: accounts remove refuses to rewrite a file it can't fully read. */
function removeItem(home: HomeState): Choice[] {
  if (!home.registry.ok || home.registry.value.unreadable.length > 0) return [];
  return accountChoices(home).length > 0 ? [{ value: MENU.remove, label: REMOVE_ACCOUNT, hint: HINT_REMOVE }] : [];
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

function orderClones(home: HomeState): HomeClone[] {
  const rank = (clone: HomeClone): string => (clone.setUp ? '1' : '0') + relative(home.cwd, clone.path);
  return [...home.clones].sort((a, b) => rank(a).localeCompare(rank(b)));
}

function cloneChoice(cwd: string, clone: HomeClone): Choice {
  return { value: clone.path, label: printable(relative(cwd, clone.path)), hint: clone.setUp ? SET_UP : NOT_SET_UP };
}

function row(label: string, value: string): string {
  return label.padEnd(10) + ' ' + value;
}
