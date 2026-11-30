// The "New clones" section: who a fresh clone of each recorded account's repository commits
// as before repown is run in it, in words, with the one command that fixes a wrong answer
// (ADR-037). `repown doctor` and bare `repown new-clones` print the same lines.

import type { MachineDefault } from '../core/machine-default.ts';
import { newClonesSaid, wrongForms, type NewClones } from '../core/new-clones.ts';
import { cantApply } from '../core/new-clones-rule.ts';
import { copyableCommand } from '../core/shell.ts';
import * as out from '../ui/format.ts';

export const NEW_CLONES_HEADING = 'New clones (before you run repown in them)';

const NAME_WIDTH = 14;

/** The accounts whose new clones would commit as someone else. */
export function wrongAccounts(entries: readonly NewClones[]): string[] {
  return entries.filter((entry) => wrongForms(entry).length > 0).map((entry) => entry.login);
}

/** The command that fixes one account's row; null when no quoting of it is safe in every shell. */
export function fixCommand(login: string): string | null {
  return copyableCommand(['repown', 'new-clones', 'on', login]);
}

/** Nothing when no account is asked about: no section, so nothing reads as checked. */
export function printNewClones(entries: readonly NewClones[], machine: Pick<MachineDefault, 'email' | 'emailFile'>): void {
  if (entries.length === 0) return;
  out.heading(NEW_CLONES_HEADING);
  const width = Math.max(NAME_WIDTH, ...entries.map((entry) => entry.login.length + 1));
  for (const entry of entries) {
    out.field(out.printable(entry.login), out.printable(newClonesSaid(entry)), width);
    if (wrongForms(entry).length > 0) for (const line of underWrong(entry, machine)) out.field('', line, width);
  }
}

/** What goes wrong, then the command, or why repown can't change it. */
function underWrong(entry: NewClones, machine: Pick<MachineDefault, 'email' | 'emailFile'>): string[] {
  const consequence = 'a commit made there before repown runs won\'t carry ' + out.printable(entry.login) + '\'s address';
  const blocked = cantApply(machine);
  if (blocked) return [consequence, 'repown can\'t change this: ' + blocked];
  const command = fixCommand(entry.login);
  return command ? [consequence, 'fix: ' + command] : [consequence];
}

/** What doctor's closing line adds while an account's row is wrong; empty when none is. */
export function closingNote(entries: readonly NewClones[], machine: Pick<MachineDefault, 'email' | 'emailFile'>): string {
  const wrong = wrongAccounts(entries);
  if (wrong.length === 0) return '';
  const names = wrong.map(out.printable).join(', ');
  const said = ' · new ' + names + ' clones don\'t commit as ' + names;
  return cantApply(machine) ? said : said + ': repown new-clones on';
}
