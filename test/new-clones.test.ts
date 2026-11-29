// Who a new clone of a recorded account's repository commits as, asked of git itself
// (ADR-036). The rule that changes the answer is in test/new-clones-rule.test.ts (ADR-037).

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { err, ok, type Result } from '../src/core/result.ts';
import type { Registry } from '../src/core/registry.ts';
import { newClonesSaid, readNewClones, wrongForms, type NewClones } from '../src/core/new-clones.ts';
import { sandbox, type Sandbox } from './helpers.ts';
import { ownHome } from './new-clones-helpers.ts';

const WORK = { name: 'Octo Work', email: 'octo-work@example.invalid' };
const CAT = { name: 'Octo Cat', email: 'octocat@example.invalid' };
const BOTH: Registry = { accounts: { 'octo-work': WORK, octocat: CAT }, unreadable: [] };
const ONLY_CAT: Registry = { accounts: { octocat: CAT }, unreadable: [] };
const DEFAULT_WORK = '[user]\n\tname = Octo Work\n\temail = octo-work@example.invalid\n';

describe('who a new clone commits as', () => {
  let box: Sandbox;
  let home: string;
  let restore: () => void;
  beforeEach(() => {
    box = sandbox();
    home = join(box.dir, '..', 'home');
    mkdirSync(home);
    restore = ownHome(home);
  });
  afterEach(() => { restore(); box.dispose(); });

  const cat = async (registry: Registry = BOTH): Promise<NewClones> => {
    const found = (await readNewClones(registry)).find((entry) => entry.login === 'octocat');
    assert.ok(found, 'octocat was asked about');
    return found;
  };

  test('an account whose address is the default: every form already commits as it', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    const [only] = await readNewClones({ accounts: { 'octo-work': WORK }, unreadable: [] });
    assert.deepEqual(wrongForms(only!), []);
    assert.equal(newClonesSaid(only!), 'commit as octo-work@example.invalid');
  });

  test('the other account: its new clones commit as the default, in every form', async () => {
    box.writeGlobalConfig(DEFAULT_WORK);
    const entry = await cat();
    assert.deepEqual(wrongForms(entry).map((answer) => answer.form), ['https', 'scp', 'ssh']);
    assert.equal(newClonesSaid(entry), 'commit as octo-work@example.invalid, not as octocat@example.invalid');
  });

  test('a rule for one form only: the row names the forms still wrong', async () => {
    box.writeGlobalConfig(DEFAULT_WORK + '[includeIf "hasconfig:remote.*.url:https://github.com/octocat/**"]\n\tpath = ~/.gitconfig-octocat\n');
    writeFileSync(join(home, '.gitconfig-octocat'), '[user]\n\temail = octocat@example.invalid\n');
    const entry = await cat();
    assert.deepEqual(wrongForms(entry).map((answer) => answer.form), ['scp', 'ssh']);
    assert.equal(newClonesSaid(entry), 'commit as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid');
  });

  test('the default in an included file and a broad rule after it: each form is said with its own address', async () => {
    writeFileSync(join(home, 'identity.inc'), DEFAULT_WORK);
    writeFileSync(join(home, '.gitconfig-personal'), '[user]\n\temail = octo-personal@example.invalid\n');
    box.writeGlobalConfig('[include]\n\tpath = ~/identity.inc\n[includeIf "hasconfig:remote.*.url:https://github.com/**"]\n\tpath = ~/.gitconfig-personal\n');
    assert.equal(newClonesSaid(await cat()),
      'commit as octo-personal@example.invalid when cloned over https, as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid');
  });

  test('no default address: the row says so', async () => {
    box.writeGlobalConfig('');
    assert.equal(newClonesSaid(await cat(ONLY_CAT)), 'commit with no address set, not as octocat@example.invalid');
  });

  test('addresses compare without case', async () => {
    box.writeGlobalConfig('[user]\n\temail = OctoCat@Example.invalid\n');
    assert.deepEqual(wrongForms(await cat(ONLY_CAT)), []);
  });

  test('a config file git can\'t parse: git could not be asked, with git\'s own reason, and nothing reads as right', async () => {
    box.writeGlobalConfig('[user\n');
    const entry = await cat(ONLY_CAT);
    assert.equal(entry.answers.ok, false);
    assert.match(newClonesSaid(entry), /^git could not be asked \(.*bad config line 1 in file /);
    assert.deepEqual(wrongForms(entry), []);
  });
});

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
    assert.equal(newClonesSaid(mixed!),
      'commit as octo-personal@example.invalid when cloned over https, as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid');
    const [none] = await readNewClones(ONLY_CAT, answering({ https: null, ssh: WORK.email }));
    assert.equal(newClonesSaid(none!),
      'commit with no address set when cloned over https, as octo-work@example.invalid when cloned over ssh, not as octocat@example.invalid');
    const [half] = await readNewClones(ONLY_CAT, answering({ https: CAT.email, ssh: null }));
    assert.equal(newClonesSaid(half!), 'commit with no address set when cloned over ssh, not as octocat@example.invalid');
  });

  test('git could not be asked: the row says so, and nothing reads as right', async () => {
    const [entry] = await readNewClones(ONLY_CAT, async () => err('git exited 129'));
    assert.equal(entry!.answers.ok, false);
    assert.equal(newClonesSaid(entry!), 'git could not be asked (git exited 129)');
    assert.deepEqual(wrongForms(entry!), []);
  });
});
