// Who a new clone of a recorded account's repository commits as, asked of git itself, and the
// includeIf rule doctor prints when that is someone else (ADR-036). D30-D33, M1, M2.

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { err, ok, type Result } from '../src/core/result.ts';
import type { Registry } from '../src/core/registry.ts';
import { newClonesLine, readNewClones, ruleAdvice, wrongForms, type NewClones } from '../src/core/new-clones.ts';
import { printable } from '../src/ui/format.ts';
import { sandbox, type Sandbox } from './helpers.ts';

const WORK = { name: 'Octo Work', email: 'octo-work@example.invalid' };
const CAT = { name: 'Octo Cat', email: 'octocat@example.invalid' };
const BOTH: Registry = { accounts: { 'octo-work': WORK, octocat: CAT }, unreadable: [] };
const ONLY_CAT: Registry = { accounts: { octocat: CAT }, unreadable: [] };
const DEFAULT_WORK = '[user]\n\tname = Octo Work\n\temail = octo-work@example.invalid\n';
const URLS = ['https://github.com/octocat/repo.git', 'git@github.com:octocat/repo.git', 'ssh://git@github.com/octocat/repo.git'];

describe('who a new clone commits as', () => {
  let box: Sandbox;
  let home: string;
  let saved: Record<string, string | undefined>;
  let fresh = 0;
  beforeEach(() => {
    box = sandbox();
    home = join(box.dir, '..', 'home');
    mkdirSync(home);
    saved = { HOME: process.env['HOME'], USERPROFILE: process.env['USERPROFILE'] };
    process.env['HOME'] = home;
    process.env['USERPROFILE'] = home;
  });
  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    box.dispose();
  });

  const cat = async (registry: Registry = BOTH): Promise<NewClones> => {
    const found = (await readNewClones(registry)).find((entry) => entry.login === 'octocat');
    assert.ok(found, 'octocat was asked about');
    return found;
  };

  const globalFile = (): string => process.env['GIT_CONFIG_GLOBAL']!;

  /**
   * Does what the advice says, from the lines as doctor prints them (escaped, then indented):
   * creates the file step 1 names with the lines under it, and adds the lines under step 2 at
   * the end of the file it names, or of the global config when it names none.
   */
  function follow(advice: readonly string[]): void {
    const lines = advice.map((line) => '       ' + printable(line));
    const one = lines.findIndex((line) => /^ +1\. create /.test(line));
    const two = lines.findIndex((line) => /^ +2\. add /.test(line));
    assert.ok(one >= 0 && two > one, lines.join('\n'));
    const created = /create ~\/(\S+) with:$/.exec(lines[one]!)![1]!;
    writeFileSync(join(home, created), lines.slice(one + 1, two).join('\n') + '\n');
    const named = /add at the end of (.+):$/.exec(lines[two]!)?.[1];
    appendFileSync(named ?? globalFile(), '\n' + lines.slice(two + 1).join('\n') + '\n');
  }

  /** A fresh clone with that remote, and one commit: its author and committer. */
  function firstCommit(url: string): string {
    const dir = join(box.dir, '..', 'fresh' + fresh++);
    execFileSync('git', ['init', '-q', '-b', 'main', dir]);
    gitIn(dir, 'remote', 'add', 'origin', url);
    gitIn(dir, 'commit', '-q', '--allow-empty', '-m', 'one');
    return gitIn(dir, 'log', '--no-show-signature', '-1', '--format=%an <%ae> %cn <%ce>');
  }

  test('D32 an account whose address is the default: every form already commits as it, and no advice', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    const [only] = await readNewClones({ accounts: { 'octo-work': WORK }, unreadable: [] });
    assert.deepEqual(wrongForms(only!), []);
    assert.equal(newClonesLine(only!), "of octo-work's repositories commit as octo-work@example.invalid");
    assert.equal(ruleAdvice(only!, { email: WORK.email, emailFile: globalFile() }), null);
  });

  test('D30 the other account: its new clones commit as the default, and the advice is the file and a rule per form', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    const entry = await cat();
    assert.deepEqual(wrongForms(entry).map((answer) => answer.form), ['https', 'scp', 'ssh']);
    assert.equal(newClonesLine(entry), "of octocat's repositories commit as octo-work@example.invalid, not as octocat@example.invalid");
    assert.deepEqual(ruleAdvice(entry, { email: WORK.email, emailFile: 'global.gitconfig' }), [
      'optional: to make them commit as octocat from the first commit (git 2.36 or later):',
      '  1. create ~/.gitconfig-octocat with:',
      '       [user]',
      '         name = Octo Cat',
      '         email = octocat@example.invalid',
      '  2. add at the end of global.gitconfig:',
      '       [includeIf "hasconfig:remote.*.url:https://github.com/octocat/**"]',
      '         path = ~/.gitconfig-octocat',
      '       [includeIf "hasconfig:remote.*.url:git@github.com:octocat/**"]',
      '         path = ~/.gitconfig-octocat',
      '       [includeIf "hasconfig:remote.*.url:ssh://git@github.com/octocat/**"]',
      '         path = ~/.gitconfig-octocat',
    ]);
  });

  test('M1 M2 D31 following the advice as printed: a fresh clone commits as the account, a pin still wins, and no advice is left', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    follow(ruleAdvice(await cat(), { email: WORK.email, emailFile: globalFile() })!);
    for (const url of URLS) assert.equal(firstCommit(url), 'Octo Cat <octocat@example.invalid> Octo Cat <octocat@example.invalid>', url);
    const pinned = join(box.dir, '..', 'fresh0');
    gitIn(pinned, 'config', '--local', 'user.email', 'octo-pin@example.invalid');
    assert.equal(gitIn(pinned, 'config', 'user.email'), 'octo-pin@example.invalid', 'the clone\'s own address is read last');
    const after = await cat();
    assert.deepEqual(wrongForms(after), []);
    assert.equal(newClonesLine(after), "of octocat's repositories commit as octocat@example.invalid");
    assert.equal(ruleAdvice(after, { email: WORK.email, emailFile: globalFile() }), null);
    const work = (await readNewClones(BOTH)).find((entry) => entry.login === 'octo-work')!;
    assert.deepEqual(wrongForms(work), [], 'the default\'s own account is untouched by the other\'s rules');
  });

  test('the default kept in an included file, and another rule already answering for https: no file is named, and following it works', async () => {
    writeFileSync(join(home, 'identity.inc'), DEFAULT_WORK);
    writeFileSync(join(home, '.gitconfig-personal'), '[user]\n\temail = octo-personal@example.invalid\n');
    box.writeGlobalConfig('[include]\n\tpath = ~/identity.inc\n[includeIf "hasconfig:remote.*.url:https://github.com/**"]\n\tpath = ~/.gitconfig-personal\n');
    const entry = await cat();
    assert.equal(newClonesLine(entry),
      "of octocat's repositories commit as octo-personal@example.invalid when cloned over https, as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid");
    const advice = ruleAdvice(entry, { email: WORK.email, emailFile: join(home, 'identity.inc') })!;
    assert.ok(advice.includes('  2. add to your global git config, after the rule that now sets octo-personal@example.invalid (the last value git reads wins):'), advice.join('\n'));
    follow(advice);
    for (const url of URLS) assert.equal(firstCommit(url), 'Octo Cat <octocat@example.invalid> Octo Cat <octocat@example.invalid>', url);
    assert.deepEqual(wrongForms(await cat()), []);
  });

  test('a recorded name with quotes, a hash and edge spaces is pasted whole', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    const odd = ' Octo "Cat" # one; two\\ ';
    const registry: Registry = { accounts: { octocat: { name: odd, email: CAT.email } }, unreadable: [] };
    follow(ruleAdvice(await cat(registry), { email: WORK.email, emailFile: globalFile() })!);
    // Read as config, not from a commit: git cleans a name's edges when it writes an identity.
    const read = execFileSync('git', ['-c', 'remote.probe.url=' + URLS[0], 'config', '--get', 'user.name'], { cwd: home, encoding: 'utf8' });
    assert.equal(read, odd + '\n');
  });

  test('a recorded name that can\'t be pasted (a tab, a newline, a zero-width mark) prints no file content', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    for (const name of ['tab\there', 'line\nbreak', 'zero​width']) {
      const registry: Registry = { accounts: { octocat: { name, email: CAT.email } }, unreadable: [] };
      assert.deepEqual(ruleAdvice(await cat(registry), { email: WORK.email, emailFile: globalFile() }),
        ["no rule is printed: the recorded name or address holds a character that can't be pasted as text"], JSON.stringify(name));
    }
  });

  test('a rule for one form only: the row names the forms still wrong, and the advice is only their rules', async () => {
    box.writeGlobalConfig(DEFAULT_WORK + '[includeIf "hasconfig:remote.*.url:https://github.com/octocat/**"]\n\tpath = ~/.gitconfig-octocat\n');
    writeFileSync(join(home, '.gitconfig-octocat'), '[user]\n\temail = octocat@example.invalid\n');
    const entry = await cat();
    assert.deepEqual(wrongForms(entry).map((answer) => answer.form), ['scp', 'ssh']);
    assert.equal(newClonesLine(entry), "of octocat's repositories commit as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid");
    const advice = ruleAdvice(entry, { email: WORK.email, emailFile: 'global.gitconfig' }) ?? [];
    assert.equal(advice.some((line) => line.includes('https://github.com/octocat/**')), false);
    assert.equal(advice.filter((line) => line.includes('[includeIf ')).length, 2);
  });

  test('no default address: the row says so, and the rule goes anywhere in the global config', async () => {
    box.writeGlobalConfig('');
    const entry = await cat(ONLY_CAT);
    assert.equal(newClonesLine(entry), "of octocat's repositories commit with no address set, not as octocat@example.invalid");
    const advice = ruleAdvice(entry, { email: null, emailFile: null }) ?? [];
    assert.ok(advice.includes('  2. add to your global git config (git config --global --edit opens it):'), advice.join('\n'));
  });

  test('a default set for every command outranks any file: the row says who, and no rule is printed', async () => {
    box.writeGlobalConfig('');
    Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.email', GIT_CONFIG_VALUE_0: 'octo-work@example.invalid' });
    try {
      const entry = await cat();
      assert.equal(wrongForms(entry).length, 3);
      assert.equal(ruleAdvice(entry, { email: WORK.email, emailFile: null }), null);
    } finally {
      for (const name of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']) delete process.env[name];
    }
  });

  test('addresses compare without case', async () => {
    box.writeGlobalConfig('[user]\n\temail = OctoCat@Example.invalid\n');
    assert.deepEqual(wrongForms(await cat(ONLY_CAT)), []);
  });

  test('a config file git can\'t parse: git could not be asked, with git\'s own reason, and nothing reads as covered', async () => {
    box.writeGlobalConfig('[user\n');
    const entry = await cat(ONLY_CAT);
    assert.equal(entry.answers.ok, false);
    assert.match(newClonesLine(entry), /^of octocat's repositories: git could not be asked \(.*bad config line 1 in file /);
    assert.equal(ruleAdvice(entry, { email: null, emailFile: null }), null);
  });
});

function gitIn(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

describe('which accounts are asked about, and what is never claimed', () => {
  const never = async (): Promise<never> => { throw new Error('git was asked'); };
  const answering = (byForm: Record<string, string | null>) => async (url: string): Promise<Result<string | null>> =>
    ok(byForm[url.startsWith('https') ? 'https' : 'ssh'] ?? null);

  test('an account recorded for another host, or with a login a pattern can\'t hold, is not asked about', async () => {
    const registry: Registry = { accounts: { lab: { ...CAT, host: 'generic' }, 'octo*cat': CAT, 'octo cat': CAT, 'octo.cat': CAT }, unreadable: [] };
    assert.deepEqual(await readNewClones(registry, never), []);
  });

  test('github is asked about, with or without the host recorded, one URL per form', async () => {
    const asked: string[] = [];
    const registry: Registry = { accounts: { octocat: { ...CAT, host: 'github' }, octo_emu: WORK }, unreadable: [] };
    const found = await readNewClones(registry, async (url) => { asked.push(url); return ok(null); });
    assert.deepEqual(found.map((entry) => entry.login), ['octo_emu', 'octocat']);
    assert.deepEqual(asked.filter((url) => url.includes('octocat')).sort(), [
      'git@github.com:octocat/repository.git', 'https://github.com/octocat/repository.git', 'ssh://git@github.com/octocat/repository.git',
    ]);
  });

  test('forms that answer differently are each said with their own address, never one for all', async () => {
    const [mixed] = await readNewClones(ONLY_CAT, answering({ https: 'octo-personal@example.invalid', ssh: WORK.email }));
    assert.equal(newClonesLine(mixed!),
      "of octocat's repositories commit as octo-personal@example.invalid when cloned over https, as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid");
    const [none] = await readNewClones(ONLY_CAT, answering({ https: null, ssh: WORK.email }));
    assert.equal(newClonesLine(none!),
      "of octocat's repositories commit with no address set when cloned over https, as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid");
    const [half] = await readNewClones(ONLY_CAT, answering({ https: CAT.email, ssh: null }));
    assert.equal(newClonesLine(half!), "of octocat's repositories commit with no address set when cloned over ssh, not as octocat@example.invalid");
  });

  test('D33 git could not be asked: the row says so, nothing reads as covered, and no rule is printed', async () => {
    const [entry] = await readNewClones(ONLY_CAT, async () => err('git exited 129'));
    assert.equal(entry!.answers.ok, false);
    assert.equal(newClonesLine(entry!), "of octocat's repositories: git could not be asked (git exited 129)");
    assert.equal(ruleAdvice(entry!, { email: WORK.email, emailFile: 'global.gitconfig' }), null);
    assert.deepEqual(wrongForms(entry!), []);
  });
});
