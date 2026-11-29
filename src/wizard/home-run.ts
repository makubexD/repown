// The start screen: a summary of this folder, then one menu. Each action prints
// the command it stands for and runs that command's own run(). Loaded only
// through the runner start.ts returns, so a typed command never imports it.
// Once fix, doctor, accounts add or accounts remove has run, failed or not, the screen opens again (ADR-028),
// and so it does after the batch setup of the clones your accounts own (ADR-034).
//
// Quit exits 0. Esc and Ctrl-C exit 130, the same cancel setup uses. Neither writes.

import fixCommand from '../commands/fix.ts';
import setupCommand from '../commands/setup.ts';
import { Git } from '../core/git.ts';
import doctorCommand from '../commands/doctor.ts';
import accountsGroup, { asked } from '../commands/accounts.ts';
import newClonesGroup from '../commands/new-clones.ts';
import { COMMANDS } from '../program.ts';
import { parseArgs, type Args } from '../ui/args.ts';
import { specFor, type Command } from '../ui/command.ts';
import { loadEntries } from '../ui/dispatch.ts';
import * as out from '../ui/format.ts';
import { renderTopHelp } from '../ui/help.ts';
import { CANCEL, runFlow, type Pass, type Prompter } from './engine.ts';
import { identityOf, readHome, readSignedIn, type HomeState, type Identity } from './home-context.ts';
import {
  BACK as HOME_BACK, INTERRUPTED, MENU, accountChoices, accountOfChoice, batchArgv, batchReview, batchSummary, commandFor, homeNote,
  listedClones, menuItems, ownedPending, shownPath, summaryLines, type BatchResult, type OwnedClone,
} from './home-flow.ts';
import {
  BACK_LABEL, BATCH_SURE, BUSY, CANCELLED, QUIT, WHAT_NEXT, WHICH_ACCOUNT, WHICH_CLONE, batchRun, batchStarted, homeTitle,
  recordBlocked, removeLabel, removeNote, removeQuestion,
} from './home-text.ts';
import { writeProblem } from '../core/registry.ts';
import { formatCommand, loginStep, newAccountOf, printable, profileSteps, type AccountContext } from './setup-flow.ts';
import { COMMAND_MARK } from './review-text.ts';
import { suggester } from './setup-context.ts';
import { choosePrompter, firstBlocking, runSetup } from './setup-run.ts';
import { relative } from 'node:path';

const CANCELLED_CODE = 130;

export interface HomeRunDeps {
  /** The prompter to ask with. Production chooses the real one. */
  readonly prompter?: Prompter;
  readonly cwd?: string;
  /** Tests pass a fake read. Production reads this folder. */
  readonly read?: (cwd: string) => Promise<HomeState>;
  /** Tests pass a fake profile lookup. Production asks the host, once per login. */
  readonly suggest?: AccountContext['suggest'];
  /** Tests pass fixed sign-ins. Production reads gh and GCM once, when the name question first asks. */
  readonly signedIn?: AccountContext['signedIn'];
  /** Tests pass a fixed global identity. Production reads it when Record an account is chosen. */
  readonly identity?: (cwd: string) => Promise<Identity>;
}

/** The account questions from the top. Back from the login returns to the menu, as `opening`. */
const FIRST_PASS: Pass = { answers: {}, start: 0, given: new Set(), history: [], toOpening: true, showOpening: false };

export async function runHome(deps: HomeRunDeps = {}): Promise<number> {
  const prompter = deps.prompter ?? await choosePrompter();
  try {
    return await openHome(prompter, deps);
  } finally {
    prompter.close();
  }
}

/** A machine-level action ran: open the start screen again, read afresh (ADR-028). */
const AGAIN = Symbol('again');

async function openHome(prompter: Prompter, deps: HomeRunDeps): Promise<number> {
  for (;;) {
    const code = await homeRound(prompter, deps);
    if (code !== AGAIN) return code;
  }
}

async function homeRound(prompter: Prompter, deps: HomeRunDeps): Promise<number | typeof AGAIN> {
  const cwd = deps.cwd ?? process.cwd();
  prompter.intro?.(homeTitle(printable(cwd)));
  prompter.busy?.(BUSY);
  const home = await (deps.read ?? readHome)(cwd);
  showLines(prompter, summaryLines(home));
  const note = homeNote(home);
  if (note) prompter.note(note);
  return chooseNext(prompter, home, deps);
}

async function chooseNext(prompter: Prompter, home: HomeState, deps: HomeRunDeps): Promise<number | typeof AGAIN> {
  for (;;) {
    const picked = await prompter.choose(WHAT_NEXT, menuItems(home));
    if (picked === CANCEL) return finish(prompter, CANCELLED, CANCELLED_CODE);
    const code = await dispatchChoice(picked, prompter, home, deps);
    if (code !== null) return code;
  }
}

/** Setup, help and Quit end the screen; once fix, doctor, accounts add or remove has run, it comes back. */
async function dispatchChoice(picked: string, prompter: Prompter, home: HomeState, deps: HomeRunDeps): Promise<number | null | typeof AGAIN> {
  if (picked === MENU.quit) return finish(prompter, QUIT, 0);
  if (picked === MENU.help) return showTopHelp(prompter);
  if (picked === MENU.setup) return pickClone(prompter, home);
  if (picked === MENU.batch) return setUpOwned(prompter, home);
  if (picked === MENU.fix) return again(runOwn(prompter, fixCommand, [], commandFor({ kind: 'fix' })));
  if (picked === MENU.newClones) return again(runOwn(prompter, newClonesGroup.actions['on']!, [], commandFor({ kind: 'newClones' })));
  if (picked === MENU.doctor) return again(runOwn(prompter, doctorCommand, [], commandFor({ kind: 'doctor' })));
  if (picked === MENU.account) return recordAccount(prompter, home, deps);
  if (picked === MENU.remove) return removeAccount(prompter, home);
  return finish(prompter, QUIT, 0);
}

async function pickClone(prompter: Prompter, home: HomeState): Promise<number | null> {
  const list = listedClones(home);
  if (list.more) showLines(prompter, [list.more]);
  const options = [...list.clones, { value: HOME_BACK, label: BACK_LABEL }];
  const picked = await prompter.choose(WHICH_CLONE, options);
  if (picked === CANCEL) return finish(prompter, CANCELLED, CANCELLED_CODE);
  if (picked === HOME_BACK) return null;
  return runInClone(prompter, picked);
}

async function runInClone(prompter: Prompter, cwd: string): Promise<number> {
  const argv = commandFor({ kind: 'setup', path: cwd });
  handOver(prompter, argv);
  return runSetup(setupArgs(cwd), { interactive: true, prompter });
}

/**
 * The clones your accounts own (ADR-034): the review, then a confirm with Back first (Enter
 * twice runs nothing), then setup's own run() in each, a summary, and the screen again.
 */
async function setUpOwned(prompter: Prompter, home: HomeState): Promise<number | null | typeof AGAIN> {
  const owned = ownedPending(home);
  showLines(prompter, batchReview(home));
  const sure = await prompter.choose(BATCH_SURE, [{ value: HOME_BACK, label: BACK_LABEL }, { value: MENU.batch, label: batchRun(owned.length) }]);
  if (sure === CANCEL) return finish(prompter, CANCELLED, CANCELLED_CODE);
  if (sure === HOME_BACK) return null;
  if (prompter.outro) prompter.outro(batchStarted(owned.length)); else out.detail(batchStarted(owned.length));
  prompter.suspend?.();
  await runEach(owned, home.cwd);
  return AGAIN;
}

/**
 * One clone after another, each setup's own run(). Ctrl-C is setup's: while its steps run it
 * stops them (exit 130) and the batch stops there; at any other moment it ends repown, as a
 * typed setup does, so no clone carries on from a read Ctrl-C cut short.
 */
async function runEach(owned: readonly OwnedClone[], cwd: string): Promise<void> {
  const results: BatchResult[] = [];
  for (const entry of owned) {
    const result = await setUpOne(entry, cwd);
    results.push(result);
    if (result.code === INTERRUPTED) break;
  }
  printSummary(results, cwd, owned.length);
}

async function setUpOne(entry: OwnedClone, cwd: string): Promise<BatchResult> {
  process.stderr.write('\n');
  out.detail(out.accent(process.stderr, '── ' + shownPath(cwd, entry.path)));
  try {
    const parsed = parseArgs(batchArgv(entry).slice(1), specFor(setupCommand));
    const code = parsed.ok ? await setupCommand.run(parsed.value) : 2;
    const blocker = code === 0 ? (await firstBlocking(new Git(entry.path)))?.summary ?? null : null;
    return { path: entry.path, code, blocker };
  } catch (error) {
    // One clone's failure is that clone's: say it, and go on with the next.
    out.fail('setup', printable(new Error('setup failed in ' + entry.path, { cause: error }).message + ': ' + String(error)));
    return { path: entry.path, code: 1, blocker: null };
  }
}

function printSummary(results: readonly BatchResult[], cwd: string, planned: number): void {
  const [first, ...rest] = batchSummary(results, cwd, planned);
  const clean = results.length === planned && results.every((result) => result.code === 0 && !result.blocker);
  process.stderr.write('\n');
  out.detail(out.marked(clean ? 'ok' : 'warn', process.stderr, first!));
  for (const line of rest) out.detail('  ' + line);
}

/**
 * Setup's own questions for a new account (login, host, name, email) in this frame,
 * then `accounts add` with every answer as a flag, so it has nothing left to ask.
 */
async function recordAccount(prompter: Prompter, home: HomeState, deps: HomeRunDeps): Promise<number | null | typeof AGAIN> {
  // The same reasons accounts add would give on save, before anyone answers four questions for nothing.
  const blocked = writeProblem(home.registry);
  if (blocked) { prompter.note(recordBlocked(printable(blocked))); return null; }
  const ctx = accountContext(home, deps, await (deps.identity ?? identityOf)(home.cwd));
  const walk = await runFlow({ steps: [loginStep(ctx), ...profileSteps(ctx)] }, ctx, FIRST_PASS, prompter);
  if (walk.status === 'cancelled') return finish(prompter, CANCELLED, CANCELLED_CODE);
  if (walk.status === 'opening') return null;
  const argv = commandFor({ kind: 'account', ...newAccountOf(walk.answers, ctx) });
  return again(runOwn(prompter, accountsGroup.actions['add']!, argv.slice(2), argv));
}

/** Which account, then a confirm that says what stays; Back from either returns to the menu. */
async function removeAccount(prompter: Prompter, home: HomeState): Promise<number | null | typeof AGAIN> {
  const picked = await prompter.choose(WHICH_ACCOUNT, [...accountChoices(home), { value: HOME_BACK, label: BACK_LABEL }]);
  if (picked === CANCEL) return finish(prompter, CANCELLED, CANCELLED_CODE);
  const login = accountOfChoice(picked);
  if (login === null) return null;
  const shown = printable(login);
  showLines(prompter, [removeNote(shown)]);
  // Back first: Enter twice in a row must not remove anything.
  const sure = await prompter.choose(removeQuestion(shown), [{ value: HOME_BACK, label: BACK_LABEL }, { value: MENU.remove, label: removeLabel(shown) }]);
  if (sure === CANCEL) return finish(prompter, CANCELLED, CANCELLED_CODE);
  if (sure === HOME_BACK) return null;
  const argv = commandFor({ kind: 'remove', login });
  return again(runOwn(prompter, accountsGroup.actions['remove']!, argv.slice(2), argv));
}

/** The command has said how it went, in its own output; the start screen opens again. */
async function again(ran: Promise<number>): Promise<typeof AGAIN> {
  await ran;
  return AGAIN;
}

function accountContext(home: HomeState, deps: HomeRunDeps, machineIdentity: Identity): AccountContext {
  const recorded = home.registry.ok ? home.registry.value.accounts : {};
  return {
    recorded, host: 'github', machineIdentity,
    suggest: deps.suggest ?? suggester(), signedIn: deps.signedIn ?? once(() => readSignedIn(home.cwd)),
  };
}

function once<T>(read: () => Promise<T>): () => Promise<T> {
  let kept: Promise<T> | undefined;
  return () => (kept ??= read());
}

async function runOwn(prompter: Prompter, command: Command, tokens: readonly string[], argv: readonly string[]): Promise<number> {
  handOver(prompter, argv);
  prompter.suspend?.();
  const parsed = parseArgs(tokens, specFor(command));
  if (!parsed.ok) { out.fail('repown', parsed.error); return 2; }
  // Record an account said while asking what accounts add would warn about a typed login.
  return command.run(command === accountsGroup.actions['add'] ? asked(parsed.value) : parsed.value);
}

function setupArgs(cwd: string): Args {
  return { positional: [], flags: new Map([['cwd', cwd]]) };
}

function finish(prompter: Prompter, message: string, code: number): number {
  prompter.outro?.(message, code === CANCELLED_CODE);
  return code;
}

function showLines(prompter: Prompter, lines: readonly string[]): void {
  if (prompter.show) {
    prompter.show(lines);
    return;
  }
  for (const line of lines) out.line('  ' + line);
}

/** Closes the start screen's frame on the command it hands over to. */
function handOver(prompter: Prompter, argv: readonly string[]): void {
  const line = COMMAND_MARK + formatCommand(argv);
  if (prompter.outro) prompter.outro(line);
  else out.detail(line);
}

async function showTopHelp(prompter: Prompter): Promise<number> {
  handOver(prompter, ['--help']);
  const entries = await loadEntries(COMMANDS);
  for (const line of renderTopHelp(entries)) out.line(line);
  return 0;
}
