// Who a new clone of a recorded account's repository commits as, asked of git itself, and the
// includeIf rule doctor prints when that is someone else (ADR-036). D30-D33, M1, M2.

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { err, ok } from '../src/core/result.ts';
import type { Registry } from '../src/core/registry.ts';
import { newClonesLine, readNewClones, ruleAdvice, ruleFile, ruleFileLines, ruleSections, wrongForms, type NewClones } from '../src/core/new-clones.ts';
import { sandbox, type Sandbox } from './helpers.ts';

const WORK = { name: 'Octo Work', email: 'octo-work@example.invalid' };
const CAT = { name: 'Octo Cat', email: 'octocat@example.invalid' };
const BOTH: Registry = { accounts: { 'octo-work': WORK, octocat: CAT }, unreadable: [] };
const DEFAULT_WORK = '[user]\n\tname = Octo Work\n\temail = octo-work@example.invalid\n';

describe('who a new clone commits as', () => {
  let box: Sandbox;
  let home: string;
  let saved: Record<string, string | undefined>;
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

  /** Does what the advice says: creates the file, and adds the sections at the end of the global config. */
  function follow(entry: NewClones): void {
    writeFileSync(join(home, ruleFile(entry.login).replace('~/', '')), ruleFileLines(entry).join('\n') + '\n');
    appendFileSync(globalFile(), ruleSections(entry.login, wrongForms(entry)).join('\n') + '\n');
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
    assert.equal(newClonesLine(entry), "of octocat's repositories commit as octo-work@example.invalid, not octocat@example.invalid");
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

  test('M1 M2 D31 following the advice: a fresh clone commits as the account, a pin still wins, and no advice is left', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    follow(await cat());
    let fresh = '';
    for (const [index, url] of ['https://github.com/octocat/repo.git', 'git@github.com:octocat/repo.git', 'ssh://git@github.com/octocat/repo.git'].entries()) {
      fresh = join(box.dir, '..', 'fresh' + index);
      execFileSync('git', ['init', '-q', '-b', 'main', fresh]);
      gitIn(fresh, 'remote', 'add', 'origin', url);
      gitIn(fresh, 'commit', '-q', '--allow-empty', '-m', 'one');
      assert.equal(gitIn(fresh, 'log', '--no-show-signature', '-1', '--format=%an <%ae> %cn <%ce>'), 'Octo Cat <octocat@example.invalid> Octo Cat <octocat@example.invalid>', url);
    }
    gitIn(fresh, 'config', '--local', 'user.email', 'octo-pin@example.invalid');
    assert.equal(gitIn(fresh, 'config', 'user.email'), 'octo-pin@example.invalid', 'the clone\'s own address is read last');
    const after = await cat();
    assert.deepEqual(wrongForms(after), []);
    assert.equal(newClonesLine(after), "of octocat's repositories commit as octocat@example.invalid");
    assert.equal(ruleAdvice(after, { email: WORK.email, emailFile: globalFile() }), null);
    const work = (await readNewClones(BOTH)).find((entry) => entry.login === 'octo-work')!;
    assert.deepEqual(wrongForms(work), [], 'the default\'s own account is untouched by the other\'s rules');
  });

  test('a rule for one form only: the row names the forms still wrong, and the advice is only their rules', async () => {
    box.writeGlobalConfig(DEFAULT_WORK + '[includeIf "hasconfig:remote.*.url:https://github.com/octocat/**"]\n\tpath = ~/.gitconfig-octocat\n');
    writeFileSync(join(home, '.gitconfig-octocat'), '[user]\n\temail = octocat@example.invalid\n');
    const entry = await cat();
    assert.deepEqual(wrongForms(entry).map((answer) => answer.form), ['scp', 'ssh']);
    assert.equal(newClonesLine(entry), "of octocat's repositories commit as octo-work@example.invalid, not octocat@example.invalid, when cloned over ssh");
    const advice = ruleAdvice(entry, { email: WORK.email, emailFile: 'global.gitconfig' }) ?? [];
    assert.equal(advice.some((line) => line.includes('https://github.com/octocat/**')), false);
    assert.equal(advice.filter((line) => line.includes('[includeIf ')).length, 2);
  });

  test('no default address: the row says so, and the rule goes anywhere in the global config', async () => {
    box.writeGlobalConfig('');
    const entry = await cat({ accounts: { octocat: CAT }, unreadable: [] });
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
    assert.deepEqual(wrongForms(await cat({ accounts: { octocat: CAT }, unreadable: [] })), []);
  });
});

function gitIn(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

describe('which accounts are asked about, and what is never claimed', () => {
  const never = async (): Promise<never> => { throw new Error('git was asked'); };

  test('an account recorded for another host, or with a login a pattern can\'t hold, is not asked about', async () => {
    const registry: Registry = { accounts: { lab: { ...CAT, host: 'generic' }, 'octo*cat': CAT, 'octo cat': CAT }, unreadable: [] };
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

  test('D33 git could not be asked: the row says so, nothing reads as covered, and no rule is printed', async () => {
    const [entry] = await readNewClones({ accounts: { octocat: CAT }, unreadable: [] }, async () => err('git exited 129'));
    assert.equal(entry!.answers.ok, false);
    assert.equal(newClonesLine(entry!), "of octocat's repositories: git could not be asked (git exited 129)");
    assert.equal(ruleAdvice(entry!, { email: WORK.email, emailFile: 'global.gitconfig' }), null);
    assert.deepEqual(wrongForms(entry!), []);
  });

  test('a name git\'s config syntax would cut is written quoted', () => {
    const entry: NewClones = { login: 'octocat', name: 'Octo "Cat" # one', email: CAT.email, answers: ok([{ form: 'https', email: null }]) };
    assert.ok(ruleFileLines(entry).includes('  name = "Octo \\"Cat\\" # one"'), ruleFileLines(entry).join('\n'));
  });
});
