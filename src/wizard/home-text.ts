// The words on the start screen, in one place, so the summary and both prompters
// say the same thing. What is shown when comes from home-flow.ts.

import { displayPath } from '../ui/format.ts';

export const WHAT_NEXT = 'What next?';
export const WHICH_CLONE = 'Which clone?';
export const SETUP_CLONE = 'Set up a clone found here';
export const BATCH_SETUP = 'Set up the clones your accounts own';
export const BATCH_SURE = 'Set them up?';
export const BATCH_INTRO = 'These clones will be set up as their owner: the pin, the push guard on, and (where git supports it) new branches pushed without -u.';
export const BATCH_SIGNIN = 'the sign-in was not checked online: repown doctor --online in a clone checks it';
export const BATCH_EACH = 'Each runs: repown setup <account> --guard --auto-upstream --no-input';

export function batchHint(count: number): string {
  return count + (count === 1 ? ' clone' : ' clones') + ', as their owner';
}

export function batchRun(count: number): string {
  return 'Set up ' + count + (count === 1 ? ' clone' : ' clones');
}

export function batchLeftOut(count: number): string {
  return 'Not included: ' + count + ' owned by someone else, on another host, or by no account repown can read. Set each up on its own.';
}

export function batchConflicted(count: number): string {
  return 'Not included: ' + count + ' with another identity already set in the clone. Set each up on its own: setup shows what it replaces.';
}

export function batchStarted(count: number): string {
  return 'Setting up ' + count + (count === 1 ? ' clone' : ' clones') + ' below';
}
export const STOP_GH = 'Stop gh serving credentials';
export const RECORD_ACCOUNT = 'Record an account';
export const REMOVE_ACCOUNT = 'Remove an account';
export const WHICH_ACCOUNT = 'Which account?';
export const CHECK_MACHINE = 'Check this machine';
export const SHOW_HELP = 'Show help';
export const QUIT = 'Quit';
export const BACK_LABEL = '← Back';
export const BUSY = 'Reading this folder';
export const CD_NOTE = 'cd into a clone (or git clone one), then run repown';
export const NONE_RECORDED = 'none recorded';
export const HELPER_LINE = 'gh serves git\'s credentials: run repown fix';
export const HINT_FIX = 'repown fix';
export const HINT_ACCOUNT = 'repown accounts add';
export const HINT_REMOVE = 'repown accounts remove';
export const HINT_DOCTOR = 'repown doctor';
export const NOT_SET_UP = 'not set up';
export const SET_UP = 'set up';
export const CANCELLED = 'Cancelled: nothing was changed.';

export function homeTitle(cwd: string): string {
  return 'repown · not a clone: ' + displayPath(cwd);
}

/** What removing leaves as it was: said before the confirm, so nobody expects their clones to change. */
export function removeNote(login: string): string {
  return 'clones pinned to ' + login + ' keep their settings and the push guard; repown use ' + login + ' needs it recorded again';
}

export function removeQuestion(login: string): string {
  return 'Remove ' + login + ' from this machine?';
}

export function removeLabel(login: string): string {
  return 'Remove ' + login;
}

export function recordedLine(names: readonly string[]): string {
  return names.length + ' recorded: ' + names.join(', ');
}

/** Entries the registry file has, but that could not be read as accounts. */
export function unreadableLine(recorded: number, unreadable: number, path: string): string {
  const tail = unreadable + ' unreadable in ' + path + ': run repown accounts list';
  return recorded === 0 ? tail : recorded + ' recorded, ' + tail;
}

/** Said instead of the account questions when the answers could not be saved anyway. */
export function recordBlocked(reason: string): string {
  return 'Record an account needs an account list it can save: ' + reason.replace(/\.$/, '') + '. Nothing was asked.';
}

export function couldNotRead(path: string): string {
  return 'could not read ' + path;
}

export function clonesNone(depth: number): string {
  return 'none below this folder (' + depth + ' levels)';
}

export function clonesSome(total: number, pending: number, ready: number, owned = 0): string {
  const yours = owned > 0 ? ' (' + owned + ' owned by your accounts)' : '';
  return total + ' below this folder: ' + pending + ' not set up' + yours + ', ' + ready + ' set up';
}

/**
 * Who a clone repown hasn't pinned commits as, and whose that is: `undefined` when the
 * registry couldn't be read, so a skipped check never reads as "not a recorded account".
 */
export function defaultLine(email: string, owner: string | null | undefined): string {
  if (owner === undefined) return 'commits as ' + email;
  return 'commits as ' + email + ' · ' + (owner ? owner + "'s" : 'not a recorded account');
}

export function shellLine(names: readonly string[]): string {
  return names.join(', ') + ' set: the guard refuses pushes while ' + (names.length === 1 ? 'it is' : 'they are');
}

export function setupHint(pending: number, total: number): string {
  return pending > 0 ? pending + ' not set up' : total + ' set up';
}

export function moreClones(count: number): string {
  return 'and ' + count + ' more: repown scan';
}
