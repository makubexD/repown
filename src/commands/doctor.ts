// What actually supplies a credential on this machine.
//
// This is the answer to "why am I being asked for a password". That failure
// otherwise looks identical to a bad token:
//
//     remote: Invalid username or token. Password authentication is not supported
//     fatal: Authentication failed for 'https://github.com/...'
//
// which appears when the GitHub CLI is the credential helper and its active
// account is not the one the repository asked for. gh serves only its active
// account and returns nothing for any other, so the fix is not a new token -- it
// is to stop gh being the helper.
//
// Under that diagnosis, one row per account the registry, GCM or gh knows.
// accountRows decides the cells. A failed lookup stays `unknown`.

import { inspectRepo, inspectAuth, activeAccountLabel, pinsCredential, type AuthState, type RepoState } from '../core/inspect.ts';
import { loadRegistry, type Account, type Registry } from '../core/registry.ts';
import type { Result } from '../core/result.ts';
import { flagBool, gitFor, type Args } from '../ui/args.ts';
import { askOnline, closingWithOnline } from './doctor-online.ts';
import type { SignInReport } from '../core/signin-check.ts';
import { snapshotOf } from '../core/config-snapshot.ts';
import { parseGitUrl, type GitUrl } from '../core/url.ts';
import { ownerOfEmail, readMachineDefault, refuseAdvice, withoutEmail, type MachineDefault } from '../core/machine-default.ts';
import { newClonesLine, readNewClones, ruleAdvice, type NewClones } from '../core/new-clones.ts';
import type { Command } from '../ui/command.ts';
import * as out from '../ui/format.ts';

const DOCTOR_TITLE = 'repown doctor · how this machine signs in to git hosts';
const NAME_WIDTH = 14;
const NOT_YET = 'not signed in yet (the first push signs in)';
const HOST_SIGN_IN = 'your host\'s own sign-in';
const NONE_YET = 'none recorded, stored or signed in yet';
const NO_GCM = 'no accounts recorded or signed in to gh; Git Credential Manager isn\'t installed';
const STORED_UNUSED = 'stored in Git Credential Manager, which git isn\'t using';
const SETUP_POINTER = 'repown setup';
const MACHINE = 'This machine';
const MACHINE_FOR_GITHUB = 'This machine, for github.com';

export default {
  summary: 'what serves credentials on this machine, and to whom',
  options: [
    { name: 'online', kind: 'boolean', help: 'also ask origin, with a dry-run push that sends nothing, whether it accepts this clone\'s sign-in (uses the network)' },
  ],
  examples: ['repown doctor', 'repown doctor --online'],

  async run(args: Args): Promise<number> {
    // Read-only: config reads come from one list per scope (ADR-029).
    const git = snapshotOf(gitFor(args));
    const repo = await inspectRepo(git);
    const auth = await inspectAuth(git, probeUrl(repo));
    const registry = await loadRegistry();
    const warned = printReport(repo, auth, registry, await readDefaults(registry));
    const found = diagnose(auth, ssoHost(repo));
    if (!flagBool(args, 'online')) { closeDoctor(scoped(repo, found) + warningTally(warned)); return found.code; }
    const online = await askOnline(args, repo, pinnedOf);
    // A repair changed the machine after the offline report: say so rather than repeat it.
    if (online.repaired) { closeDoctor(closingWithOnline(REPAIRED, online.level === 'fail' ? 1 : 0, online.level, online.remote) + warningTally(warned)); return onlineCode(online.level, 0); }
    closeDoctor(closingWithOnline(scoped(repo, found), found.code, online.level, online.remote) + warningTally(warned));
    return onlineCode(online.level, found.code);
  },
} satisfies Command;

/** The closing line's start once a repair ran: the report above it was read before. */
export const REPAIRED = 'a repair ran (the report above was read before it; repown doctor shows the state now)';

/** Exit code: a refusal is 1; a check that couldn't run is 3, never a pass's 0 (ADR-032). */
export const NOT_CHECKED = 3;

function onlineCode(level: SignInReport['level'], offline: number): number {
  if (level === 'fail') return 1;
  if (offline !== 0) return offline;
  return level === 'warn' ? NOT_CHECKED : 0;
}

export type DoctorAuth = Pick<AuthState, 'gcmPresent' | 'stored' | 'ghPresent' | 'gh' | 'helperIsGcm'>;

/** `recorded` is in the registry; `absent` was looked up and is not; `unknown` was not looked up. */
export type RecordedState = 'recorded' | 'absent' | 'unknown';

export interface AccountRow {
  readonly name: string;
  readonly thisClone: boolean;
  readonly recorded: RecordedState;
  readonly git: string;
  /** Null when the cell does not apply: gh is not installed, or the host is not GitHub. */
  readonly gh: string | null;
}

export interface SourceWarning {
  readonly tag: string;
  readonly message: string;
  readonly detail: string | null;
}

export interface AccountReport {
  readonly rows: readonly AccountRow[];
  /** Every source was read and named nobody. A failed read is never this. */
  readonly none: boolean;
  /** No rows, GCM is not installed, and the registry and gh were read and named nobody. */
  readonly gcmMissing: boolean;
  readonly warnings: readonly SourceWarning[];
}

interface Named {
  readonly name: string;
  readonly entry?: Account;
  readonly recorded: RecordedState;
}

export function accountRows(registry: Result<Registry>, auth: DoctorAuth, pinned: string | null): AccountReport {
  const rows = mergeNames(registry, auth).map((item) => toRow(item, auth, pinned));
  return reportOf(rows, registry, auth);
}

function reportOf(rows: AccountRow[], registry: Result<Registry>, auth: DoctorAuth): AccountReport {
  return {
    rows,
    none: rows.length === 0 && sourcesEmpty(registry, auth),
    gcmMissing: noGcmEmpty(rows, registry, auth),
    warnings: sourceWarnings(registry, auth),
  };
}

/** No rows, GCM is absent, and the registry and gh were read and named nobody. */
function noGcmEmpty(rows: readonly AccountRow[], registry: Result<Registry>, auth: DoctorAuth): boolean {
  if (rows.length > 0 || auth.gcmPresent) return false;
  if (!registry.ok || Object.keys(registry.value.accounts).length > 0) return false;
  if (!auth.ghPresent) return true;
  return auth.gh.ok && auth.gh.value.accounts.length === 0;
}

function mergeNames(registry: Result<Registry>, auth: DoctorAuth): Named[] {
  const recorded = registry.ok ? recordedNames(registry.value) : [];
  const mark: RecordedState = registry.ok ? 'absent' : 'unknown';
  return [...recorded, ...extraNames(recorded, auth, mark)];
}

function recordedNames(registry: Registry): Named[] {
  return Object.entries(registry.accounts).map(([name, entry]) => ({
    name, entry, recorded: 'recorded' as const,
  }));
}

function extraNames(recorded: readonly Named[], auth: DoctorAuth, mark: RecordedState): Named[] {
  const seen = new Set(recorded.map((item) => keyOf(item.name)));
  const extras = [...storeNames(auth), ...ghNames(auth)].filter((name) => keep(seen, name));
  extras.sort(byName);
  return extras.map((name) => ({ name, recorded: mark }));
}

function keep(seen: Set<string>, name: string): boolean {
  const key = keyOf(name);
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

function storeNames(auth: DoctorAuth): readonly string[] {
  return auth.stored.ok ? auth.stored.value : [];
}

function ghNames(auth: DoctorAuth): string[] {
  if (!auth.gh.ok) return [];
  return auth.gh.value.accounts.map((account) => account.login);
}

function byName(left: string, right: string): number {
  const [a, b] = [keyOf(left), keyOf(right)];
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function toRow(item: Named, auth: DoctorAuth, pinned: string | null): AccountRow {
  return {
    name: item.name,
    thisClone: pinned !== null && same(pinned, item.name),
    recorded: item.recorded,
    git: gitCell(item, auth),
    gh: ghCell(item, auth),
  };
}

/**
 * `stored` only when GCM is the helper and holds the account. Held under
 * another helper is named, not called `stored`. "The first push signs in"
 * is GCM's promise, so only then. A missing account is otherwise `unknown`,
 * including a store that could not be read: a failed read must not look
 * like "not signed in".
 */
function gitCell(item: Named, auth: DoctorAuth): string {
  if (item.entry && !githubHost(item.entry)) return HOST_SIGN_IN;
  if (!auth.gcmPresent || !auth.stored.ok) return 'unknown';
  if (listed(auth.stored.value, item.name)) return storedHow(auth);
  return auth.helperIsGcm ? NOT_YET : 'unknown';
}

function storedHow(auth: DoctorAuth): string {
  return auth.helperIsGcm ? 'stored' : STORED_UNUSED;
}

/**
 * `not installed` is stated once, on the machine line (`gh active`). A row
 * that repeated it would hide the git cell. Non-GitHub accounts have no gh
 * cell either: gh does not sign those hosts in (ADR-009).
 */
function ghCell(item: Named, auth: DoctorAuth): string | null {
  if ((item.entry && !githubHost(item.entry)) || !auth.ghPresent) return null;
  if (!auth.gh.ok) return 'unknown';
  return ghReadiness(item.name, auth);
}

function ghReadiness(name: string, auth: DoctorAuth): string {
  if (!auth.gh.ok) return 'unknown';
  const login = auth.gh.value.accounts.find((account) => same(account.login, name));
  if (!login) return 'not signed in';
  const active = auth.gh.value.active;
  return active !== null && same(active, name) ? 'active' : 'signed in';
}

function githubHost(entry: Account): boolean {
  return (entry.host ?? 'github') === 'github';
}

function sourcesEmpty(registry: Result<Registry>, auth: DoctorAuth): boolean {
  if (!registry.ok || Object.keys(registry.value.accounts).length > 0) return false;
  if (!auth.gcmPresent || !auth.stored.ok || auth.stored.value.length > 0) return false;
  if (!auth.ghPresent) return true;
  return auth.gh.ok && auth.gh.value.accounts.length === 0;
}

function sourceWarnings(registry: Result<Registry>, auth: DoctorAuth): SourceWarning[] {
  return [registryWarning(registry), storeWarning(auth), ghQueryWarning(auth)].filter(isWarning);
}

function isWarning(warning: SourceWarning | null): warning is SourceWarning {
  return warning !== null;
}

/** Same shape as status's registryUnread. Outside a clone there is no clone account to compare. */
function registryWarning(registry: Result<Registry>): SourceWarning | null {
  if (registry.ok) return null;
  return {
    tag: 'account',
    message: 'the account registry could not be read, so recorded accounts are unknown.',
    detail: 'see: repown accounts list',
  };
}

/** Not installed is the machine line `GCM  not found`. A warning is a read that failed. */
function storeWarning(auth: DoctorAuth): SourceWarning | null {
  if (!auth.gcmPresent || auth.stored.ok) return null;
  return { tag: 'store', message: 'stored accounts could not be read: ' + auth.stored.error, detail: null };
}

function ghQueryWarning(auth: DoctorAuth): SourceWarning | null {
  if (!auth.ghPresent || auth.gh.ok) return null;
  return {
    tag: 'gh',
    message: 'could not be queried (' + auth.gh.error + '), so signed-in accounts are unknown.',
    detail: 'check it yourself: gh auth status',
  };
}

function same(left: string, right: string): boolean {
  return keyOf(left) === keyOf(right);
}

function keyOf(name: string): string {
  return name.toLowerCase();
}

function listed(names: readonly string[], name: string): boolean {
  return names.some((candidate) => same(candidate, name));
}

export function formatAccountLines(report: AccountReport): string[] {
  if (report.rows.length === 0) return emptyLines(report);
  const width = Math.max(NAME_WIDTH, ...report.rows.map((row) => row.name.length + 1));
  return report.rows.map((row) => formatRow(row, width));
}

function emptyLines(report: AccountReport): string[] {
  if (report.none) return pointed(NONE_YET);
  if (report.gcmMissing) return pointed(NO_GCM);
  return [];
}

function pointed(line: string): string[] {
  return ['  ' + line, '  ' + SETUP_POINTER];
}

/** Names share one column, widened for the longest so no row runs into the next cell. */
function formatRow(row: AccountRow, width: number): string {
  return '  ' + row.name.padEnd(width) + ' ' + rowRest(row);
}

function rowRest(row: AccountRow): string {
  const body = rowBody(row);
  return row.thisClone ? '(this clone)  ' + body : body;
}

function rowBody(row: AccountRow): string {
  const parts = [recordedPhrase(row), 'git: ' + row.git];
  if (row.gh) parts.push('gh: ' + row.gh);
  return parts.filter((part) => part !== '').join(' · ');
}

function recordedPhrase(row: AccountRow): string {
  if (row.recorded === 'absent') return 'not recorded by repown';
  if (row.recorded === 'unknown') return 'recorded: unknown';
  return '';
}

/** The machine default, and who a new clone of each recorded account's repository commits as (ADR-036). */
interface Defaults {
  readonly machine: MachineDefault;
  /** Empty when the registry could not be read: no row then, so nothing reads as covered. */
  readonly newClones: readonly NewClones[];
}

async function readDefaults(registry: Result<Registry>): Promise<Defaults> {
  const [machine, newClones] = await Promise.all([readMachineDefault(), registry.ok ? readNewClones(registry.value) : []]);
  return { machine, newClones };
}

/** Prints the machine and its accounts; returns how many sources could not be read. */
function printReport(repo: RepoState, auth: AuthState, registry: Result<Registry>, defaults: Defaults): number {
  out.heading(DOCTOR_TITLE);
  const unpinned = unpinnedClone(repo);
  if (unpinned) printClone(repo);
  printMachine(auth, unpinned ? MACHINE_FOR_GITHUB : MACHINE);
  const shell = printDefault(defaults, registry);
  // In an unpinned clone the rows are github.com's sign-ins, none of them this clone's.
  const report = accountRows(registry, auth, unpinned ? null : pinnedOf(repo));
  printAccounts(report);
  out.line();
  return report.warnings.length + shell;
}

/**
 * Who a clone repown hasn't pinned commits as (ADR-033): read-only, and the useConfigOnly
 * advice is printed, never run. Returns how many warnings it printed (the shell's variables).
 */
function printDefault(defaults: Defaults, registry: Result<Registry>): number {
  const { machine } = defaults;
  out.heading(DEFAULT_HEADING);
  out.field('user.name', out.printable(machine.name ?? 'none'));
  out.field('user.email', machine.email ? out.printable(machine.email) + '   (' + emailWhere(machine.emailFile) + ')' : 'none: ' + withoutEmail(machine));
  if (machine.email && registry.ok) out.field('belongs to', out.printable(ownerOfEmail(machine.email, registry.value) ?? 'no recorded account'));
  printPush(machine);
  const advice = refuseAdvice(machine, (path) => out.displayPath(path));
  if (advice) out.detail(out.printable(advice));
  for (const [index, rule] of machine.includeIfs.entries()) out.field(index === 0 ? 'includeIf' : '', out.printable(rule.condition + ' -> ' + rule.path));
  printNewClones(defaults);
  for (const name of machine.env) out.warn('shell', name + ' is set: the guard refuses every push while it is');
  return machine.env.length;
}

/**
 * Who a new clone of each account's repository commits as, as git answers it, and where that
 * is someone else the rule to paste: optional, printed, never run, and no warning (ADR-036).
 */
function printNewClones({ machine, newClones }: Defaults): void {
  for (const [index, entry] of newClones.entries()) {
    out.field(index === 0 ? 'new clones' : '', out.printable(newClonesLine(entry)));
    for (const line of ruleAdvice(entry, machine, out.displayPath) ?? []) out.detail(out.printable(line));
  }
}

const DEFAULT_HEADING = "Machine default (who a clone repown hasn't pinned commits and pushes as)";

/** Who such a clone signs in to github.com as, and who clones under an organisation's path do. */
function printPush(machine: MachineDefault): void {
  const where = (file: string | null): string => file ? '   (' + out.displayPath(out.printable(file)) + ')' : '';
  out.field('pushes as', machine.pushUser ? out.printable(machine.pushUser) + ' on github.com' + where(machine.pushFile) : 'none set: the credential helper picks the account');
  for (const scoped of machine.scopedUsernames) {
    const said = scoped.overridden ? ', overridden by a later entry' : '';
    out.field('', 'under ' + out.printable(scoped.url + ': ' + scoped.user) + said + where(scoped.file));
  }
}

function emailWhere(file: string | null): string {
  return file ? out.displayPath(out.printable(file)) : 'set for every git command: -c or GIT_CONFIG_*';
}

/**
 * Said first, since the machine below is github.com's: why origin gets no pin, and the helper
 * that serves origin's URL, named with no verdict (repown can't judge a helper it doesn't pin for).
 */
function printClone(repo: RepoState): void {
  out.heading('This clone');
  out.field('sign-in', unpinnedReason(repo) + ', so no credential is pinned here');
  // Over SSH git asks no credential helper.
  if (credentialTarget(repo)?.scheme !== 'ssh') out.field('helper', out.printable(repo.helper ?? 'none configured'));
}

/** Read from the URL git uses for origin, after insteadOf, which is what credentialKeys follows. */
function unpinnedReason(repo: RepoState): string {
  if (credentialTarget(repo)?.scheme === 'ssh') return 'origin is an SSH URL';
  if (repo.credentialHost.id === 'github') return 'origin is not an HTTPS URL';
  if (repo.credentialHost.id === 'generic') return 'origin is not on GitHub';
  return 'origin is on ' + repo.credentialHost.label;
}

function credentialTarget(repo: RepoState): GitUrl | null {
  return repo.credentialUrl ? parseGitUrl(repo.credentialUrl) : null;
}

function printMachine(auth: AuthState, heading: string): void {
  out.heading(heading);
  out.field('helper', out.printable(auth.helper ?? 'none configured'));
  out.field('GCM', auth.gcmPath === null ? 'not found' : out.displayPath(auth.gcmPath));
  out.field('gh active', activeAccountLabel(auth));
}

/** repown.account, else the credential username. No marker outside a clone. */
function pinnedOf(repo: RepoState): string | null {
  if (!repo.isRepo) return null;
  return repo.identity.owner ?? repo.identity.account;
}

function printAccounts(report: AccountReport): void {
  out.heading('Accounts');
  for (const line of formatAccountLines(report)) out.line(line);
  for (const warning of report.warnings) warnSource(warning);
}

function warnSource(warning: SourceWarning): void {
  out.warn(warning.tag, warning.message);
  if (warning.detail) out.detail(warning.detail);
}

/** What the helper check found: the exit code, and the closing line that says it. */
interface Diagnosis {
  readonly code: number;
  readonly verdict: string;
}

function diagnose(auth: AuthState, ssoAt: string): Diagnosis {
  if (auth.ghIsHelper) return diagnoseGhHelper(auth);
  if (!auth.helperIsGcm) return diagnoseUnknownHelper(auth);
  return diagnoseHealthy(auth, ssoAt);
}

const READY = 'ready: each clone signs in as its own account through Git Credential Manager';
const READY_EMPTY = 'ready · no accounts stored yet: the first push signs in once';
const GH_PROBLEM = '1 problem: gh answers git\'s sign-in requests: run repown fix';

/** Like status: a blank line and the verdict, on stderr. The report above adds no blank of its own. */
function closeDoctor(line: string): void {
  out.note('');
  out.note(line);
}

/** A source that could not be read is a warning above; the verdict counts it, as status does. */
function warningTally(count: number): string {
  if (count === 0) return '';
  return ' · ' + count + (count === 1 ? ' warning' : ' warnings');
}

function diagnoseGhHelper(auth: AuthState): Diagnosis {
  out.fail('helper', 'gh is the credential helper for github.com.');
  out.detail('It serves ONLY its active account and returns nothing for any');
  out.detail('other, so every repository pinned to a different account is');
  out.detail('prompted for a password -- and `gh auth switch` moves the problem');
  out.detail('rather than fixing it.');
  ghHelperActive(auth);
  ghHelperFiles(auth);
  out.line();
  out.line('  fix: repown fix');
  return { code: 1, verdict: GH_PROBLEM };
}

/** On its own line, and only when known: an empty "()" used to read as a bug. */
function ghHelperActive(auth: AuthState): void {
  if (auth.gh.ok && auth.gh.value.active) out.detail('Active right now: ' + out.printable(auth.gh.value.active));
}

function ghHelperFiles(auth: AuthState): void {
  const files = [...new Set(auth.ghHelperOrigins.map((entry) => entry.file))];
  if (files.length === 0) return;
  out.detail('');
  out.detail('Installed by `gh auth setup-git`, in:');
  for (const file of files) out.detail('  ' + file);
}

function diagnoseUnknownHelper(auth: AuthState): Diagnosis {
  if (!auth.helper) return diagnoseNoHelper();
  const helper = out.printable(auth.helper);
  out.warn('helper', 'github.com is served by "' + helper + '", which repown has no opinion about.');
  out.detail('The per-repository pin (credential.<url>.username) only works if');
  out.detail('that helper honours it.');
  return { code: 0, verdict: unchecked(helper) };
}

/** Nothing serves github.com, so a push has nothing to sign in with: say so, and the fix. */
function diagnoseNoHelper(): Diagnosis {
  out.warn('helper', 'no credential helper serves github.com, so a push has nothing to sign in with.');
  out.detail('Install Git Credential Manager (Git for Windows includes it), then: git credential-manager configure');
  return { code: 0, verdict: 'unchecked: no credential helper serves github.com: git credential-manager configure' };
}

function unchecked(helper: string): string {
  return 'unchecked: repown can\'t tell whether ' + helper + ' honours the per-clone pin';
}

function diagnoseHealthy(auth: AuthState, ssoAt: string): Diagnosis {
  explainGcm();
  const empty = emptyStore(auth);
  if (empty) warnEmptyStore();
  ssoNote(ssoAt);
  return { code: 0, verdict: empty ? READY_EMPTY : READY };
}

function explainGcm(): void {
  out.line('  Credentials come from Git Credential Manager, which stores one per');
  out.line('  account and picks per repository from credential.<url>.username. No');
  out.line('  switching is needed for git, and `gh auth switch` affects the CLI only.');
  out.line();
}

function emptyStore(auth: AuthState): boolean {
  return auth.stored.ok && auth.stored.value.length === 0;
}

function warnEmptyStore(): void {
  out.warn('store', 'no accounts stored yet -- the first push will sign in once.');
  out.line();
}

// Not a check -- repown cannot see this coming (ADR-013, "Deliberately
// not done"). A credential that is otherwise healthy still fails the moment
// it touches an org it is not SSO-authorized for, and that failure looks
// identical to a bad token. Printed unconditionally so it is there before it
// is needed. The authorization is the org's SSO settings on the GitHub host
// the diagnosis is about.
function ssoNote(host: string): void {
  out.line('  If a push fails although the account is stored, the org may need SSO');
  out.line('  authorization: authorize it in the org\'s SSO settings on ' + host);
}

/** The origin's host where repown pins a credential (GitHub over HTTPS), github.com otherwise. */
function ssoHost(repo: RepoState): string {
  return (pinsCredential(repo) ? credentialTarget(repo)?.host : null) ?? 'github.com';
}

/** A clone with an origin repown pins no credential for. No origin reads as outside a clone. */
function unpinnedClone(repo: RepoState): boolean {
  return repo.url !== null && !pinsCredential(repo);
}

/** The origin's URL where repown pins a credential; github.com otherwise, as outside a clone. */
function probeUrl(repo: RepoState): string | undefined {
  return pinsCredential(repo) ? repo.credentialUrl ?? undefined : undefined;
}

/** In an unpinned clone a passing verdict says it is about github.com, not this clone. */
function scoped(repo: RepoState, found: Diagnosis): string {
  return unpinnedClone(repo) && found.code === 0 ? 'for github.com, ' + found.verdict : found.verdict;
}
