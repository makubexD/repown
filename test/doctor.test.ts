// `repown doctor`'s account list: the union of the registry, GCM and gh, and
// what each cell is allowed to claim. The spawn test locks the whole layout.

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { plainTerminal, sandbox, type Sandbox } from './helpers.ts';
import { fakeExeDir } from './fake-exe.ts';
import { ok, err } from '../src/core/result.ts';
import { registryPath, type Account, type Registry } from '../src/core/registry.ts';
import type { Result } from '../src/core/result.ts';
import {
  accountRows, formatAccountLines, type AccountReport, type DoctorAuth,
} from '../src/commands/doctor.ts';
import { activeAccountLabel, type AuthState } from '../src/core/inspect.ts';
import { displayPath } from '../src/ui/format.ts';
import { ghStateFrom } from '../src/core/credential/gh.ts';
import { GH_EMPTY_HOSTS } from './fixtures/gh-empty-hosts.ts';

plainTerminal();

const GITHUB: Account = { name: 'Octo Cat', email: 'octocat@example.invalid' };
const NOT_YET = 'not signed in yet (the first push signs in)';
const HOST_SIGN_IN = 'your host\'s own sign-in';
const STORED_UNUSED = 'stored in Git Credential Manager, which git isn\'t using';
const NO_GCM = '  no accounts recorded or signed in to gh; Git Credential Manager isn\'t installed';

function registry(accounts: Readonly<Record<string, Account>>): Result<Registry> {
  return ok({ accounts, unreadable: [] });
}

function auth(overrides: Partial<DoctorAuth> = {}): DoctorAuth {
  return {
    gcmPresent: true,
    stored: ok([]),
    ghPresent: true,
    gh: ok({ accounts: [], active: null }),
    helperIsGcm: true,
    ...overrides,
  };
}

function named(report: AccountReport, name: string): AccountReport['rows'][number] {
  const found = report.rows.find((item) => item.name === name);
  assert.ok(found, name + ' missing from ' + report.rows.map((item) => item.name).join(', '));
  return found;
}

describe('accountRows: who is listed', () => {
  test('registry order first, then GCM and gh together, alphabetically', () => {
    const report = accountRows(registry({
      'octo-work': GITHUB,
      octocat: GITHUB,
    }), auth({
      stored: ok(['octo-org', 'octo-work']),
      gh: ok({ accounts: [{ login: 'octocat', active: false }], active: null }),
    }), null);
    assert.deepEqual(report.rows.map((item) => item.name), ['octo-work', 'octocat', 'octo-org']);
  });

  test('the same account in another case is one row, registry spelling first', () => {
    const report = accountRows(registry({ OctoCat: GITHUB }), auth({
      stored: ok(['octocat']),
      gh: ok({
        accounts: [{ login: 'OCTOCAT', active: true }],
        active: 'OCTOCAT',
      }),
    }), null);
    assert.equal(report.rows.length, 1);
    assert.equal(report.rows[0]!.name, 'OctoCat');
    assert.equal(report.rows[0]!.git, 'stored');
    assert.equal(report.rows[0]!.gh, 'active');
    assert.equal(report.rows[0]!.recorded, 'recorded');
  });

  test('without a registry entry, GCM\'s spelling wins over gh\'s', () => {
    const report = accountRows(registry({}), auth({
      stored: ok(['Octo-Work']),
      gh: ok({
        accounts: [{ login: 'octo-work', active: true }],
        active: 'octo-work',
      }),
    }), null);
    assert.deepEqual(report.rows.map((item) => item.name), ['Octo-Work']);
    assert.equal(report.rows[0]!.recorded, 'absent');
  });
});

describe('accountRows: git cell', () => {
  test('stored, not signed in yet, and unknown are different answers', () => {
    const stored = accountRows(registry({ octocat: GITHUB }), auth({ stored: ok(['octocat']) }), null);
    const absent = accountRows(registry({ octocat: GITHUB }), auth({ stored: ok([]) }), null);
    const unread = accountRows(registry({ octocat: GITHUB }), auth({
      gcmPresent: true, stored: err('github list failed'),
    }), null);
    const missing = accountRows(registry({ octocat: GITHUB }), auth({
      gcmPresent: false, stored: err('Git Credential Manager is not installed'),
    }), null);
    assert.equal(stored.rows[0]!.git, 'stored');
    assert.equal(absent.rows[0]!.git, NOT_YET);
    assert.equal(unread.rows[0]!.git, 'unknown');
    assert.equal(missing.rows[0]!.git, 'unknown');
  });

  // "The first push signs in" is a promise that GCM will do it. gh as the
  // helper will not. An account the store does hold is said to live there,
  // and not to be what git will use.
  test('a missing account is unknown when GCM is not the helper', () => {
    const held = accountRows(registry({ octocat: GITHUB }), auth({
      stored: ok(['Octocat']), helperIsGcm: false,
    }), null);
    const missing = accountRows(registry({ octocat: GITHUB }), auth({
      stored: ok([]), helperIsGcm: false,
    }), null);
    assert.equal(held.rows[0]!.git, STORED_UNUSED);
    assert.equal(missing.rows[0]!.git, 'unknown');
    assert.notEqual(missing.rows[0]!.git, NOT_YET);
  });
});

describe('accountRows: gh cell', () => {
  test('active, signed in, and not signed in', () => {
    const report = accountRows(registry({
      octocat: GITHUB,
      'octo-org': GITHUB,
      'octo-work': GITHUB,
    }), auth({
      gh: ok({
        accounts: [
          { login: 'octocat', active: true },
          { login: 'octo-org', active: false },
        ],
        active: 'octocat',
      }),
    }), null);
    assert.equal(named(report, 'octocat').gh, 'active');
    assert.equal(named(report, 'octo-org').gh, 'signed in');
    assert.equal(named(report, 'octo-work').gh, 'not signed in');
  });

  test('gh could not be queried, so the cell is unknown', () => {
    const report = accountRows(registry({ octocat: GITHUB }), auth({
      ghPresent: true, gh: err('gh auth status failed'),
    }), null);
    assert.equal(report.rows[0]!.gh, 'unknown');
  });

  test('gh not installed is not repeated on the row', () => {
    const report = accountRows(registry({ octocat: GITHUB }), auth({
      ghPresent: false, gh: err('gh is not installed'),
    }), null);
    assert.equal(report.rows[0]!.gh, null);
    assert.equal(report.warnings.length, 0);
  });
});

describe('accountRows: marks and hosts', () => {
  test('the pinned account is this clone, in any case; no pin marks nothing', () => {
    const report = accountRows(registry({
      Octocat: GITHUB,
      'octo-org': GITHUB,
    }), auth(), 'octocat');
    assert.equal(named(report, 'Octocat').thisClone, true);
    assert.equal(named(report, 'octo-org').thisClone, false);
    const outside = accountRows(registry({ octocat: GITHUB }), auth(), null);
    assert.equal(outside.rows[0]!.thisClone, false);
  });

  test('an account only GCM or gh knows is not recorded by repown', () => {
    const report = accountRows(registry({}), auth({ stored: ok(['octo-work']) }), null);
    assert.equal(report.rows[0]!.recorded, 'absent');
    assert.match(formatAccountLines(report)[0]!, /not recorded by repown/);
  });

  test('a non-GitHub account uses its host\'s sign-in and has no gh cell', () => {
    const report = accountRows(registry({
      'octo-work': { name: 'Octo Work', email: 'octo-work@example.invalid', host: 'azdo' },
    }), auth({
      stored: ok(['octo-work']),
      gh: ok({ accounts: [{ login: 'octo-work', active: true }], active: 'octo-work' }),
    }), 'octo-work');
    const row = report.rows[0]!;
    assert.equal(row.git, HOST_SIGN_IN);
    assert.equal(row.gh, null);
    assert.equal(row.thisClone, true);
    assert.equal(formatAccountLines(report)[0],
      '  ' + 'octo-work'.padEnd(14) + ' (this clone)  git: ' + HOST_SIGN_IN);
  });
});

describe('accountRows: a source that could not be read', () => {
  test('registry, store and gh each warn once, and cells that depend on them are unknown', () => {
    const report = accountRows(err('could not read accounts.json'), auth({
      stored: ok(['octo-work']),
      gh: ok({ accounts: [{ login: 'octo-work', active: true }], active: 'octo-work' }),
    }), 'octo-work');
    const row = named(report, 'octo-work');
    assert.equal(row.recorded, 'unknown');
    assert.equal(row.git, 'stored');
    assert.equal(row.gh, 'active');
    assert.equal(report.none, false);
    assert.deepEqual(report.warnings, [{
      tag: 'account',
      message: 'the account registry could not be read, so recorded accounts are unknown.',
      detail: 'see: repown accounts list',
    }]);
    assert.match(formatAccountLines(report)[0]!, /recorded: unknown/);
    assert.doesNotMatch(formatAccountLines(report)[0]!, /not recorded by repown/);
  });

  test('a store that could not be listed warns, and a missing GCM does not', () => {
    const unread = accountRows(registry({ octocat: GITHUB }), auth({
      stored: err('github list failed'),
    }), null);
    assert.equal(unread.rows[0]!.git, 'unknown');
    assert.deepEqual(unread.warnings, [{
      tag: 'store',
      message: 'stored accounts could not be read: github list failed',
      detail: null,
    }]);
    const absent = accountRows(registry({ octocat: GITHUB }), auth({
      gcmPresent: false, stored: err('Git Credential Manager is not installed'),
    }), null);
    assert.equal(absent.warnings.length, 0);
  });

  test('gh that could not be queried warns', () => {
    const report = accountRows(registry({ octocat: GITHUB }), auth({
      gh: err('gh auth status failed'),
    }), null);
    assert.deepEqual(report.warnings, [{
      tag: 'gh',
      message: 'could not be queried (gh auth status failed), so signed-in accounts are unknown.',
      detail: 'check it yourself: gh auth status',
    }]);
  });

  test('three failures are three warnings, in source order, and not "none"', () => {
    const report = accountRows(err('broken'), auth({
      stored: err('github list failed'),
      gh: err('gh auth status failed'),
    }), null);
    assert.deepEqual(report.warnings.map((warning) => warning.tag), ['account', 'store', 'gh']);
    assert.equal(report.none, false);
    assert.deepEqual(formatAccountLines(report), []);
  });
});

describe('accountRows: nothing to list', () => {
  test('an empty machine points at repown setup', () => {
    const report = accountRows(registry({}), auth(), null);
    assert.equal(report.none, true);
    assert.deepEqual(formatAccountLines(report), [
      '  none recorded, stored or signed in yet',
      '  repown setup',
    ]);
  });

  test('gh not installed is still an empty gh list', () => {
    const report = accountRows(registry({}), auth({
      ghPresent: false, gh: err('gh is not installed'),
    }), null);
    assert.equal(report.none, true);
  });

  test('GCM not installed is not an empty store', () => {
    const report = accountRows(registry({}), auth({
      gcmPresent: false, stored: err('Git Credential Manager is not installed'),
    }), null);
    assert.equal(report.none, false);
    assert.equal(report.gcmMissing, true);
    assert.deepEqual(formatAccountLines(report), [NO_GCM, '  repown setup']);
  });

  test('GCM not installed does not describe a gh query that failed as an empty list', () => {
    const report = accountRows(registry({}), auth({
      gcmPresent: false,
      stored: err('Git Credential Manager is not installed'),
      gh: err('gh auth status failed'),
    }), null);
    assert.equal(report.none, false);
    assert.equal(report.gcmMissing, false);
    assert.deepEqual(formatAccountLines(report), []);
  });

  test('the empty hosts fixture is gh active none and not signed in, with no gh warning', () => {
    const parsed = ghStateFrom({ code: 0, stdout: GH_EMPTY_HOSTS, stderr: '' });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const report = accountRows(registry({ octocat: GITHUB }), auth({ gh: parsed }), 'octocat');
    assert.equal(report.rows[0]!.gh, 'not signed in');
    assert.deepEqual(report.warnings, []);
    assert.match(formatAccountLines(report)[0]!, /gh: not signed in/);
    assert.equal(activeAccountLabel(fullAuth(parsed)), 'none');
  });

  test('names line up the way a status field does', () => {
    const report = accountRows(registry({ octocat: GITHUB }), auth({ stored: ok([]) }), 'octocat');
    const value = '(this clone)  git: ' + NOT_YET + ' · gh: not signed in';
    assert.equal(formatAccountLines(report)[0], '  ' + 'octocat'.padEnd(14) + ' ' + value);
  });
});

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

function repown(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): { status: number; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd, input: '', env, encoding: 'utf8' });
  return { status: run.status ?? -1, stdout: run.stdout, stderr: run.stderr };
}

function field(label: string, value: string): string {
  return '  ' + label.padEnd(14) + ' ' + value;
}

const SSO_HEAD = 'If a push fails although the account is stored, the org may need SSO\n  authorization: ';
const GITHUB_SSO = SSO_HEAD + "authorize it in the org's SSO settings on github.com";
const READY = 'ready: each clone signs in as its own account through Git Credential Manager';

/** What a clone with no credential keys opens with: why, and its own helper (none over SSH); then the machine for github.com. */
function unpinned(reason: string, helper: string | null): string {
  const helperLine = helper === null ? '' : field('helper', helper) + '\n';
  return '\nThis clone\n' + field('sign-in', reason + ', so no credential is pinned here') + '\n' +
    helperLine + '\nThis machine, for github.com\n';
}

/** What the closing line adds while the recorded account's new clones are wrong (ADR-037). */
const NEW_CLONES_NOTE = " · new octocat clones don't commit as octocat: repown new-clones on";

/** The last stderr line, which must stand after a blank line, as printed. */
function closingLine(stderr: string): string {
  const lines = stderr.split('\n');
  assert.equal(lines.at(-1), '', stderr);
  assert.equal(lines.at(-3), '', stderr);
  return lines.at(-2) ?? '';
}

/**
 * The verdict: the closing line without the new-clones note, which most of these machines
 * carry (no default address, one recorded account) and which the ADR-037 tests check on its own.
 */
function closing(stderr: string): string {
  return closingLine(stderr).replace(NEW_CLONES_NOTE, '');
}

function fullAuth(gh: AuthState['gh']): AuthState {
  return {
    gcmPath: null, gcmPresent: true, stored: ok([]), ghPresent: true, gh,
    helper: 'manager', ghIsHelper: false, helperIsGcm: true, ghHelperOrigins: [],
  };
}

describe('repown doctor output', () => {
  let box: Sandbox;
  let bin: string;

  beforeEach(() => {
    box = sandbox();
    bin = join(box.dir, '..', 'fake-bin');
    mkdirSync(bin);
    installFakes(bin);
    writeRegistry();
    box.git('remote', 'add', 'origin', 'https://github.com/octocat/project.git');
    box.git('config', '--local', 'repown.account', 'octocat');
    box.git('config', '--local', 'credential.https://github.com.username', 'octocat');
    box.writeGlobalConfig('[credential]\n\thelper = manager\n');
  });
  afterEach(() => box.dispose());

  /** Origin on a URL repown pins no credential for: GCM serves github.com, `store` that URL. */
  function unpinClone(url: string): void {
    box.git('remote', 'set-url', 'origin', url);
    box.git('config', '--local', '--unset', 'credential.https://github.com.username');
    box.writeGlobalConfig('[credential]\n\thelper = manager\n[credential "' + url + '"]\n\thelper = store\n');
  }

  describe('--online (ADR-031): a dry-run push to origin, here a local bare repository', () => {
    let bare: string;
    beforeEach(() => {
      bare = join(box.dir, '..', 'origin.git');
      box.git('init', '-q', '--bare', bare);
      box.git('remote', 'set-url', 'origin', bare);
    });
    const commit = (): void => { box.git('-c', 'user.name=Octo Cat', '-c', 'user.email=octocat@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'x'); };

    test('origin that accepts the push is a pass, sends nothing, and the closing line says so', () => {
      commit();
      const run = repown(['doctor', '--online'], box.dir, doctorEnv(bin));
      assert.equal(run.status, 0, run.stderr);
      // A local path takes no sign-in, so no account is named (only HTTPS pins send one).
      assert.match(run.stdout, /This clone, asked online\n.*OK +sign-in +origin accepts a push from this clone \(a dry run: nothing was sent\)/s);
      assert.match(closing(run.stderr), /· origin accepts the sign-in$/);
      assert.equal(box.git('--git-dir', bare, 'for-each-ref'), '', 'the dry run created no ref');
    });

    test('with no commit yet there is nothing to push with: a warning and exit 3, never a pass', () => {
      const run = repown(['doctor', '--online'], box.dir, doctorEnv(bin));
      assert.equal(run.status, 3, run.stderr);
      assert.match(run.stderr, /WARN +sign-in +not checked: there is no commit to try a push with yet/);
      assert.match(closing(run.stderr), /· sign-in not checked online$/);
    });

    test('an origin that can\'t be reached is a warning with git\'s reason', () => {
      commit();
      box.git('remote', 'set-url', 'origin', join(box.dir, '..', 'missing.git'));
      const run = repown(['doctor', '--online'], box.dir, doctorEnv(bin));
      assert.equal(run.status, 3, run.stderr);
      assert.match(run.stderr, /WARN +sign-in +couldn't check the sign-in: /);
    });

    test('push.recurseSubmodules=on-demand does not push a submodule, or run its hook', () => {
      const subBare = join(box.dir, '..', 'sub.git');
      const subWork = join(box.dir, '..', 'sub-work');
      box.git('init', '-q', '--bare', subBare);
      box.git('clone', '-q', subBare, subWork);
      const inSub = (...args: string[]): string => box.git('-C', subWork, '-c', 'user.name=Octo Cat', '-c', 'user.email=octocat@example.invalid', ...args);
      inSub('commit', '-q', '--allow-empty', '-m', 'one');
      inSub('push', '-q', 'origin', 'HEAD');
      box.git('-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', subBare, 's');
      commit();
      const marker = join(box.dir, '..', 'sub-hook-ran');
      const subHooks = join(box.dir, '.git', 'modules', 's', 'hooks');
      mkdirSync(subHooks, { recursive: true });
      writeFileSync(join(subHooks, 'pre-push'), '#!/bin/sh\necho ran > "' + marker.replace(/\\/g, '/') + '"\n', { mode: 0o755 });
      box.git('-C', join(box.dir, 's'), '-c', 'user.name=Octo Cat', '-c', 'user.email=octocat@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'unpushed');
      box.git('add', 's');
      commit();
      box.git('config', 'push.recurseSubmodules', 'on-demand');
      const run = repown(['doctor', '--online'], box.dir, doctorEnv(bin));
      assert.match(run.stdout, /OK +sign-in/, run.stderr);
      assert.equal(existsSync(marker), false, 'the submodule\'s hook ran');
    });

    test('the account named is the push URL\'s: an HTTPS fetch with a local push names none', () => {
      commit();
      box.git('remote', 'set-url', 'origin', 'https://github.com/octocat/project.git');
      box.git('remote', 'set-url', '--push', 'origin', bare);
      const run = repown(['doctor', '--online'], box.dir, doctorEnv(bin));
      assert.match(run.stdout, /OK +sign-in +origin accepts a push from this clone \(a dry run/, run.stderr);
      assert.doesNotMatch(run.stdout + run.stderr, /octocat's sign-in|credential-manager github login/);
    });

    test('the remote a plain push uses is the one asked, and is named', () => {
      commit();
      box.git('remote', 'set-url', 'origin', join(box.dir, '..', 'missing.git'));
      box.git('remote', 'add', 'upstream', bare);
      box.git('config', 'branch.' + box.git('symbolic-ref', '--short', 'HEAD').trim() + '.pushRemote', 'upstream');
      const run = repown(['doctor', '--online'], box.dir, doctorEnv(bin));
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /OK +sign-in +upstream accepts a push from this clone/);
    });

    test('the pre-push hook does not run for the dry run', () => {
      commit();
      const hooks = join(box.dir, '.git', 'hooks');
      mkdirSync(hooks, { recursive: true });
      writeFileSync(join(hooks, 'pre-push'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      assert.equal(repown(['doctor', '--online'], box.dir, doctorEnv(bin)).status, 0);
    });
  });

  test('the online closing line adds to the offline verdict', async () => {
    const { closingWithOnline } = await import('../src/commands/doctor-online.ts');
    assert.equal(closingWithOnline('ready: x', 0, 'fail'), '1 problem: origin refused the sign-in (above)');
    assert.equal(closingWithOnline('1 problem: y', 1, 'fail'), '1 problem: y · and origin refused the sign-in');
    assert.equal(closingWithOnline('ready: x', 0, 'pass'), 'ready: x · origin accepts the sign-in');
  });

  test('machine, accounts, the short SSO reminder, then a ready verdict', () => {
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, [
      '',
      'repown doctor · how this machine signs in to git hosts',
      '',
      'This machine',
      field('helper', 'manager'),
      field('GCM', displayPath('git-credential-manager')),
      field('gh active', 'octo-work'),
      '',
      "Machine default (who a clone repown hasn't pinned commits and pushes as)",
      field('user.name', 'none'),
      field('user.email', 'none: git makes one up from this machine\'s user and host name'),
      field('pushes as', 'none set: the credential helper picks the account'),
      '',
      'New clones (before you run repown in them)',
      field('octocat', 'commit with no address set, not as octocat@example.invalid'),
      field('', "a commit made there before repown runs won't carry octocat's address"),
      field('', 'fix: repown new-clones on octocat'),
      '',
      'Accounts',
      field('octocat', '(this clone)  git: ' + NOT_YET + ' · gh: not signed in'),
      field('octo-work', 'not recorded by repown · git: stored · gh: active'),
      '',
      '  Credentials come from Git Credential Manager, which stores one per',
      '  account and picks per repository from credential.<url>.username. No',
      '  switching is needed for git, and `gh auth switch` affects the CLI only.',
      '',
      '  ' + GITHUB_SSO,
    ].join('\n') + '\n');
    assert.equal(closing(run.stderr), READY);
    assert.doesNotMatch(run.stdout, /SSO-authorized for that organisation/);
    assert.doesNotMatch(run.stdout, /<host>|gh auth refresh/);

    const outside = repown(['doctor'], join(box.dir, '..'), doctorEnv(bin));
    assert.equal(outside.status, 0, outside.stderr);
    assert.match(outside.stdout, /repown doctor · how this machine signs in to git hosts/);
    assert.match(outside.stdout, /octocat/);
    assert.doesNotMatch(outside.stdout, /this clone/);
    assert.ok(outside.stdout.includes('  ' + GITHUB_SSO), outside.stdout);
    assert.doesNotMatch(outside.stdout, /<host>|gh auth refresh/);
    assert.equal(closing(outside.stderr), READY);
  });

  test('a GitHub origin and a run outside a clone name github.com in the SSO line', () => {
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.match(run.stdout, / {2}authorization: authorize it in the org's SSO settings on github\.com/);
    assert.doesNotMatch(run.stdout, /<host>|gh auth refresh/);
    const outside = repown(['doctor'], join(box.dir, '..'), doctorEnv(bin));
    assert.match(outside.stdout, / {2}authorization: authorize it in the org's SSO settings on github\.com/);
    assert.doesNotMatch(outside.stdout, /<host>|gh auth refresh/);
  });

  for (const [url, reason, cloneHelper] of [
    ['https://dev.azure.com/octocat/project/_git/repo', 'origin is on Azure DevOps', 'store'],
    ['git@github.com:octocat/project.git', 'origin is an SSH URL', null],
    ['http://github.com/octocat/project.git', 'origin is not an HTTPS URL', 'store'],
    ['https://git.example.invalid/octocat/project.git', 'origin is not on GitHub', 'store'],
  ]) {
    test('a clone with no credential pin says why and names its helper, then reports on github.com: ' + reason, () => {
      unpinClone(url!);
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      assert.equal(run.status, 0, run.stderr);
      assert.ok(run.stdout.includes(unpinned(reason!, cloneHelper ?? null)), run.stdout);
      assert.ok(run.stdout.includes(field('helper', 'manager')), run.stdout);
      assert.ok(run.stdout.includes('  ' + GITHUB_SSO), run.stdout);
      assert.doesNotMatch(run.stdout, /check .*'s SSO settings|<host>/);
      assert.doesNotMatch(run.stdout, /\(this clone\)/, 'the accounts are github.com\'s sign-ins, not this clone\'s');
      assert.equal(closing(run.stderr), 'for github.com, ' + READY);
    });
  }

  test('a clone with no credential pin still fails when gh serves github.com, as outside a clone', () => {
    unpinClone('https://dev.azure.com/octocat/project/_git/repo');
    box.writeGlobalConfig('[credential]\n\thelper = manager\n[credential "https://github.com"]\n\thelper = !gh auth git-credential\n');
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /FAIL {2}helper {5}gh is the credential helper for github\.com/);
    assert.equal(closing(run.stderr), '1 problem: gh answers git\'s sign-in requests: run repown fix');
  });

  test('a clone helper with control characters is drawn escaped', () => {
    unpinClone('https://dev.azure.com/octocat/project/_git/repo');
    box.git('config', '--local', 'credential.https://dev.azure.com.helper', 'ev\x1b[31mil');
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.doesNotMatch(run.stdout, /\x1b/);
  });

  test('a GitHub clone over HTTPS reports on its own helper and says nothing about an unpinned host', () => {
    box.writeGlobalConfig('[credential]\n\thelper = manager\n[credential "https://github.com"]\n\thelper = store\n');
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.ok(run.stdout.includes(field('helper', 'store')), run.stdout);
    assert.doesNotMatch(run.stdout, /This clone|no credential is pinned/);
    assert.equal(closing(run.stderr), 'unchecked: repown can\'t tell whether store honours the per-clone pin');
  });

  test('an empty store stays a warning and says so in the verdict', () => {
    const run = repown(['doctor'], box.dir, { ...doctorEnv(bin), GCM_FAKE_EMPTY: '1' });
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stderr.includes('WARN  store      no accounts stored yet -- the first push will sign in once.'), run.stderr);
    assert.ok(run.stdout.includes('  ' + GITHUB_SSO), run.stdout);
    assert.equal(closing(run.stderr), 'ready · no accounts stored yet: the first push signs in once');
  });

  describe('the machine default (ADR-033): what a clone repown hasn\'t pinned commits as', () => {
    const HEADING = "Machine default (who a clone repown hasn't pinned commits and pushes as)";

    test('the name, the email with its file, whose it is, and useConfigOnly with the advice', () => {
      box.writeGlobalConfig('[credential]\n\thelper = manager\n[user]\n\tname = Octo Cat\n\temail = octocat@example.invalid\n');
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      assert.equal(run.status, 0, run.stderr);
      assert.ok(run.stdout.includes('\n' + HEADING + '\n' + field('user.name', 'Octo Cat') + '\n'), run.stdout);
      assert.match(run.stdout, /user\.email {5}octocat@example\.invalid {3}\(.+\)/);
      assert.ok(run.stdout.includes(field('belongs to', 'octocat')), run.stdout);
      assert.match(run.stderr, /to make a clone repown hasn't pinned refuse to commit instead: remove user\.email from .+, then git config --global user\.useConfigOnly true/);
      assert.equal(closing(run.stderr), READY);
    });

    test('an address no account records, and includeIf rules', () => {
      box.writeGlobalConfig('[credential]\n\thelper = manager\n[user]\n\temail = octo-work@example.invalid\n[includeIf "gitdir:~/work/"]\n\tpath = ~/.gitconfig-work\n');
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      assert.ok(run.stdout.includes(field('belongs to', 'no recorded account')), run.stdout);
      assert.ok(run.stdout.includes(field('includeIf', 'gitdir:~/work/ -> ~/.gitconfig-work')), run.stdout);
    });

    test('no default email says what git does then, and useConfigOnly on needs no advice', () => {
      writeFileSync(registryPath(), '{"accounts":{}}');
      const run = repown(['doctor'], box.dir, { ...doctorEnv(bin), EMAIL: '' });
      assert.ok(run.stdout.includes(field('user.email', 'none: git makes one up from this machine\'s user and host name')), run.stdout);
      assert.doesNotMatch(run.stdout, /belongs to/);
      assert.match(run.stderr, /refuse to commit instead: git config --global user\.useConfigOnly true/);
      box.writeGlobalConfig('[credential]\n\thelper = manager\n[user]\n\tuseConfigOnly = true\n');
      const on = repown(['doctor'], box.dir, { ...doctorEnv(bin), EMAIL: '' });
      assert.ok(on.stdout.includes(field('user.email', 'none: useConfigOnly is on, so a clone repown hasn\'t pinned can\'t commit')), on.stdout);
      assert.doesNotMatch(on.stderr, /refuse to commit instead/);
    });

    test('who an unpinned clone pushes as, who one under an organisation does, and the optional advice', () => {
      writeFileSync(registryPath(), '{"accounts":{}}');
      box.writeGlobalConfig('[credential]\n\thelper = manager\n\tusername = octo-work\n[credential "https://github.com/octo-org"]\n\tusername = octo-org-user\n[user]\n\temail = octo-work@example.invalid\n');
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      const file = '   (' + displayPath(process.env['GIT_CONFIG_GLOBAL']!) + ')';
      assert.ok(run.stdout.includes(field('pushes as', 'octo-work on github.com' + file)), run.stdout);
      assert.ok(run.stdout.includes(field('', 'under https://github.com/octo-org: octo-org-user' + file)), run.stdout);
      const advice = run.stderr.split('\n').find((line) => line.includes('refuse to commit instead')) ?? '';
      assert.match(advice, /^ +optional: to make a clone repown hasn't pinned refuse to commit instead: remove user\.email from /);
      assert.ok(advice.includes(displayPath(process.env['GIT_CONFIG_GLOBAL']!)), advice);
    });

    test('no username set says the helper picks', () => {
      box.writeGlobalConfig('[credential]\n\thelper = manager\n[user]\n\temail = octo-work@example.invalid\n');
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      assert.ok(run.stdout.includes(field('pushes as', 'none set: the credential helper picks the account')), run.stdout);
    });

    test('N1 N12 New clones is its own section: a row per account, what goes wrong, the one command, and the closing line names it (ADR-037)', () => {
      box.writeGlobalConfig('[credential]\n\thelper = manager\n[user]\n\temail = octo-work@example.invalid\n[includeIf "gitdir:~/work/"]\n\tpath = ~/.gitconfig-work\n');
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      assert.equal(run.status, 0, run.stderr);
      assert.ok(run.stdout.includes([
        field('includeIf', 'gitdir:~/work/ -> ~/.gitconfig-work'),
        '',
        'New clones (before you run repown in them)',
        field('octocat', 'commit as octo-work@example.invalid, not as octocat@example.invalid'),
        field('', "a commit made there before repown runs won't carry octocat's address"),
        field('', 'fix: repown new-clones on octocat'),
        '',
        'Accounts',
      ].join('\n')), run.stdout);
      assert.doesNotMatch(run.stderr, /refuse to commit instead/, 'one piece of advice, not two');
      assert.equal(closingLine(run.stderr), READY + NEW_CLONES_NOTE, 'a note after the verdict: exit 0, and no warning counted (ADR-011)');
    });

    test('N2 an account whose new clones already commit as it: the row, nothing under it, no note, and the useConfigOnly advice is back', () => {
      box.writeGlobalConfig('[credential]\n\thelper = manager\n[user]\n\temail = octocat@example.invalid\n');
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      assert.ok(run.stdout.includes('New clones (before you run repown in them)\n' + field('octocat', 'commit as octocat@example.invalid') + '\n\nAccounts\n'), run.stdout);
      assert.match(run.stderr, /refuse to commit instead/);
      assert.equal(closingLine(run.stderr), READY);
    });

    test('a default set for every command: the row says repown can\'t change it, and the note names no command', () => {
      const forced = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.email', GIT_CONFIG_VALUE_0: 'octo-work@example.invalid' };
      const run = repown(['doctor'], box.dir, { ...doctorEnv(bin), ...forced });
      assert.ok(run.stdout.includes(field('', "repown can't change this: the default address is set for every git command (-c or GIT_CONFIG_*), which outranks any file")), run.stdout);
      assert.doesNotMatch(run.stdout, /fix: repown new-clones/);
      assert.equal(closingLine(run.stderr), READY + " · new octocat clones don't commit as octocat");
    });

    test('a registry that could not be read prints no New clones section: nothing reads as checked', () => {
      writeFileSync(registryPath(), '{');
      const run = repown(['doctor'], box.dir, doctorEnv(bin));
      assert.doesNotMatch(run.stdout + run.stderr, /New clones|new-clones/);
    });

    test('a variable the guard refuses, set in this shell, is a warning by name, never its value', () => {
      const run = repown(['doctor'], box.dir, { ...doctorEnv(bin), GIT_AUTHOR_EMAIL: 'octo-work@example.invalid' });
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stderr, /WARN {2}shell {6}GIT_AUTHOR_EMAIL is set: the guard refuses every push while it is/);
      assert.doesNotMatch(run.stdout + run.stderr, /octo-work@example\.invalid/);
      assert.equal(closing(run.stderr), READY + ' · 1 warning');
    });
  });

  test('gh as the helper exits 1 and the verdict names repown fix', () => {
    box.writeGlobalConfig('[credential]\n\thelper = !gh auth git-credential\n');
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /FAIL {2}helper/);
    assert.match(run.stdout, /fix: repown fix/);
    assert.doesNotMatch(run.stdout, /SSO authorization/);
    assert.equal(closing(run.stderr), '1 problem: gh answers git\'s sign-in requests: run repown fix');
  });

  test('an unknown helper exits 0 and the verdict says the pin is unchecked', () => {
    box.writeGlobalConfig('[credential]\n\thelper = store\n');
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, /WARN {2}helper/);
    assert.doesNotMatch(run.stdout, /SSO authorization/);
    assert.equal(closing(run.stderr), 'unchecked: repown can\'t tell whether store honours the per-clone pin');
  });

  test('a source that could not be read is counted in the verdict, as status counts it', () => {
    const path = registryPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '{');
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, /WARN {2}account {4}the account registry could not be read/);
    assert.equal(closing(run.stderr), READY + ' · 1 warning');
  });

  test('no helper says so, and how to set one up', () => {
    box.writeGlobalConfig('');
    const run = repown(['doctor'], box.dir, doctorEnv(bin));
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, /WARN {2}helper {5}no credential helper serves github\.com/);
    assert.equal(closing(run.stderr), 'unchecked: no credential helper serves github.com: git credential-manager configure');
  });

  test('a gh signed in to nobody is none and not signed in, with no gh warning', () => {
    const file = join(box.dir, '..', 'gh-empty-hosts.txt');
    writeFileSync(file, GH_EMPTY_HOSTS);
    const run = repown(['doctor'], box.dir, { ...doctorEnv(bin), GH_FAKE_STATUS_FILE: file });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(closing(run.stderr), READY);
    assert.doesNotMatch(run.stderr, /WARN/);
    assert.match(run.stdout, /gh active\s+none/);
    assert.match(run.stdout, /octocat.*gh: not signed in/);
    assert.doesNotMatch(run.stdout, /unknown -- gh could not be queried/);
    assert.doesNotMatch(run.stderr, /WARN/);
  });
});

function writeRegistry(): void {
  const dir = process.env['REPOWN_CONFIG_DIR'] ?? join(tmpdir(), 'missing-repown-config');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'accounts.json'), JSON.stringify({
    accounts: { octocat: { name: 'Octo Cat', email: 'octocat@example.invalid' } },
  }));
}

function doctorEnv(bin: string): NodeJS.ProcessEnv {
  const fakes = process.platform === 'win32'
    ? [fakeExeDir('gh.exe', FAKE_GH_CS), fakeExeDir('git-credential-manager.exe', FAKE_GCM_CS), bin]
    : [bin];
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: [...fakes, process.env['PATH'] ?? ''].join(delimiter) };
  delete env['FORCE_COLOR'];
  delete env['NO_COLOR'];
  env['TERM'] = 'dumb';
  return env;
}

/** On Windows the compiled fakes stay where they were built; doctorEnv puts those folders on PATH. */
function installFakes(bin: string): void {
  if (process.platform === 'win32') return;
  writeFileSync(join(bin, 'gh'), FAKE_GH_SH, { mode: 0o755 });
  writeFileSync(join(bin, 'git-credential-manager'), FAKE_GCM_SH, { mode: 0o755 });
}

const FAKE_GH_CS = `
using System;
using System.IO;
class FakeGh {
  static int Main(string[] args) {
    if (args.Length == 1 && args[0] == "--version") {
      Console.WriteLine("gh version 2.88.1");
      return 0;
    }
    if (args.Length >= 2 && args[0] == "auth" && args[1] == "status") {
      var file = Environment.GetEnvironmentVariable("GH_FAKE_STATUS_FILE");
      if (!string.IsNullOrEmpty(file)) {
        Console.Write(File.ReadAllText(file));
        return 0;
      }
      Console.WriteLine("{\\"hosts\\":{\\"github.com\\":[{\\"login\\":\\"octo-work\\",\\"active\\":true}]}}");
      return 0;
    }
    return 97;
  }
}
`;

const FAKE_GCM_CS = `
using System;
class FakeGcm {
  static int Main(string[] args) {
    if (args.Length == 1 && args[0] == "--version") {
      Console.WriteLine("fake-gcm");
      return 0;
    }
    if (args.Length == 2 && args[0] == "github" && args[1] == "list") {
      if (Environment.GetEnvironmentVariable("GCM_FAKE_EMPTY") == "1") return 0;
      Console.WriteLine("octo-work");
      return 0;
    }
    return 97;
  }
}
`;

const FAKE_GH_SH = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "gh version 2.88.1"; exit 0; fi
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then
  if [ -n "$GH_FAKE_STATUS_FILE" ]; then cat "$GH_FAKE_STATUS_FILE"; exit 0; fi
  echo '{"hosts":{"github.com":[{"login":"octo-work","active":true}]}}'
  exit 0
fi
exit 97
`;

const FAKE_GCM_SH = `#!/bin/sh
if [ "$1" = "--version" ]; then echo fake-gcm; exit 0; fi
if [ "$1" = "github" ] && [ "$2" = "list" ]; then
  if [ "$GCM_FAKE_EMPTY" = "1" ]; then exit 0; fi
  echo octo-work; exit 0
fi
exit 97
`;
