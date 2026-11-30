// Who a new clone of a recorded account's repository commits as before repown pins it
// (ADR-036). git is asked, never copied: from a folder outside any repository, a remote given
// for one command makes git apply its `includeIf "hasconfig:remote.*.url:…"` rules as a clone
// with that remote would (measured). Read-only: new-clones-rule.ts writes the rule (ADR-037).

import { githubLogin } from './hosts/github.ts';
import { outsideAnyRepository } from './machine-default.ts';
import type { Account, Registry } from './registry.ts';
import { err, ok, type Result } from './result.ts';

/** The URL forms github.com is cloned by. A rule matches a URL as text, so each needs its own. */
export type CloneForm = 'https' | 'scp' | 'ssh';

export const PREFIX: Record<CloneForm, string> = {
  https: 'https://github.com/',
  scp: 'git@github.com:',
  ssh: 'ssh://git@github.com/',
};

export const FORMS = Object.keys(PREFIX) as CloneForm[];

/** What git tests for one form of one account's URLs: `/**` matches everything below the owner. */
export function ruleCondition(form: CloneForm, login: string): string {
  return 'hasconfig:remote.*.url:' + PREFIX[form] + login + '/**';
}

export interface FormAnswer {
  readonly form: CloneForm;
  /** The address such a clone commits as; null when git has none for it. */
  readonly email: string | null;
}

export interface NewClones {
  readonly login: string;
  readonly name: string;
  readonly email: string;
  /** One answer per form, or why git could not be asked: never "covered" by default. */
  readonly answers: Result<readonly FormAnswer[]>;
}

/** Asks who a clone with this remote URL commits as. */
export type AskGit = (url: string) => Promise<Result<string | null>>;

/**
 * Whether git is asked about this account: one that can be github.com's, with a login a
 * pattern and a file name can hold as they are (github.com's own alphabet).
 */
export function askedAbout(login: string, account: Account): boolean {
  return githubLogin(login) && (!account.host || account.host === 'github');
}

/** Every recorded account that can be github.com's, in login order, with git's answer per form. */
export async function readNewClones(registry: Registry, ask?: AskGit): Promise<NewClones[]> {
  const accounts = Object.entries(registry.accounts).filter(([login, account]) => askedAbout(login, account)).sort(([a], [b]) => a.localeCompare(b));
  if (accounts.length === 0) return [];
  const all = (using: AskGit): Promise<NewClones[]> => Promise.all(accounts.map((entry) => askAbout(entry, using)));
  return ask ? all(ask) : outsideAnyRepository((git) => all((url) => git.emailWithRemote(url)));
}

async function askAbout([login, account]: [string, Account], ask: AskGit): Promise<NewClones> {
  const replies = await Promise.all(FORMS.map((form) => ask(PREFIX[form] + login + '/repository.git')));
  const failed = replies.find((reply) => !reply.ok);
  const answers = failed && !failed.ok
    ? err(failed.error)
    : ok(FORMS.map((form, at) => ({ form, email: valueOf(replies[at]!) })));
  return { login, name: account.name, email: account.email, answers };
}

function valueOf(reply: Result<string | null>): string | null {
  return reply.ok ? reply.value : null;
}

/** The forms whose clone commits as someone other than the account. None when git could not be asked. */
export function wrongForms(entry: NewClones): FormAnswer[] {
  if (!entry.answers.ok) return [];
  const wanted = entry.email.toLowerCase();
  return entry.answers.value.filter((answer) => answer.email?.toLowerCase() !== wanted);
}

/** What a row says after the account: who its new clones commit as, or that git could not be asked. */
export function newClonesSaid(entry: NewClones): string {
  if (!entry.answers.ok) return 'git could not be asked (' + entry.answers.error + ')';
  const wrong = wrongForms(entry);
  if (wrong.length === 0) return 'commit as ' + entry.email;
  const groups = byAddress(wrong);
  const everywhere = groups.length === 1 && wrong.length === FORMS.length;
  const parts = groups.map((group) => asText(group[0]!.email) + (everywhere ? '' : ' when cloned over ' + overText(group)));
  return 'commit ' + parts.join(', ') + ', not as ' + entry.email;
}

function asText(email: string | null): string {
  return email ? 'as ' + email : 'with no address set';
}

/** The wrong forms, grouped by the address each commits as: the row never says one address for a form that gets another. */
function byAddress(wrong: readonly FormAnswer[]): FormAnswer[][] {
  const groups = new Map<string, FormAnswer[]>();
  for (const answer of wrong) {
    const key = answer.email?.toLowerCase() ?? '';
    groups.set(key, [...(groups.get(key) ?? []), answer]);
  }
  return [...groups.values()];
}

/** The forms as a user names them: both ssh spellings are "ssh". */
function overText(wrong: readonly FormAnswer[]): string {
  const has = (form: CloneForm): boolean => wrong.some((answer) => answer.form === form);
  const ssh = has('scp') && has('ssh') ? ['ssh'] : has('scp') ? [PREFIX.scp] : has('ssh') ? [PREFIX.ssh] : [];
  return [...(has('https') ? ['https'] : []), ...ssh].join(' or ');
}
