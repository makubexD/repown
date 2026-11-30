// `repown new-clones on | off` (ADR-037): the rule that makes a new clone commit and sign in
// as its owner's account, written and removed through git, through the real entry point.
// N3-N11, P1. Every test has its own home folder: the rule's file is `~/.gitconfig-<login>`.

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onQuestion } from '../src/commands/new-clones.ts';
import { registryPath } from '../src/core/registry.ts';
import { gitIgnoresHasconfig } from '../src/core/version.ts';
import { displayPath } from '../src/ui/format.ts';
import { sandbox, type Sandbox } from './helpers.ts';
import { ownHome } from './new-clones-helpers.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const DEFAULT_WORK = '[user]\n\tname = Octo Work\n\temail = octo-work@example.invalid\n[credential]\n\tusername = octo-work\n';
const URLS = ['https://github.com/octocat/repo.git', 'git@github.com:octocat/repo.git', 'ssh://git@github.com/octocat/repo.git'];
const ACCOUNTS = {
  'octo-work': { name: 'Octo Work', email: 'octo-work@example.invalid' },
  octocat: { name: 'Octo Cat', email: 'octocat@example.invalid' },
};

/** A default address set for every git command, which no file outranks. */
const FORCED = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.email', GIT_CONFIG_VALUE_0: 'octo-work@example.invalid' };

interface Run {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

test('N11 a git older than 2.36 ignores the rule; one whose version can\'t be read is not called too old', () => {
  for (const text of ['git version 2.35.9', 'git version 2.9.5', 'git version 1.9.0.windows.1']) assert.equal(gitIgnoresHasconfig(text), true, text);
  for (const text of ['git version 2.36.0', 'git version 2.50.1.windows.1', 'git version 3.0.0', '', 'not git']) assert.equal(gitIgnoresHasconfig(text), false, text);
});

describe('repown new-clones', () => {
  let box: Sandbox;
  let home: string;
  let restore: () => void;
  beforeEach(() => {
    box = sandbox();
    home = join(box.dir, '..', 'home');
    mkdirSync(home);
    restore = ownHome(home);
    record(ACCOUNTS);
    box.writeGlobalConfig(DEFAULT_WORK);
  });
  afterEach(() => { restore(); box.dispose(); });

  function record(accounts: Record<string, { name: string; email: string; host?: string }>): void {
    mkdirSync(dirname(registryPath()), { recursive: true });
    writeFileSync(registryPath(), JSON.stringify({ accounts }));
  }

  function repown(args: readonly string[], env: NodeJS.ProcessEnv = {}): Run {
    const run = spawnSync(process.execPath, [CLI, 'new-clones', ...args], { cwd: home, input: '', env: { ...process.env, TERM: 'dumb', ...env }, encoding: 'utf8' });
    return { status: run.status ?? -1, stdout: run.stdout, stderr: run.stderr };
  }

  const globalText = (): string => readFileSync(process.env['GIT_CONFIG_GLOBAL']!, 'utf8');
  const ruleFile = (login = 'octocat'): string => join(home, '.gitconfig-' + login);

  /** What a clone with this remote gets for a key, asked from the home folder (outside any repository). */
  function inClone(url: string, key: string): string {
    return execFileSync('git', ['-c', 'remote.probe.url=' + url, 'config', '--get', key], { cwd: home, encoding: 'utf8' }).trim();
  }

  /** The username git sends for github.com, in `cwd`, with any extra `-c` settings. */
  function usernameSent(cwd: string, extra: readonly string[] = []): string {
    const log = join(home, 'helper.log');
    writeFileSync(log, '');
    const helper = '!f() { cat >> "' + log.replace(/\\/g, '/') + '"; echo password=x; }; f';
    spawnSync('git', [...extra, '-c', 'credential.helper=', '-c', 'credential.helper=' + helper, 'credential', 'fill'], { cwd, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' });
    return readFileSync(log, 'utf8').split('\n').find((line) => line.startsWith('username=')) ?? 'none';
  }

  test('N3 P1 on, with --yes: the file and the rules are written, a fresh clone commits and signs in as the account, and the undo is printed', () => {
    const run = repown(['on', 'octocat', '--yes']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /octocat: new clones commit as octo-work@example\.invalid, not as octocat@example\.invalid/);
    assert.ok(run.stdout.includes('    create  ' + displayPath(ruleFile())), run.stdout);
    assert.match(run.stdout, / {14}user\.name = Octo Cat\n {14}user\.email = octocat@example\.invalid\n {14}credential\.https:\/\/github\.com\.username = octocat\n/);
    assert.match(run.stdout, / {14}https:\/\/github\.com\/octocat\/…  ->  ~\/\.gitconfig-octocat\n {14}git@github\.com:octocat\/…  ->  ~\/\.gitconfig-octocat\n {14}ssh:\/\/git@github\.com\/octocat\/…  ->  ~\/\.gitconfig-octocat\n/);
    assert.match(run.stdout, /Undo at any time: {2}repown new-clones off octocat/);
    assert.match(run.stdout, /OK {4}new-clones octocat: new clones now commit as octocat@example\.invalid\n/);
    assert.doesNotMatch(run.stdout, /sign in as octocat/, 'the sign-in is written, and measured in the lines below, but never claimed by the command');
    for (const url of URLS) {
      assert.equal(inClone(url, 'user.email'), 'octocat@example.invalid', url);
      assert.equal(inClone(url, 'user.name'), 'Octo Cat', url);
    }
    assert.equal(inClone('https://github.com/octo-work/x.git', 'user.email'), 'octo-work@example.invalid', 'another account\'s clone keeps the default');
    assert.equal(usernameSent(home, ['-c', 'remote.probe.url=' + URLS[0]]), 'username=octocat');
    assert.equal(usernameSent(home), 'username=octo-work', 'a clone no rule matches still sends the default');
    box.git('remote', 'add', 'origin', URLS[0]!);
    box.git('config', '--local', 'credential.https://github.com.username', 'octo-pin');
    assert.equal(usernameSent(box.dir), 'username=octo-pin', 'a clone\'s own pin is read last');
    const again = repown(['on', 'octocat', '--yes']);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /OK {4}new-clones octocat: new clones already commit as octocat@example\.invalid/);
  });

  test('N4 --dry-run shows it and writes nothing; so does no terminal without --yes', () => {
    const before = globalText();
    const dry = repown(['on', 'octocat', '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /create {2}/);
    assert.match(dry.stdout, /\(dry run -- nothing was changed\)/);
    const unasked = repown(['on', 'octocat']);
    assert.equal(unasked.status, 1);
    assert.match(unasked.stderr, /FAIL {2}new-clones this changes your global git config, so it needs confirmation\./);
    assert.equal(globalText(), before);
    assert.equal(existsSync(ruleFile()), false);
  });

  test('N5 off removes exactly what on wrote: the global config and the home folder are as before', () => {
    const before = globalText();
    const files = readdirSync(home).sort();
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    assert.notEqual(globalText(), before);
    const dry = repown(['off', 'octocat', '--dry-run']);
    assert.ok(dry.stdout.includes('    delete  ' + displayPath(ruleFile())), dry.stdout);
    assert.notEqual(globalText(), before, 'a dry run removes nothing');
    const off = repown(['off', 'octocat', '--yes']);
    assert.equal(off.status, 0, off.stdout + off.stderr);
    assert.ok(off.stdout.includes('OK    new-clones octocat: removed 3 rules and ' + displayPath(ruleFile()) + '\n'), off.stdout);
    assert.equal(globalText(), before);
    assert.deepEqual(readdirSync(home).sort(), files);
    assert.match(repown(['off', 'octocat', '--yes']).stdout, /octocat: nothing to remove/);
  });

  test('off leaves a file whose content is no longer what repown wrote, and says so', () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    execFileSync('git', ['config', '--file', ruleFile(), 'core.editor', 'vi']);
    const off = repown(['off', 'octocat', '--yes']);
    assert.equal(off.status, 0, off.stderr);
    assert.match(off.stdout, /kept {4}.*\(repown can't tell it wrote this file as it is now\)/);
    assert.equal(existsSync(ruleFile()), true);
    assert.doesNotMatch(globalText(), /includeIf/);
  });

  test('N6 no account named: every account whose new clones are wrong, in one preview', () => {
    record({ ...ACCOUNTS, 'octo-two': { name: 'Octo Two', email: 'octo-two@example.invalid' } });
    const run = repown(['on', '--yes']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(run.stdout.match(/create {2}/g)?.length, 2, run.stdout);
    assert.doesNotMatch(run.stdout, /octo-work:/, 'the default\'s own account needs nothing');
    assert.equal(inClone('https://github.com/octo-two/x.git', 'user.email'), 'octo-two@example.invalid');
    assert.equal(inClone(URLS[0]!, 'user.email'), 'octocat@example.invalid');
    assert.match(repown(['on', '--yes']).stdout, /nothing to do: new clones of every recorded account already commit as it/);
  });

  test('N6b the preview says the rule covers only that account\'s repositories, and who the rest commit as', () => {
    const run = repown(['on', 'octocat', '--dry-run']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, / {2}This makes a new clone of an account's own repositories commit as that account\n {2}from the first commit/);
    assert.match(run.stdout, / {2}Only clones of octocat's repositories change\. Every other repository keeps\n {2}committing as it does today \(your default stays octo-work@example\.invalid\)\./);
    assert.match(run.stdout, / {2}A clone you pin with repown use keeps its own account\./);
    assert.match(run.stdout, / {2}Nothing else in your config is touched\./);
  });

  test('N6c the question names whose repositories change, never "new clones" alone', () => {
    assert.equal(onQuestion(['octocat']), 'Make new clones of octocat\'s repositories commit as octocat?');
    assert.equal(onQuestion(['octocat', 'octo-two']), 'Make new clones of each of these accounts\' repositories commit as that account (octocat, octo-two)?');
  });

  test('N7 a default set for every command: refused, and nothing written', () => {
    box.writeGlobalConfig('');
    const run = repown(['on', 'octocat', '--yes'], FORCED);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /FAIL {2}new-clones octocat: the default address is set for every git command \(-c or GIT_CONFIG_\*\), which outranks any file/);
    assert.equal(globalText(), '');
    assert.equal(existsSync(ruleFile()), false);
  });

  test('N10 the answer is still wrong after writing (a file sets the same address that is forced for every command): what was written is removed', () => {
    const before = globalText();
    const run = repown(['on', 'octocat', '--yes'], FORCED);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /FAIL {2}new-clones octocat: new clones still would not commit as octocat@example\.invalid with the rule in place; what this run wrote has been removed/);
    assert.equal(globalText(), before);
    assert.equal(existsSync(ruleFile()), false);
  });

  test('N8 another rule already answers for https: on still wins, because its rule is read last', () => {
    writeFileSync(join(home, '.gitconfig-personal'), '[user]\n\temail = octo-personal@example.invalid\n');
    box.writeGlobalConfig(DEFAULT_WORK + '[includeIf "hasconfig:remote.*.url:https://github.com/**"]\n\tpath = ~/.gitconfig-personal\n');
    const run = repown(['on', 'octocat', '--yes']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    for (const url of URLS) assert.equal(inClone(url, 'user.email'), 'octocat@example.invalid', url);
  });

  test('N9 a file of that name with other content, or a rule for the URL that includes another file: refused, nothing touched', () => {
    writeFileSync(ruleFile(), '[user]\n\temail = someone@example.invalid\n');
    const before = globalText();
    const taken = repown(['on', 'octocat', '--yes']);
    assert.equal(taken.status, 1);
    assert.match(taken.stderr, /FAIL {2}new-clones octocat: .*\.gitconfig-octocat exists with other content/);
    assert.equal(readFileSync(ruleFile(), 'utf8'), '[user]\n\temail = someone@example.invalid\n');
    assert.equal(globalText(), before);
    execFileSync('node', ['-e', 'require("fs").rmSync(process.argv[1])', ruleFile()]);
    box.writeGlobalConfig(DEFAULT_WORK + '[includeIf "hasconfig:remote.*.url:git@github.com:octocat/**"]\n\tpath = ~/mine.inc\n');
    const ruled = repown(['on', 'octocat', '--yes']);
    assert.equal(ruled.status, 1);
    assert.match(ruled.stderr, /FAIL {2}new-clones octocat: a rule for git@github\.com:octocat already includes ~\/mine\.inc/);
    assert.equal(existsSync(ruleFile()), false);
  });

  test('a rule of repown\'s that is read too early is moved to the end, and said; a failed run leaves it where the user had it', () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    // What `git config --global user.email` leaves when the default lived elsewhere: a later [user] that outranks the rules.
    writeFileSync(process.env['GIT_CONFIG_GLOBAL']!, globalText() + '[user]\n\temail = octo-work@example.invalid\n');
    assert.equal(inClone(URLS[0]!, 'user.email'), 'octo-work@example.invalid');
    const dry = repown(['on', 'octocat', '--dry-run']);
    assert.match(dry.stdout, /move to the end of your global git config \(already there, but read too early to win\):/);
    assert.doesNotMatch(dry.stdout, /create {2}/, 'the file is already repown\'s');
    const run = repown(['on', 'octocat', '--yes']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    for (const url of URLS) assert.equal(inClone(url, 'user.email'), 'octocat@example.invalid', url);
    assert.equal(globalText().match(/includeIf/g)?.length, 3, 'moved, not doubled');
  });

  test('a run that fails takes back only what it added: rules that were there before stay', () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    const before = globalText();
    const run = repown(['on', 'octocat', '--yes'], FORCED);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /new clones still would not commit as octocat@example\.invalid with the rule in place/);
    assert.equal(globalText().match(/includeIf/g)?.length, 3, 'the three rules from the earlier run are still there');
    assert.equal(existsSync(ruleFile()), true, 'so is the file: this run did not create it');
    assert.equal(globalText().replace(/\s+/g, ' '), before.replace(/\s+/g, ' '), 'the same rules, whatever their order');
  });

  test('a hand-written rule with the same path, above the default: moved, never deleted', () => {
    box.writeGlobalConfig('[includeIf "hasconfig:remote.*.url:https://github.com/octocat/**"]\n\tpath = ~/.gitconfig-octocat\n' + DEFAULT_WORK);
    const failed = repown(['on', 'octocat', '--yes'], FORCED);
    assert.equal(failed.status, 1);
    assert.match(globalText(), /hasconfig:remote\.\*\.url:https:\/\/github\.com\/octocat\/\*\*"\]\n\tpath = ~\/\.gitconfig-octocat/, 'the user\'s rule survives a failed run');
    assert.equal(existsSync(ruleFile()), false, 'the file this run created is gone');
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    assert.equal(inClone(URLS[0]!, 'user.email'), 'octocat@example.invalid');
  });

  test('a recorded address git can\'t store is refused before anything is written', () => {
    record({ ...ACCOUNTS, octocat: { name: 'Octo Cat', email: 'octo\u0000cat@example.invalid' } });
    const before = globalText();
    const run = repown(['on', 'octocat', '--yes']);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /FAIL {2}new-clones octocat: its recorded name or address holds a character git can't store/);
    assert.equal(globalText(), before);
    assert.deepEqual(readdirSync(home).filter((name) => name.startsWith('.gitconfig-')), []);
  });

  test('off still undoes it after the account is no longer recorded, or was re-recorded with another address', () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    const before = DEFAULT_WORK;
    record({ 'octo-work': ACCOUNTS['octo-work'] });
    const off = repown(['off', 'octocat', '--yes']);
    assert.equal(off.status, 0, off.stdout + off.stderr);
    assert.equal(globalText(), before);
    assert.equal(existsSync(ruleFile()), false);
    const odd = repown(['off', '../etc', '--yes']);
    assert.equal(odd.status, 1);
    assert.match(odd.stderr, /is not an account name repown could have written a rule for/);
  });

  test('rules kept in a file the global config includes are not repown\'s to remove, and the file they include is kept', () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    const rules = globalText().slice(DEFAULT_WORK.length);
    writeFileSync(join(home, 'extra.inc'), rules);
    box.writeGlobalConfig(DEFAULT_WORK + '[include]\n\tpath = ~/extra.inc\n');
    const off = repown(['off', 'octocat', '--yes']);
    assert.equal(off.status, 0, off.stdout + off.stderr);
    assert.match(off.stdout, /octocat: nothing to remove/);
    assert.ok(off.stdout.includes('(still included by a rule in ' + displayPath(join(home, 'extra.inc')) + ')'), off.stdout);
    assert.equal(readFileSync(join(home, 'extra.inc'), 'utf8'), rules);
    assert.equal(existsSync(ruleFile()), true);
  });

  test('off says git could not be read, never "nothing to remove", when the global config can\'t be parsed', () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    writeFileSync(process.env['GIT_CONFIG_GLOBAL']!, globalText() + '[broken\n');
    const off = repown(['off', 'octocat', '--yes']);
    assert.equal(off.status, 1);
    assert.match(off.stderr, /FAIL {2}new-clones octocat: the global git config could not be read \(/);
    assert.doesNotMatch(off.stdout, /nothing to remove/);
    assert.equal(existsSync(ruleFile()), true);
  });

  test('rules both in the global file and in a file it includes: off removes its own, keeps the file, and claims nothing more', () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    writeFileSync(join(home, 'extra.inc'), globalText().slice(DEFAULT_WORK.length));
    writeFileSync(process.env['GIT_CONFIG_GLOBAL']!, globalText() + '[include]\n\tpath = ~/extra.inc\n');
    const off = repown(['off', 'octocat', '--yes']);
    assert.equal(off.status, 0, off.stdout + off.stderr);
    assert.match(off.stdout, /OK {4}new-clones octocat: removed 3 rules\n/);
    assert.ok(off.stdout.includes('(still included by a rule in ' + displayPath(join(home, 'extra.inc')) + ')'), off.stdout);
    assert.doesNotMatch(off.stdout, /machine default again/);
    assert.equal(existsSync(ruleFile()), true);
    assert.equal(inClone(URLS[0]!, 'user.email'), 'octocat@example.invalid', 'the included rules still apply, which is why the file stays');
  });

  test('the file stays while any rule still includes it, however that rule is written: an absolute path, a gitdir rule, a doubled rule', () => {
    for (const extra of [
      '[includeIf "hasconfig:remote.*.url:https://gitlab.example.invalid/octocat/**"]\n\tpath = ' + ruleFile().replace(/\\/g, '/') + '\n',
      '[includeIf "gitdir:~/octocat-work/"]\n\tpath = ~/.gitconfig-octocat\n',
      '[includeIf "hasconfig:remote.*.url:https://github.com/octocat/**"]\n\tpath = ~/.gitconfig-octocat\n',
    ]) {
      box.writeGlobalConfig(DEFAULT_WORK);
      assert.equal(repown(['on', 'octocat', '--yes']).status, 0, extra);
      writeFileSync(process.env['GIT_CONFIG_GLOBAL']!, globalText() + extra);
      const off = repown(['off', 'octocat', '--yes']);
      assert.equal(off.status, 0, off.stdout + off.stderr);
      assert.match(off.stdout, /kept {4}.*\(still included by a rule in /, extra);
      assert.equal(existsSync(ruleFile()), true, extra);
      execFileSync('node', ['-e', 'require("fs").rmSync(process.argv[1])', ruleFile()]);
    }
  });

  test('a global config git can\'t open is an error for off, never "no rules": nothing is deleted', { skip: process.platform === 'win32' }, () => {
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    chmodSync(process.env['GIT_CONFIG_GLOBAL']!, 0o000);
    try {
      const off = repown(['off', 'octocat', '--yes']);
      assert.equal(off.status, 1, off.stdout + off.stderr);
      assert.match(off.stderr, /FAIL {2}new-clones octocat: .*could not be read/);
      assert.equal(existsSync(ruleFile()), true);
    } finally {
      chmodSync(process.env['GIT_CONFIG_GLOBAL']!, 0o600);
    }
  });

  test('two accounts whose names differ only by case never share a file: each one that is said to be right, is', () => {
    record({ 'octo-work': ACCOUNTS['octo-work'], Octocat: { name: 'Octo Upper', email: 'upper@example.invalid' }, octocat: ACCOUNTS.octocat });
    const run = repown(['on', '--yes']);
    const said = (login: string): boolean => run.stdout.includes('OK    new-clones ' + login + ': new clones now commit as ');
    const expected: Record<string, string> = { Octocat: 'upper@example.invalid', octocat: 'octocat@example.invalid' };
    const done = Object.keys(expected).filter(said);
    assert.ok(done.length >= 1, run.stdout + run.stderr);
    for (const login of done) assert.equal(inClone('https://github.com/' + login + '/x.git', 'user.email'), expected[login], login);
    // A file system that folds case has one file for both names: the second account is refused, never written over the first.
    if (done.length === 1) {
      assert.equal(run.status, 1, run.stdout + run.stderr);
      assert.match(run.stderr, /your git config changed since the preview; nothing was written for it/);
    }
  });

  test('the undo works with the spelling on was given, after the account is re-recorded in another case', () => {
    record({ 'octo-work': ACCOUNTS['octo-work'], Octocat: ACCOUNTS.octocat });
    const on = repown(['on', 'Octocat', '--yes']);
    assert.equal(on.status, 0, on.stdout + on.stderr);
    assert.match(on.stdout, /Undo at any time: {2}repown new-clones off Octocat/);
    record(ACCOUNTS);
    const off = repown(['off', 'Octocat', '--yes']);
    assert.equal(off.status, 0, off.stdout + off.stderr);
    assert.match(off.stdout, /Octocat: removed 3 rules and /);
    assert.doesNotMatch(globalText(), /includeIf/);
  });

  test('the user\'s own https rule that sets only the address is left alone: on adds the other forms and claims no sign-in', () => {
    writeFileSync(join(home, 'mine.inc'), '[user]\n\temail = octocat@example.invalid\n');
    box.writeGlobalConfig(DEFAULT_WORK + '[includeIf "hasconfig:remote.*.url:https://github.com/octocat/**"]\n\tpath = ~/mine.inc\n');
    const run = repown(['on', 'octocat', '--yes']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /OK {4}new-clones octocat: new clones now commit as octocat@example\.invalid\n/);
    assert.match(globalText(), /path = ~\/mine\.inc/, 'the user\'s rule is untouched');
  });

  test('no github.com account recorded: on says none was asked about, never that all are right', () => {
    record({ lab: { name: 'Octo Lab', email: 'lab@example.invalid', host: 'generic' } });
    const run = repown(['on', '--yes']);
    assert.equal(run.status, 0);
    assert.match(run.stdout, /OK {4}new-clones no recorded github\.com account to ask about/);
    assert.doesNotMatch(run.stdout, /already commit as it/);
  });

  test('an account that is not recorded, or not github.com\'s, is refused by name', () => {
    record({ ...ACCOUNTS, lab: { name: 'Octo Lab', email: 'lab@example.invalid', host: 'generic' } });
    const unknown = repown(['on', 'nobody', '--yes']);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /FAIL {2}new-clones "nobody" is not a recorded account: repown accounts list shows them/);
    const other = repown(['on', 'lab', '--yes']);
    assert.equal(other.status, 1);
    assert.match(other.stderr, /FAIL {2}new-clones lab is not a github\.com account/);
    assert.equal(repown(['on', 'OCTOCAT', '--dry-run']).status, 0, 'the account is found whatever its case');
  });

  test('a recorded name with quotes, a tab and a hash is written by git, whole', () => {
    const odd = ' Octo "Cat"\t# one; two\\ ';
    record({ ...ACCOUNTS, octocat: { name: odd, email: 'octocat@example.invalid' } });
    assert.equal(repown(['on', 'octocat', '--yes']).status, 0);
    const read = execFileSync('git', ['-c', 'remote.probe.url=' + URLS[0], 'config', '--get', 'user.name'], { cwd: home, encoding: 'utf8' });
    assert.equal(read, odd + '\n');
    assert.equal(repown(['off', 'octocat', '--yes']).status, 0);
    assert.equal(existsSync(ruleFile()), false);
  });

  test('bare repown new-clones shows the rows and the fix, and changes nothing', () => {
    const before = globalText();
    const run = repown([]);
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(readdirSync(home), [], 'and writes nothing in the home folder');
    assert.equal(run.stdout, [
      '',
      'New clones (before you run repown in them)',
      '  octo-work      commit as octo-work@example.invalid',
      '  octocat        commit as octo-work@example.invalid, not as octocat@example.invalid',
      '                 a commit made there before repown runs won\'t carry octocat\'s address',
      '                 fix: repown new-clones on octocat',
      '', '',
    ].join('\n'));
    assert.equal(globalText(), before);
  });
});
