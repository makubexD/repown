// Making a new clone commit as its owner's account from its first commit
// (ADR-037): `on` writes the rule, `off` removes it, bare `repown new-clones` shows who new
// clones commit as. `on` and `off` change machine-wide config, so each shows exactly what it
// will write or remove, and the undo, BEFORE asking, as `repown fix` does.

import type { Git } from '../core/git.ts';
import { outsideAnyRepository, readMachineDefault, type MachineDefault } from '../core/machine-default.ts';
import { askedAbout, newClonesSaid, readNewClones, wrongForms, type NewClones } from '../core/new-clones.ts';
import { githubLogin } from '../core/hosts/github.ts';
import { applyRule, planRemoval, planRule, removeRule, ruleUrl, shownFile, type Removal, type Removed, type RulePlan } from '../core/new-clones-rule.ts';
import { loadRegistry, type Registry } from '../core/registry.ts';
import { copyableCommand } from '../core/shell.ts';
import { confirm, interactive } from '../ui/prompt.ts';
import { flagBool, type Args, type OptionSpec } from '../ui/args.ts';
import type { Command, CommandGroup } from '../ui/command.ts';
import * as out from '../ui/format.ts';
import { printNewClones } from './new-clones-report.ts';

const TAG = 'new-clones';
/** Said instead of "nothing to do": no account was asked about, so none is known to be right. */
const NONE_ASKED = 'no recorded github.com account to ask about';

async function status(): Promise<number> {
  const registry = await readableRegistry();
  if (!registry) return 1;
  const [entries, machine] = await Promise.all([readNewClones(registry), readMachineDefault()]);
  if (entries.length === 0) { out.pass(TAG, NONE_ASKED); return 0; }
  printNewClones(entries, machine);
  out.line();
  return 0;
}

async function readableRegistry(): Promise<Registry | null> {
  const registry = await loadRegistry();
  if (registry.ok) return registry.value;
  out.fail(TAG, registry.error);
  return null;
}

/** The account as it is recorded, compared without case; null after saying why not. */
function recordedLogin(registry: Registry, typed: string): string | null {
  const login = Object.keys(registry.accounts).find((name) => name.toLowerCase() === typed.toLowerCase());
  if (!login) { out.fail(TAG, '"' + out.printable(typed) + '" is not a recorded account: repown accounts list shows them'); return null; }
  if (askedAbout(login, registry.accounts[login]!)) return login;
  out.fail(TAG, out.printable(login) + ' is not a github.com account: the rule is measured for github.com only');
  return null;
}

async function turnOn(args: Args): Promise<number> {
  const registry = await readableRegistry();
  if (!registry) return 1;
  const typed = args.positional[0];
  const only = typed === undefined ? null : recordedLogin(registry, typed);
  if (typed !== undefined && !only) return 1;
  const [entries, machine] = await Promise.all([readNewClones(registry), readMachineDefault()]);
  if (entries.length === 0) { out.pass(TAG, NONE_ASKED); return 0; }
  const chosen = entries.filter((entry) => only ? entry.login === only : wrongForms(entry).length > 0 || !entry.answers.ok);
  if (chosen.length === 0) { out.pass(TAG, 'nothing to do: new clones of every recorded account already commit as it'); return 0; }
  return outsideAnyRepository((git) => planAndApply(chosen, machine, git, args));
}

interface Ready {
  readonly entry: NewClones;
  readonly plan: RulePlan;
}

async function planAndApply(chosen: readonly NewClones[], machine: MachineDefault, git: Git, args: Args): Promise<number> {
  const ready: Ready[] = [];
  let refused = 0;
  for (const entry of chosen) {
    const planned = await planRule(entry, machine, git);
    if (planned.kind === 'plan') ready.push({ entry, plan: planned.plan });
    else if (planned.kind === 'nothing') out.pass(TAG, out.printable(entry.login + ': new clones already commit as ' + entry.email));
    else { refused++; out.fail(TAG, out.printable(entry.login + ': ' + planned.reason)); }
  }
  if (ready.length === 0) return refused > 0 ? 1 : 0;
  for (const line of onPreview(ready, machine)) out.line(line);
  if (flagBool(args, 'dry-run')) { out.line('  (dry run -- nothing was changed)'); out.line(); return refused > 0 ? 1 : 0; }
  if (!await confirmed(args, onQuestion(ready.map(({ entry }) => out.printable(entry.login))))) return 1;
  return await applyAll(ready, machine, git) + refused > 0 ? 1 : 0;
}

/** The question `on` asks. It names whose repositories change: "new clones" alone reads as all of them. */
export function onQuestion(logins: readonly string[]): string {
  if (logins.length === 1) return 'Make new clones of ' + logins[0] + '\'s repositories commit as ' + logins[0] + '?';
  return 'Make new clones of each of these accounts\' repositories commit as that account (' + logins.join(', ') + ')?';
}

/** What stays as it is: every repository the accounts in the preview do not own, and any pinned clone. */
function untouched(ready: readonly Ready[], machine: MachineDefault): string[] {
  const owners = ready.length === 1 ? out.printable(ready[0]!.entry.login) + '\'s' : 'these accounts\'';
  const stays = machine.email === null ? '' : ' (your default stays ' + out.printable(machine.email) + ')';
  return [
    '  Only clones of ' + owners + ' repositories change. Every other repository keeps',
    '  committing as it does today' + stays + '.',
    '  A clone you pin with repown use keeps its own account.',
  ];
}

/** What `on` will write, and the undo. Every key and value, so it can be done by hand instead. */
export function onPreview(ready: readonly Ready[], machine: MachineDefault): string[] {
  const blocks = ready.flatMap(({ entry, plan }) => [
    '  ' + out.printable(entry.login) + ': new clones ' + out.printable(newClonesSaid(entry)),
    ...(plan.writeFile ? ['    create  ' + out.displayPath(out.printable(plan.file)), ...plan.values.map(([key, value]) => '              ' + out.printable(key + ' = ' + value))] : []),
    ...ruleLines('add to your global git config, read for a clone of:', plan.add, plan.login),
    ...ruleLines('move to the end of your global git config (already there, but read too early to win):', plan.move, plan.login),
    '',
  ]);
  const undo = ready.map(({ entry }) => copyableCommand(['repown', 'new-clones', 'off', entry.login])).filter((command) => command !== null);
  return [
    '', '  This makes a new clone of an account\'s own repositories commit as that account', '  from the first commit (the file also sets the github.com username it signs in', '  with over https):', '',
    ...blocks,
    ...untouched(ready, machine),
    '  Nothing else in your config is touched.', ...undo.map((command) => '  Undo at any time:  ' + command), '',
  ];
}

function ruleLines(title: string, keys: readonly string[], login: string): string[] {
  if (keys.length === 0) return [];
  return ['    ' + title, ...keys.map((key) => '              ' + out.printable(ruleUrl(key)) + '/…  ->  ' + out.printable(shownFile(login)))];
}

async function confirmed(args: Args, question: string): Promise<boolean> {
  if (flagBool(args, 'yes')) return true;
  if (!interactive()) {
    out.fail(TAG, 'this changes your global git config, so it needs confirmation.');
    out.detail('re-run with --yes to proceed without being asked, or --dry-run to see it and stop.');
    return false;
  }
  if (await confirm(question)) return true;
  out.warn(TAG, 'declined; nothing was changed.');
  return false;
}

/**
 * Applies each plan and says what a new clone now commits as. Returns how many failed. Each
 * account is planned again just before it is written: a config that changed since the
 * preview (the question was open, or an earlier account in this run wrote the same file) is
 * not what the user said yes to.
 */
async function applyAll(ready: readonly Ready[], machine: MachineDefault, git: Git): Promise<number> {
  let failed = 0;
  for (const { entry, plan } of ready) {
    const fresh = await planRule(entry, machine, git);
    const same = fresh.kind === 'plan' && JSON.stringify(fresh.plan) === JSON.stringify(plan);
    const applied = same ? await applyRule(plan, entry, git) : { ok: false as const, error: 'your git config changed since the preview; nothing was written for it: run the command again' };
    if (applied.ok) { out.pass(TAG, out.printable(entry.login + ': new clones now commit as ' + entry.email)); continue; }
    failed++;
    out.fail(TAG, out.printable(entry.login + ': ' + applied.error));
  }
  out.line();
  return failed;
}

/**
 * The undo needs no registry: it must work after the account was removed or re-recorded. The
 * login names a file, so it must have github.com's shape, recorded or not.
 */
function removableLogin(typed: string): string | null {
  if (githubLogin(typed)) return typed;
  out.fail(TAG, '"' + out.printable(typed) + '" is not an account name repown could have written a rule for');
  return null;
}

/** The typed spelling first; when nothing is there under it, the spelling the account is recorded with. */
async function removalFor(typed: string, git: Git): Promise<Awaited<ReturnType<typeof planRemoval>>> {
  const planned = await planRemoval(typed, git);
  if (!planned.ok || hasSomething(planned.value)) return planned;
  const registry = await loadRegistry();
  const recorded = registry.ok ? Object.keys(registry.value.accounts).find((name) => name.toLowerCase() === typed.toLowerCase()) : undefined;
  return recorded && recorded !== typed && githubLogin(recorded) ? planRemoval(recorded, git) : planned;
}

function hasSomething(removal: Removal): boolean {
  return removal.rules.length > 0 || removal.fileState !== 'absent';
}

async function turnOff(args: Args): Promise<number> {
  const typed = removableLogin(args.positional[0]!);
  if (!typed) return 1;
  return outsideAnyRepository(async (git) => {
    const planned = await removalFor(typed, git);
    if (!planned.ok) { out.fail(TAG, out.printable(typed + ': ' + planned.error)); return 1; }
    const removal = planned.value;
    if (removal.rules.length === 0 && !deletable(removal)) return nothingToRemove(removal);
    for (const line of offPreview(removal)) out.line(line);
    if (flagBool(args, 'dry-run')) { out.line('  (dry run -- nothing was changed)'); out.line(); return 0; }
    if (!await confirmed(args, 'Remove them?')) return 1;
    return reportRemoved(removal, await removeRule(removal, git));
  });
}

/** The file goes only when it is repown's and no other rule git reads includes it. */
function deletable(removal: Removal): boolean {
  return removal.fileState === 'ours' && removal.includedBy.length === 0;
}

/** Nothing of repown's in the global file: a file left behind is named, never passed over. */
function nothingToRemove(removal: Removal): number {
  out.pass(TAG, out.printable(removal.login + ': nothing to remove'));
  const kept = keptLine(removal.file, removal.fileState, removal.includedBy);
  if (kept) out.line(kept);
  return 0;
}

/** Why a file that is there stays: repown can't vouch for it, or a rule still includes it. */
function keptLine(path: string, state: Removal['fileState'], includedBy: readonly string[]): string | null {
  const file = out.displayPath(out.printable(path));
  if (state === 'other') return '    kept    ' + file + ' (repown can\'t tell it wrote this file as it is now)';
  if (state === 'ours' && includedBy.length > 0) return '    kept    ' + file + ' (still included by a rule in ' + includedBy.map((name) => out.displayPath(out.printable(name))).join(', ') + ')';
  return null;
}

/** What `off` will remove; a file repown can't vouch for, or that is still included, is named and left. */
function offPreview(removal: Removal): string[] {
  const rules = removal.rules.map((key) => '              ' + out.printable(ruleUrl(key)) + '/…');
  const kept = keptLine(removal.file, removal.fileState, removal.includedBy);
  return [
    '', '  These make new clones of ' + out.printable(removal.login) + '\'s repositories commit as it, and will be removed:', '',
    ...(rules.length > 0 ? ['    from your global git config, the rules for a clone of:', ...rules] : []),
    ...(deletable(removal) ? ['    delete  ' + out.displayPath(out.printable(removal.file))] : []),
    ...(kept ? [kept] : []),
    '', '  Nothing else in your config is touched.', '',
  ];
}

/** What was removed, as counted: no claim about who a new clone commits as now. */
function reportRemoved(removal: Removal, removed: { ok: true; value: Removed } | { ok: false; error: string }): number {
  if (!removed.ok) { out.fail(TAG, out.printable(removal.login + ': ' + removed.error)); return 1; }
  const { rules, deleted, includedBy } = removed.value;
  const what = [...(rules > 0 ? [rules + (rules === 1 ? ' rule' : ' rules')] : []), ...(deleted ? [out.displayPath(removal.file)] : [])];
  out.pass(TAG, out.printable(removal.login + ': removed ' + what.join(' and ')));
  const kept = deleted ? null : keptLine(removal.file, removal.fileState, includedBy);
  if (kept) out.line(kept);
  out.line();
  return 0;
}

const CONFIRMING: readonly OptionSpec[] = [
  { name: 'yes', kind: 'boolean', help: 'go ahead without asking to confirm' },
  { name: 'dry-run', kind: 'boolean', help: 'show what would change and stop there' },
];

const onAction: Command = {
  summary: 'make new clones of an account\'s repositories commit as it (every account that needs it, when none is named)',
  options: CONFIRMING,
  positionals: { min: 0, max: 1, label: '[<account>]' },
  examples: ['repown new-clones on octocat', 'repown new-clones on --dry-run'],
  run: turnOn,
};

const offAction: Command = {
  summary: 'remove what `on` wrote for an account',
  options: CONFIRMING,
  positionals: { min: 1, max: 1, label: '<account>' },
  examples: ['repown new-clones off octocat'],
  run: turnOff,
};

const statusAction: Command = {
  summary: 'show who a new clone of each account\'s repositories commits as',
  run: status,
};

export default {
  summary: 'who a new clone commits as before repown is run in it (repown new-clones on | off | status)',
  defaultAction: 'status',
  actions: { on: onAction, off: offAction, status: statusAction },
} satisfies CommandGroup;
