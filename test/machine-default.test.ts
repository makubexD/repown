// What a clone repown hasn't pinned commits as (ADR-033): git's effective config, read from a
// fresh folder outside any repository, so no clone's config or folder rule takes part.

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox, type Sandbox } from './helpers.ts';
import { ownerOfEmail, readMachineDefault } from '../src/core/machine-default.ts';

describe('readMachineDefault', () => {
  let box: Sandbox;
  beforeEach(() => { box = sandbox(); });
  afterEach(() => box.dispose());

  const read = (env: NodeJS.ProcessEnv = {}) => readMachineDefault(env);

  test('the global name and email, the file the email is in, and nothing else set', async () => {
    box.writeGlobalConfig('[user]\n\tname = Octo Cat\n\temail = octocat@example.invalid\n');
    const found = await read();
    assert.equal(found.name, 'Octo Cat');
    assert.equal(found.email, 'octocat@example.invalid');
    assert.equal(found.emailFile, process.env['GIT_CONFIG_GLOBAL']);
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

  test('the system email when global sets none; global wins when both do', async () => {
    writeFileSync(process.env['GIT_CONFIG_SYSTEM']!, '[user]\n\temail = octo-org@example.invalid\n');
    assert.equal((await read()).email, 'octo-org@example.invalid');
    box.writeGlobalConfig('[user]\n\temail = octocat@example.invalid\n');
    assert.equal((await read()).email, 'octocat@example.invalid');
  });

  test('the XDG file counts, as git counts it, when ~/.gitconfig sets no email', async () => {
    const home = join(box.dir, '..', 'home');
    mkdirSync(join(home, '.config', 'git'), { recursive: true });
    writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = Octo Cat\n');
    writeFileSync(join(home, '.config', 'git', 'config'), '[user]\n\temail = octo-xdg@example.invalid\n');
    const saved = { global: process.env['GIT_CONFIG_GLOBAL'], home: process.env['HOME'], profile: process.env['USERPROFILE'], xdg: process.env['XDG_CONFIG_HOME'] };
    delete process.env['GIT_CONFIG_GLOBAL'];
    delete process.env['XDG_CONFIG_HOME'];
    process.env['HOME'] = home;
    process.env['USERPROFILE'] = home;
    try {
      const found = await read();
      assert.equal(found.email, 'octo-xdg@example.invalid');
      assert.match(found.emailFile ?? '', /\.config\/git\/config$/);
    } finally {
      for (const [key, value] of [['GIT_CONFIG_GLOBAL', saved.global], ['HOME', saved.home], ['USERPROFILE', saved.profile], ['XDG_CONFIG_HOME', saved.xdg]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  test('an email set for every git command (GIT_CONFIG_*) is the one shown, with no file', async () => {
    box.writeGlobalConfig('[user]\n\temail = octocat@example.invalid\n');
    process.env['GIT_CONFIG_COUNT'] = '1';
    process.env['GIT_CONFIG_KEY_0'] = 'user.email';
    process.env['GIT_CONFIG_VALUE_0'] = 'octo-env@example.invalid';
    try {
      const found = await read();
      assert.equal(found.email, 'octo-env@example.invalid');
      assert.equal(found.emailFile, null);
    } finally {
      for (const key of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']) delete process.env[key];
    }
  });

  test('a folder rule is listed, never applied: the read is the same from any folder', async () => {
    const work = join(box.dir, '..', 'work.gitconfig');
    writeFileSync(work, '[user]\n\temail = octo-work@example.invalid\n');
    const dir = box.dir.replace(/\\/g, '/');
    box.writeGlobalConfig('[user]\n\temail = octocat@example.invalid\n[includeIf "gitdir/i:' + dir + '/"]\n\tpath = ' + work.replace(/\\/g, '/') + '\n');
    const saved = process.cwd();
    process.chdir(box.dir);
    try {
      const found = await read();
      assert.equal(found.email, 'octocat@example.invalid');
      assert.deepEqual(found.includeIfs.map(({ condition }) => condition), ['gitdir/i:' + dir + '/']);
    } finally {
      process.chdir(saved);
    }
  });

  test('who an unpinned clone pushes to github.com as: the last matching entry git reads, and its file', async () => {
    box.writeGlobalConfig('[credential]\n\tusername = octo-work\n');
    const found = await read();
    assert.equal(found.pushUser, 'octo-work');
    assert.equal(found.pushFile, process.env['GIT_CONFIG_GLOBAL']);
    box.writeGlobalConfig('[credential]\n\tusername = octo-work\n[credential "https://github.com"]\n\tusername = octocat\n');
    assert.equal((await read()).pushUser, 'octocat', 'read last');
    box.writeGlobalConfig('[credential "https://GitHub.com/"]\n\tusername = octocat\n[credential]\n\tusername = octo-work\n');
    assert.equal((await read()).pushUser, 'octo-work', 'the bare key read last wins: not the most specific (measured)');
  });

  test('another host, another scheme or a user part never counts, nor names the file', async () => {
    const other = join(box.dir, '..', 'other.gitconfig');
    writeFileSync(other, '[credential "https://gitlab.example.invalid"]\n\tusername = octocat\n[credential "http://github.com"]\n\tusername = octocat\n[credential "https://octo-work@github.com"]\n\tusername = octocat\n');
    box.writeGlobalConfig('[credential]\n\tusername = octocat\n[include]\n\tpath = ' + other.replace(/\\/g, '/') + '\n');
    const found = await read();
    assert.equal(found.pushUser, 'octocat');
    assert.equal(found.pushFile, process.env['GIT_CONFIG_GLOBAL']);
    assert.deepEqual(found.scopedUsernames, []);
  });

  test('no username set: the helper picks', async () => {
    box.writeGlobalConfig('');
    const found = await read();
    assert.equal(found.pushUser, null);
    assert.deepEqual(found.scopedUsernames, []);
  });

  test('an organisation\'s path: used for clones under it, unless a path-free entry is read after it (measured)', async () => {
    box.writeGlobalConfig('[credential]\n\tusername = octo-work\n[credential "https://github.com/octo-org"]\n\tusername = octo-org-user\n');
    const found = await read();
    assert.equal(found.pushUser, 'octo-work');
    assert.deepEqual(found.scopedUsernames.map(({ url, user, overridden }) => ({ url, user, overridden })), [{ url: 'https://github.com/octo-org', user: 'octo-org-user', overridden: false }]);
    box.writeGlobalConfig('[credential "https://github.com/octo-org"]\n\tusername = octo-org-user\n[credential]\n\tusername = octo-work\n');
    assert.equal((await read()).scopedUsernames[0]!.overridden, true);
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

  test('includeIf rules: each condition and the file it includes, as written', async () => {
    box.writeGlobalConfig('[includeIf "gitdir:~/work/"]\n\tpath = ~/.gitconfig-work\n[includeIf "hasconfig:remote.*.url:https://github.com/octo-org/**"]\n\tpath = org.gitconfig\n');
    const found = await read();
    assert.deepEqual(found.includeIfs.map(({ condition, path }) => ({ condition, path })), [
      { condition: 'gitdir:~/work/', path: '~/.gitconfig-work' },
      { condition: 'hasconfig:remote.*.url:https://github.com/octo-org/**', path: 'org.gitconfig' },
    ]);
  });

  test('names of the variables the guard refuses, and whether EMAIL is set; never their values', async () => {
    const found = await read({ GH_TOKEN: 'ghp_SECRET', GIT_AUTHOR_EMAIL: 'x@example.invalid', GITHUB_TOKEN: '', EMAIL: 'y@example.invalid' });
    assert.deepEqual(found.env, ['GIT_AUTHOR_EMAIL', 'GH_TOKEN']);
    assert.equal(found.emailVariable, true);
    assert.ok(!JSON.stringify(found).includes('ghp_SECRET'));
    assert.ok(!JSON.stringify(found).includes('y@example.invalid'));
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
