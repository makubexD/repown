// Who a new clone of a recorded account's repository commits as before repown pins it, and
// the includeIf rule that makes it the account (ADR-036). git is asked, never copied: from a
// folder outside any repository, a remote given for one command makes git apply its
// `includeIf "hasconfig:remote.*.url:…"` rules as a clone with that remote would (measured).
// Read-only, and the rule is text for doctor to print: repown never writes global config.

import { outsideAnyRepository, type MachineDefault } from './machine-default.ts';
import type { Account, Registry } from './registry.ts';
import { err, ok, type Result } from './result.ts';

/** The URL forms github.com is cloned by. A rule matches a URL as text, so each needs its own. */
export type CloneForm = 'https' | 'scp' | 'ssh';

const PREFIX: Record<CloneForm, string> = {
  https: 'https://github.com/',
  scp: 'git@github.com:',
  ssh: 'ssh://git@github.com/',
};

const FORMS = Object.keys(PREFIX) as CloneForm[];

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

/** A login a pattern and a file name can hold as they are: github.com's own alphabet. */
const PLAIN_LOGIN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function asked([login, account]: [string, Account]): boolean {
  return PLAIN_LOGIN.test(login) && (!account.host || account.host === 'github');
}

/** Every recorded account that can be github.com's, in login order, with git's answer per form. */
export async function readNewClones(registry: Registry, ask?: AskGit): Promise<NewClones[]> {
  const accounts = Object.entries(registry.accounts).filter(asked).sort(([a], [b]) => a.localeCompare(b));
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

/** The `new clones` row's value. */
export function newClonesLine(entry: NewClones): string {
  const lead = 'of ' + entry.login + "'s repositories";
  if (!entry.answers.ok) return lead + ': git could not be asked (' + entry.answers.error + ')';
  const wrong = wrongForms(entry);
  if (wrong.length === 0) return lead + ' commit as ' + entry.email;
  const as = wrong[0]!.email;
  const said = as ? ' commit as ' + as + ', not ' + entry.email : ' commit with no address set, not as ' + entry.email;
  return lead + said + (wrong.length < FORMS.length ? ', when cloned over ' + overText(wrong) : '');
}

/** The forms as a user names them: both ssh spellings are "ssh". */
function overText(wrong: readonly FormAnswer[]): string {
  const has = (form: CloneForm): boolean => wrong.some((answer) => answer.form === form);
  const ssh = has('scp') && has('ssh') ? ['ssh'] : has('scp') ? [PREFIX.scp] : has('ssh') ? [PREFIX.ssh] : [];
  return [...(has('https') ? ['https'] : []), ...ssh].join(' or ');
}

/** The file the rule includes, as git expands it from the home folder. */
export function ruleFile(login: string): string {
  return '~/.gitconfig-' + login;
}

/** That file's content: the account as it is recorded. */
export function ruleFileLines(entry: Pick<NewClones, 'name' | 'email'>): string[] {
  return ['[user]', '  name = ' + configValue(entry.name), '  email = ' + configValue(entry.email)];
}

/** A value as git's config syntax reads it back whole: quoted when a bare one would be cut or changed. */
function configValue(text: string): string {
  if (/^[^\s"\\#;][^"\\#;]*[^\s"\\#;]$|^[^\s"\\#;]$/.test(text)) return text;
  return '"' + text.replace(/[\\"]/g, '\\$&') + '"';
}

/** One includeIf section per form; `/**` is the pattern that matches everything below the owner. */
export function ruleSections(login: string, forms: readonly FormAnswer[]): string[] {
  return forms.flatMap(({ form }) => [
    '[includeIf "hasconfig:remote.*.url:' + PREFIX[form] + login + '/**"]',
    '  path = ' + ruleFile(login),
  ]);
}

type Default = Pick<MachineDefault, 'email' | 'emailFile'>;

/**
 * What to paste so those clones commit as the account: optional, printed, never run. Null when
 * nothing is wrong, when git could not be asked, or when the default is set for every command
 * (no file outranks that). The rule goes after the default: the last value git reads wins.
 */
export function ruleAdvice(entry: NewClones, machine: Default, showPath: (path: string) => string = (path) => path): string[] | null {
  const wrong = wrongForms(entry);
  if (wrong.length === 0 || (machine.email && !machine.emailFile)) return null;
  const where = machine.emailFile ? 'add at the end of ' + showPath(machine.emailFile) : 'add to your global git config (git config --global --edit opens it)';
  const indent = (lines: readonly string[]): string[] => lines.map((line) => '       ' + line);
  return [
    'optional: to make them commit as ' + entry.login + ' from the first commit (git 2.36 or later):',
    '  1. create ' + ruleFile(entry.login) + ' with:',
    ...indent(ruleFileLines(entry)),
    '  2. ' + where + ':',
    ...indent(ruleSections(entry.login, wrong)),
  ];
}
