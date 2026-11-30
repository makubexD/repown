// The start screen's batch setup, pure parts (ADR-034): which clones, the review, each
// clone's command, the summary. The run itself is played in wizard-screens.test.ts.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ok, err } from '../src/core/result.ts';
import type { HomeClone, HomeState } from '../src/wizard/home-context.ts';
import { MENU, commandFor, batchArgv, batchReview, batchSummary, listedClones, menuItems, ownedPending, pendingSplit, summaryLines } from '../src/wizard/home-flow.ts';
import { parseArgs } from '../src/ui/args.ts';
import { specFor } from '../src/ui/command.ts';
import setupCommand from '../src/commands/setup.ts';

const NO_DEFAULT = { name: null, email: null, emailFile: null, useConfigOnly: false, emailVariable: false, includeIfs: [], env: [], pushUser: null, pushFile: null, scopedUsernames: [] };
const CWD = join('work', 'code');
const ACCOUNTS = { OctoCat: { name: 'Octo Cat', email: 'octocat@example.invalid' }, 'octo-work': { name: 'Octo Work', email: 'octo-work@example.invalid', host: 'github' } };

function clone(name: string, setUp: boolean, owner: string | null, ownerHost: string | null = owner ? 'github' : null, set: Partial<Pick<HomeClone, 'localEmail' | 'pinnedTo'>> = {}): HomeClone {
  return { path: join(CWD, name), setUp, owner, ownerHost, localEmail: set.localEmail ?? null, pinnedTo: set.pinnedTo ?? null };
}

function home(clones: readonly HomeClone[], registry: HomeState['registry'] = ok({ accounts: ACCOUNTS, unreadable: [] })): HomeState {
  return { cwd: CWD, registry, ghIsHelper: false, machine: NO_DEFAULT, clones };
}

const MIXED = home([
  clone('zeta', false, 'octocat'),
  clone('alpha', false, 'octo-work'),
  clone('done', true, 'octocat'),
  clone('theirs', false, 'octo-org'),
  clone('local', false, null),
  clone('lab', false, 'octo-work', 'gitlab'),
]);

describe('ownedPending', () => {
  test('clones not set up whose owner is a recorded account on that host, as the account is recorded, in path order', () => {
    assert.deepEqual(ownedPending(MIXED), [
      { path: join(CWD, 'alpha'), account: 'octo-work' },
      { path: join(CWD, 'zeta'), account: 'OctoCat' },
    ]);
  });

  test('a clone that already carries another identity is left out: setup shows what it would replace (ADR-034)', () => {
    const state = home([
      clone('pinned-elsewhere', false, 'octocat', 'github', { pinnedTo: 'octo-work' }),
      clone('by-hand', false, 'octocat', 'github', { localEmail: 'someone@example.invalid' }),
      clone('same-email', false, 'octocat', 'github', { localEmail: 'OCTOCAT@example.invalid' }),
      clone('half-pinned', false, 'octocat', 'github', { pinnedTo: 'octocat' }),
    ]);
    assert.deepEqual(ownedPending(state).map((entry) => entry.path), [join(CWD, 'half-pinned'), join(CWD, 'same-email')]);
    assert.ok(batchReview(state).includes('Not included: 2 with another identity already set in the clone. Set each up on its own: setup shows what it replaces.'), batchReview(state).join('\n'));
  });

  test('none when the registry could not be read', () => {
    assert.deepEqual(ownedPending(home(MIXED.clones, err('could not read'))), []);
  });
});

describe('pendingSplit (ADR-035)', () => {
  test('H26 clones not set up, split into those a recorded account owns and the rest; set-up clones count in neither', () => {
    assert.deepEqual(pendingSplit(MIXED), { owned: 2, others: 3 });
  });

  test('a clone that already carries another identity is still owned: only the batch leaves it out', () => {
    assert.deepEqual(pendingSplit(home([clone('pinned-elsewhere', false, 'octocat', 'github', { pinnedTo: 'octo-work' })])), { owned: 1, others: 0 });
  });

  test('H27 nothing is owned when no account is recorded, or the registry could not be read', () => {
    assert.deepEqual(pendingSplit(home(MIXED.clones, ok({ accounts: {}, unreadable: [] }))), { owned: 0, others: 5 });
    assert.deepEqual(pendingSplit(home(MIXED.clones, err('could not read'))), { owned: 0, others: 5 });
  });
});

describe('the Default row points at doctor (ADR-036)', () => {
  const WORK_DEFAULT = { ...NO_DEFAULT, email: 'OCTO-WORK@example.invalid' };
  const under = (state: HomeState): string | undefined => {
    const lines = summaryLines(state);
    return lines[lines.findIndex((line) => line.startsWith('Default')) + 1];
  };
  const NOTE = '           new clones owned by OctoCat may commit as it too: repown doctor checks';

  test('H30 the default is one recorded account\'s, and another owns a clone here that is not set up', () => {
    assert.equal(under({ ...MIXED, machine: WORK_DEFAULT }), NOTE);
  });

  test('N13 the menu then offers the command that fixes it, after the batch setup; never without the pointer', () => {
    const items = menuItems({ ...MIXED, machine: WORK_DEFAULT });
    const at = items.findIndex((item) => item.value === MENU.newClones);
    assert.deepEqual(items[at], { value: 'new-clones', label: 'Make new clones commit as their owner', hint: 'repown new-clones on' });
    assert.equal(items[at - 1]?.value, MENU.batch);
    assert.equal(menuItems(MIXED).some((item) => item.value === MENU.newClones), false);
    assert.deepEqual(commandFor({ kind: 'newClones' }), ['new-clones', 'on']);
  });

  test('not when the only owned clones are the default account\'s own, or set up already', () => {
    const state = home([clone('alpha', false, 'octo-work'), clone('done', true, 'octocat')]);
    assert.match(under({ ...state, machine: WORK_DEFAULT }) ?? '', /^Clones/);
  });

  test('not when the default is no recorded account\'s, there is none, or the registry could not be read', () => {
    assert.match(under({ ...MIXED, machine: { ...NO_DEFAULT, email: 'someone@example.invalid' } }) ?? '', /^Clones/);
    assert.match(under(MIXED) ?? '', /^Clones/);
    assert.match(under({ ...home(MIXED.clones, err('could not read')), machine: WORK_DEFAULT }) ?? '', /^Clones/);
  });

  test('not when a hasconfig rule already names that account: doctor asks git, this screen does not', () => {
    const rule = { condition: 'hasconfig:remote.*.url:https://github.com/OctoCat/**', path: '~/.gitconfig-octocat', file: 'global.gitconfig' };
    assert.match(under({ ...MIXED, machine: { ...WORK_DEFAULT, includeIfs: [rule] } }) ?? '', /^Clones/);
    const folder = { ...rule, condition: 'gitdir:~/OctoCat/' };
    assert.equal(under({ ...MIXED, machine: { ...WORK_DEFAULT, includeIfs: [folder] } }), NOTE, 'a folder rule says nothing about a clone made elsewhere');
    const longer = { ...rule, condition: 'hasconfig:remote.*.url:https://github.com/OctoCat-org/**' };
    assert.equal(under({ ...MIXED, machine: { ...WORK_DEFAULT, includeIfs: [longer] } }), NOTE, 'a rule for a longer login is not this one\'s');
    const scp = { ...rule, condition: 'hasconfig:remote.*.url:git@github.com:OctoCat/**' };
    assert.match(under({ ...MIXED, machine: { ...WORK_DEFAULT, includeIfs: [scp] } }) ?? '', /^Clones/);
  });

  test('only for an account doctor asks git about: not another host\'s, nor a login a pattern can\'t hold', () => {
    const accounts = { 'octo-work': ACCOUNTS['octo-work'], lab: { name: 'Octo Lab', email: 'lab@example.invalid', host: 'generic' }, 'octo.cat': { name: 'Octo Cat', email: 'octocat@example.invalid' } };
    const state = home([clone('lab', false, 'lab', 'generic'), clone('dotted', false, 'octo.cat')], ok({ accounts, unreadable: [] }));
    assert.match(under({ ...state, machine: WORK_DEFAULT }) ?? '', /^Clones/);
  });

  test('not for a second account recorded with the default address itself', () => {
    const accounts = { 'octo-work': ACCOUNTS['octo-work'], twin: { name: 'Octo Twin', email: 'octo-work@example.invalid' } };
    const state = home([clone('twin', false, 'twin')], ok({ accounts, unreadable: [] }));
    assert.match(under({ ...state, machine: WORK_DEFAULT }) ?? '', /^Clones/);
  });
});

describe('the clone list (ADR-035)', () => {
  test('H29 owned clones first with the account that owns each, then the others, then those set up, each in path order', () => {
    assert.deepEqual(listedClones(MIXED).clones.map((choice) => [choice.label, choice.hint]), [
      ['alpha', "not set up · octo-work's"],
      ['zeta', "not set up · OctoCat's"],
      ['lab', 'not set up'],
      ['local', 'not set up'],
      ['theirs', 'not set up'],
      ['done', 'set up'],
    ]);
  });

  test('an account name is shown escaped', () => {
    const odd = home([clone('odd', false, 'octo\x1bcat')], ok({ accounts: { 'octo\x1bcat': { name: 'Octo Cat', email: 'octocat@example.invalid' } }, unreadable: [] }));
    const hint = listedClones(odd).clones[0]!.hint ?? '';
    assert.match(hint, /^not set up · /);
    assert.equal(hint.includes('\x1b'), false);
  });
});

describe('the menu item', () => {
  test('after Set up a clone found here, only when an owned clone is not set up', () => {
    const items = menuItems(MIXED);
    const at = items.findIndex((item) => item.value === MENU.batch);
    assert.equal(items[at - 1]?.value, MENU.setup);
    assert.equal(items[at]!.label, 'Set up the clones your accounts own');
    assert.equal(items[at]!.hint, '2 clones, as their owner');
    assert.equal(menuItems(home([clone('done', true, 'octocat'), clone('theirs', false, 'octo-org')])).some((item) => item.value === MENU.batch), false);
  });
});

describe('batchReview', () => {
  test('what will happen, by account, the command, and what is left out', () => {
    assert.deepEqual(batchReview(MIXED), [
      'These clones will be set up as their owner: the pin, the push guard on, and (where git supports it) new branches pushed without -u.',
      '  octo-work (1)',
      '    alpha',
      '  OctoCat (1)',
      '    zeta',
      'Each runs: repown setup <account> --guard --auto-upstream --no-input',
      'Not included: 3 owned by someone else, on another host, or by no account repown can read. Set each up on its own.',
    ]);
  });

  test('a long list shows 20 per account, then a count', () => {
    const many = home(Array.from({ length: 23 }, (_, index) => clone('c' + String(index).padStart(2, '0'), false, 'octocat')));
    const lines = batchReview(many);
    assert.equal(lines.filter((line) => line.startsWith('    c')).length, 20);
    assert.ok(lines.includes('    and 3 more'), lines.join('\n'));
  });
});

describe('batchArgv', () => {
  test("setup's own flags, the clone by --cwd, and -- before the account", () => {
    const argv = batchArgv({ path: join(CWD, 'alpha'), account: '-odd' });
    assert.deepEqual(argv, ['setup', '--guard', '--auto-upstream', '--no-input', '--cwd=' + join(CWD, 'alpha'), '--', '-odd']);
    const parsed = parseArgs(argv.slice(1), specFor(setupCommand));
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value.positional, ['-odd']);
  });
});

describe('batchSummary', () => {
  test('the counts, then each clone with something in the way, each that failed, the one interrupted and what never ran', () => {
    const lines = batchSummary([
      { path: join(CWD, 'alpha'), code: 0, blocker: null },
      { path: join(CWD, 'beta'), code: 0, blocker: '2 commits by another address' },
      { path: join(CWD, 'gamma'), code: 1, blocker: null },
      { path: join(CWD, 'delta'), code: 130, blocker: null },
    ], CWD, 6);
    assert.deepEqual(lines, [
      'set up 2 of 6 clones; 1 with something in the way of the next push, 1 failed, 1 interrupted, 2 not run',
      'beta: the next push will fail: 2 commits by another address (run repown in it)',
      'gamma: setup exited 1 (above): run repown in it',
      'delta: interrupted: run repown in it',
      'the sign-in was not checked online: repown doctor --online in a clone checks it',
    ]);
  });

  test('every clone set up', () => {
    assert.deepEqual(batchSummary([{ path: join(CWD, 'alpha'), code: 0, blocker: null }], CWD, 1), [
      'set up 1 of 1 clone',
      'the sign-in was not checked online: repown doctor --online in a clone checks it',
    ]);
  });

  test('a clone path with a control character is shown escaped', () => {
    const [, line] = batchSummary([{ path: join(CWD, 'odd\tname'), code: 1, blocker: null }], CWD, 1);
    assert.equal(/[\x00-\x1f]/.test(line!), false);
  });
});
