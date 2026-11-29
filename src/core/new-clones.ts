// Who a new clone of a recorded account's repository commits as before repown pins it, and
// the includeIf rule that makes it the account (ADR-036). git is asked, never copied: from a
// folder outside any repository, a remote given for one command makes git apply its
// `includeIf "hasconfig:remote.*.url:…"` rules as a clone with that remote would (measured).
// Read-only, and the rule is text for doctor to print: repown never writes global config.

import { githubLogin } from './hosts/github.ts';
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

/** The `new clones` row's value. */
export function newClonesLine(entry: NewClones): string {
  const lead = 'of ' + entry.login + "'s repositories";
  if (!entry.answers.ok) return lead + ': git could not be asked (' + entry.answers.error + ')';
  const wrong = wrongForms(entry);
  if (wrong.length === 0) return lead + ' commit as ' + entry.email;
  const groups = byAddress(wrong);
  const everywhere = groups.length === 1 && wrong.length === FORMS.length;
  const parts = groups.map((group) => asText(group[0]!.email) + (everywhere ? '' : ' when cloned over ' + overText(group)));
  return lead + ' commit ' + parts.join(', ') + ', not as ' + entry.email;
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

/** The file the rule includes, as git expands it from the home folder. */
export function ruleFile(login: string): string {
  return '~/.gitconfig-' + login;
}

/** That file's content: the account as it is recorded. */
export function ruleFileLines(entry: Pick<NewClones, 'name' | 'email'>): string[] {
  return ['[user]', '  name = ' + configValue(entry.name), '  email = ' + configValue(entry.email)];
}

/**
 * A character that does not survive being shown and pasted: a control or format character
 * (a tab, a newline, a zero-width or bidi mark). git refuses a config file it can't parse,
 * for every command, so such a value is never printed as file content.
 */
function pasteable(text: string): boolean {
  return !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text);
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
 * (no file outranks that). A recorded name or address that can't be pasted gets one line
 * saying so, and no file content.
 */
export function ruleAdvice(entry: NewClones, machine: Default, showPath: (path: string) => string = (path) => path): string[] | null {
  const wrong = wrongForms(entry);
  if (wrong.length === 0 || (machine.email && !machine.emailFile)) return null;
  if (!pasteable(entry.name) || !pasteable(entry.email)) return [NOT_PASTEABLE];
  const indent = (lines: readonly string[]): string[] => lines.map((line) => '       ' + line);
  return [
    'optional: to make them commit as ' + entry.login + ' from the first commit (git 2.36 or later):',
    '  1. create ' + ruleFile(entry.login) + ' with:',
    ...indent(ruleFileLines(entry)),
    '  2. ' + placeOf(wrong, machine, showPath) + ':',
    ...indent(ruleSections(entry.login, wrong)),
  ];
}

const NOT_PASTEABLE = "no rule is printed: the recorded name or address holds a character that can't be pasted as text";

/**
 * Where the sections go: the last value git reads wins. After the default, at the end of
 * its file, when the default is what those clones get; when another rule already sets the
 * address they get, only "after that rule" is known, so no file is named.
 */
function placeOf(wrong: readonly FormAnswer[], machine: Default, showPath: (path: string) => string): string {
  const fromRule = wrong.find((answer) => answer.email !== null && answer.email.toLowerCase() !== machine.email?.toLowerCase());
  if (fromRule) return 'add to your global git config, after the rule that now sets ' + fromRule.email + ' (the last value git reads wins)';
  return machine.emailFile ? 'add at the end of ' + showPath(machine.emailFile) : 'add to your global git config (git config --global --edit opens it)';
}
