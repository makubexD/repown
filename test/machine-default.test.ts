// What a clone repown hasn't pinned commits as, read from global and system config (ADR-033).

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox, type Sandbox } from './helpers.ts';
import { Git } from '../src/core/git.ts';
import { ownerOfEmail, readMachineDefault } from '../src/core/machine-default.ts';

describe('readMachineDefault', () => {
  let box: Sandbox;
  beforeEach(() => { box = sandbox(); });
  afterEach(() => box.dispose());

  const read = (env: NodeJS.ProcessEnv = {}) => readMachineDefault(new Git(box.dir), env);

  test('the global name and email, the file the email is in, and nothing else set', async () => {
    box.writeGlobalConfig('[user]\n\tname = Octo Cat\n\temail = octocat@example.invalid\n');
    const found = await read();
    assert.equal(found.name, 'Octo Cat');
    assert.equal(found.email, 'octocat@example.invalid');
    assert.match(found.emailFile ?? '', /\.gitconfig|global/);
    assert.equal(found.useConfigOnly, false);
    assert.deepEqual(found.includeIfs, []);
    assert.deepEqual(found.env, []);
  });

  test('an email kept in an included file names that file (ADR-030)', async () => {
    const extra = join(box.dir, '..', 'extra.gitconfig');
    writeFileSync(extra, '[user]\n\temail = octo-work@example.invalid\n');
    box.writeGlobalConfig('[include]\n\tpath = ' + extra.replace(/\\/g, '/') + '\n');
    const found = await read();
    assert.equal(found.email, 'octo-work@example.invalid');
    assert.match(found.emailFile ?? '', /extra\.gitconfig$/);
  });

  test('the system email when global sets none', async () => {
    writeFileSync(process.env['GIT_CONFIG_SYSTEM']!, '[user]\n\temail = octo-org@example.invalid\n');
    assert.equal((await read()).email, 'octo-org@example.invalid');
  });

  test('no email at all is null, never a guess', async () => {
    box.writeGlobalConfig('');
    const found = await read();
    assert.equal(found.email, null);
    assert.equal(found.emailFile, null);
  });

  test('useConfigOnly as git reads a boolean', async () => {
    box.writeGlobalConfig('[user]\n\tuseConfigOnly = yes\n');
    assert.equal((await read()).useConfigOnly, true);
  });

  test('includeIf rules: each condition and the file it includes', async () => {
    box.writeGlobalConfig('[includeIf "gitdir:~/work/"]\n\tpath = ~/.gitconfig-work\n[includeIf "hasconfig:remote.*.url:https://github.com/octo-org/**"]\n\tpath = org.gitconfig\n');
    const found = await read();
    assert.deepEqual(found.includeIfs.map(({ condition, path }) => ({ condition, path })), [
      { condition: 'gitdir:~/work/', path: '~/.gitconfig-work' },
      { condition: 'hasconfig:remote.*.url:https://github.com/octo-org/**', path: 'org.gitconfig' },
    ]);
  });

  test('names of the variables the guard refuses, set in this shell; never their values', async () => {
    const found = await read({ GH_TOKEN: 'ghp_SECRET', GIT_AUTHOR_EMAIL: 'x@example.invalid', GITHUB_TOKEN: '' });
    assert.deepEqual(found.env, ['GIT_AUTHOR_EMAIL', 'GH_TOKEN']);
    assert.ok(!JSON.stringify(found).includes('ghp_SECRET'));
  });
});

describe('ownerOfEmail', () => {
  const registry = { accounts: { octocat: { name: 'Octo Cat', email: 'OctoCat@example.invalid' } }, unreadable: [] };

  test('the recorded account whose email it is, ignoring case', () => {
    assert.equal(ownerOfEmail('octocat@example.invalid', registry), 'octocat');
  });

  test('null for an address no account records, or no address', () => {
    assert.equal(ownerOfEmail('octo-work@example.invalid', registry), null);
    assert.equal(ownerOfEmail(null, registry), null);
  });
});
