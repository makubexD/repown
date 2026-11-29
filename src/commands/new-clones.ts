// Making a new clone commit and sign in as its owner's account from its first commit
// (ADR-037): `on` writes the rule, `off` removes it, bare `repown new-clones` shows who new
// clones commit as. `on` and `off` change machine-wide config, so each shows exactly what it
// will write or remove, and the undo, BEFORE asking, as `repown fix` does.

import type { Git } from '../core/git.ts';
import { outsideAnyRepository, readMachineDefault, type MachineDefault } from '../core/machine-default.ts';
import { askedAbout, newClonesSaid, readNewClones, wrongForms, type NewClones } from '../core/new-clones.ts';
import { applyRule, planRemoval, planRule, removeRule, shownFile, type Removal, type RulePlan } from '../core/new-clones-rule.ts';
import { loadRegistry, type Registry } from '../core/registry.ts';
import { copyableCommand } from '../core/shell.ts';
import { confirm, interactive } from '../ui/prompt.ts';
import { flagBool, type Args, type OptionSpec } from '../ui/args.ts';
import type { Command, CommandGroup } from '../ui/command.ts';
import * as out from '../ui/format.ts';
import { printNewClones } from './new-clones-report.ts';

const TAG = 'new-clones';

async function status(): Promise<number> {
  const registry = await readableRegistry();
  if (!registry) return 1;
  const [entries, machine] = await Promise.all([readNewClones(registry), readMachineDefault()]);
  if (entries.length === 0) { out.pass(TAG, 'no recorded github.com account to ask about'); return 0; }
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
  for (const line of onPreview(ready)) out.line(line);
  if (flagBool(args, 'dry-run')) { out.line('  (dry run -- nothing was changed)'); out.line(); return refused > 0 ? 1 : 0; }
  if (!await confirmed(args, 'Make new clones commit as ' + ready.map(({ entry }) => out.printable(entry.login)).join(', ') + '?')) return 1;
  return await applyAll(ready, git) + refused > 0 ? 1 : 0;
}

/** What `on` will write, and the undo. Every key and value, so it can be done by hand instead. */
export function onPreview(ready: readonly Ready[]): string[] {
  const blocks = ready.flatMap(({ entry, plan }) => [
    '  ' + out.printable(entry.login) + ': new clones ' + out.printable(newClonesSaid(entry)),
    ...(plan.writeFile ? ['    create  ' + out.displayPath(out.printable(plan.file)), ...plan.values.map(([key, value]) => '              ' + out.printable(key + ' = ' + value))] : []),
    '    add to your global git config, read for a clone of:',
    ...plan.rules.map((key) => '              ' + out.printable(key.slice('includeIf.hasconfig:remote.*.url:'.length, -'/**.path'.length)) + '/…  ->  ' + out.printable(shownFile(plan.login))),
    '',
  ]);
  const undo = ready.map(({ entry }) => copyableCommand(['repown', 'new-clones', 'off', entry.login])).filter((command) => command !== null);
  return [
    '', '  This makes a new clone commit and sign in as its owner\'s account from the first commit:', '',
    ...blocks,
    '  Nothing else in your config is touched.', ...undo.map((command) => '  Undo at any time:  ' + command), '',
  ];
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

/** Applies each plan and says what a new clone now commits as. Returns how many failed. */
async function applyAll(ready: readonly Ready[], git: Git): Promise<number> {
  let failed = 0;
  for (const { entry, plan } of ready) {
    const applied = await applyRule(plan, entry, git);
    if (applied.ok) { out.pass(TAG, out.printable(entry.login + ': new clones now commit as ' + entry.email + ' and sign in as ' + entry.login)); continue; }
    failed++;
    out.fail(TAG, out.printable(entry.login + ': ' + applied.error));
  }
  out.line();
  return failed;
}

async function turnOff(args: Args): Promise<number> {
  const registry = await readableRegistry();
  if (!registry) return 1;
  const login = recordedLogin(registry, args.positional[0]!);
  if (!login) return 1;
  const entry = { login, ...registry.accounts[login]! };
  return outsideAnyRepository(async (git) => {
    const removal = await planRemoval(entry, git);
    if (removal.rules.length === 0 && removal.fileState !== 'ours') { out.pass(TAG, out.printable(login + ': nothing to remove')); return 0; }
    for (const line of offPreview(login, removal)) out.line(line);
    if (flagBool(args, 'dry-run')) { out.line('  (dry run -- nothing was changed)'); out.line(); return 0; }
    if (!await confirmed(args, 'Remove them?')) return 1;
    return reportRemoved(login, await removeRule(removal, login, git));
  });
}

/** What `off` will remove; a file that is no longer what repown wrote is named and left. */
function offPreview(login: string, removal: Removal): string[] {
  const rules = removal.rules.map((key) => '              ' + out.printable(key.slice('includeIf.hasconfig:remote.*.url:'.length, -'/**.path'.length)) + '/…');
  const file = removal.file ? out.displayPath(out.printable(removal.file)) : '';
  return [
    '', '  These make new clones of ' + out.printable(login) + '\'s repositories commit as it, and will be removed:', '',
    ...(rules.length > 0 ? ['    from your global git config, the rules for a clone of:', ...rules] : []),
    ...(removal.fileState === 'ours' ? ['    delete  ' + file] : []),
    ...(removal.fileState === 'other' ? ['    kept    ' + file + ' (its content is no longer what repown wrote)'] : []),
    '', '  Nothing else in your config is touched.', '',
  ];
}

function reportRemoved(login: string, removed: { ok: true } | { ok: false; error: string }): number {
  if (!removed.ok) { out.fail(TAG, out.printable(login + ': ' + removed.error)); return 1; }
  out.pass(TAG, out.printable(login + ': removed; new clones commit as the machine default again'));
  out.line();
  return 0;
}

const CONFIRMING: readonly OptionSpec[] = [
  { name: 'yes', kind: 'boolean', help: 'go ahead without asking to confirm' },
  { name: 'dry-run', kind: 'boolean', help: 'show what would change and stop there' },
];

const onAction: Command = {
  summary: 'make new clones of an account\'s repositories commit and sign in as it (every account that needs it, when none is named)',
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
