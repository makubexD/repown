// `repown setup` as a first-time user meets it: each scenario presses real keys on the
// real @clack/prompts screens (test/setup-fixtures.ts) against a hand-built clone and
// machine, and checks what was drawn reads plainly. Nothing is written anywhere.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { ok, err } from '../src/core/result.ts';
import { registryPath } from '../src/core/registry.ts';
import { PINNED_NOTE, SETUP_NOTE } from '../src/commands/start.ts';
import { runHome } from '../src/wizard/home-run.ts';
import { runSetup } from '../src/wizard/setup-run.ts';
import { KEY, typed, play, linesWith, setupContext } from './setup-fixtures.ts';
import { pathWithoutGh, sandbox, type Sandbox } from './helpers.ts';
import { ownHome } from './new-clones-helpers.ts';
import { wizard, type Prompter } from '../src/wizard/engine.ts';
import { plainPrompter } from '../src/wizard/plain.ts';
import { setupFlow, type SetupContext, type Suggestion } from '../src/wizard/setup-flow.ts';
import { textWidth, wrap } from '../src/wizard/review-text.ts';

const { enter, up, down, esc } = KEY;
const twoAccounts = {
  octocat: { name: 'Octo Cat', email: 'octocat@example.invalid', host: 'github' },
  'octo-work': { name: 'Octo Work', email: 'work@example.invalid', host: 'github' },
};

describe('repown setup, played with key presses', () => {
  test('S1 a settled clone opens on that screen, and Done changes nothing', async () => {
    const ctx = setupContext({ pinned: 'octocat', guard: 'on', pinIntact: true });
    const { outcome, screen } = await play(ctx, [[enter]]);
    assert.equal(outcome.status, 'done', screen);
    assert.doesNotMatch(screen, /How should setup work/);
    assert.doesNotMatch(screen, /Which account should this clone belong to/);
    assert.doesNotMatch(screen, /Sign in to gh/);
    assert.match(screen, /This clone is already set up/);
    assert.match(screen, /Nothing needs to change/);
    assert.match(screen, /upstream {4}set on the first push \(push\.autoSetupRemote\)/);
    assert.match(screen, /Done \(change nothing\)/);
    assert.match(screen, /Use another account/);
    assert.doesNotMatch(screen, /Apply the same settings again/);
    assert.doesNotMatch(screen, /Change an answer/);
    assert.match(screen.replace(/│/g, ' ').replace(/\s+/g, ' '), /See it any time: repown status \(this clone\), repown doctor \(this machine\)/);
  });

  test('a settled clone whose branch tracks origin shows that ref', async () => {
    const ctx = setupContext({
      pinned: 'octocat', guard: 'on', pinIntact: true,
      upstream: { supported: true, enabled: true, branch: 'main', tracked: 'origin/main' },
    });
    const { outcome, screen } = await play(ctx, [[esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /upstream {4}origin\/main/);
    assert.doesNotMatch(screen, /set on the first push/);
  });

  test('Use another account opens the account question, and Back returns', async () => {
    const ctx = setupContext({ pinned: 'octocat', guard: 'on', pinIntact: true });
    const { outcome, screen } = await play(ctx, [[down, enter], [down, down, enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.equal(screen.split('This clone is already set up').length - 1, 2, screen);
    assert.match(screen, /Use another account \(choose a different account for this clone\)/);
    assert.match(screen, /Which account should this clone belong to/);
    assert.doesNotMatch(screen, /How should setup work/);
    assert.match(screen, /← Back/);
  });

  test('Sign in to gh, when gh acts as someone else, reviews that one step', async () => {
    const gh = ok({ accounts: [{ login: 'octo-work', active: true }], active: 'octo-work' });
    const ctx = setupContext({ gh, pinned: 'octocat', guard: 'on', pinIntact: true });
    const { outcome, screen } = await play(ctx, [[down, down, enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const plain = screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.match(plain, /Sign in to gh as octocat/);
    assert.match(plain, /If you use gh here, choose "Sign in to gh as octocat" below\./);
    assert.doesNotMatch(screen, /later: repown use|--gh {3}\(/);
    assert.doesNotMatch(screen, /Sign in to gh as octocat too\?/);
    assert.doesNotMatch(screen.split('Run this step?')[0] ?? '', /How should setup work|Which account/);
    assert.match(plain, /1\. Pin this clone to octocat, and sign octocat in to gh \(opens your browser\)/);
    assert.match(plain, /repown use octocat --gh/);
    assert.doesNotMatch(plain, /2\./);
    assert.match(plain, /Run this step\?/);
  });

  test('Recommended on a pinned intact clone with auto-upstream unset lists only that step', async () => {
    const ctx = setupContext({
      pinned: 'octocat', guard: 'on', pinIntact: true,
      upstream: { supported: true, enabled: null, branch: 'main', tracked: null },
      stored: ok([]),
    });
    const { outcome, screen } = await play(ctx, [[enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const plain = screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.doesNotMatch(screen, /This clone is already set up/);
    assert.match(plain, /1\. Push branches without -u: the first push sets the upstream \(this clone only\)/);
    assert.match(plain, /git config --local push\.autoSetupRemote true/);
    assert.doesNotMatch(screen, /Pin this clone/);
    assert.doesNotMatch(plain, /2\./);
    assert.match(plain, /No stored credential for octocat yet: the first push signs in once \(your browser opens\)/);
  });

  test('Recommended does not ask gh when the clone is already pinned to that account', async () => {
    const gh = ok({ accounts: [{ login: 'octo-work', active: true }], active: 'octo-work' });
    const ctx = setupContext({ gh, pinned: 'octocat', pinIntact: true, guard: 'off' });
    const recommended = await play(ctx, [[enter], [enter], [esc]]);
    assert.equal(recommended.outcome.status, 'cancelled', recommended.screen);
    assert.doesNotMatch(recommended.screen, /Sign in to gh as octocat too\?/);
    assert.doesNotMatch(recommended.screen, /Also make this account gh's active account\?/);
    const plain = recommended.screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.equal(plain.split('If you use gh here:').length - 1, 1, recommended.screen);
    assert.match(plain, /If you use gh here: repown use octocat --gh \(signs octocat in to gh\)\./);
    assert.doesNotMatch(recommended.screen, /later: repown use|--gh {3}\(/);
    const stepped = await play(ctx, [[down, enter], [enter], [esc]]);
    assert.match(stepped.screen, /Sign in to gh as octocat too\?/);
  });

  test('S2 a new user on an organisation repository reads every hint and a numbered review', async () => {
    const ctx = setupContext({
      recorded: {}, owner: 'octo-org',
      addresses: ok(new Map([['a@example.invalid', 3], ['b@example.invalid', 1], ['c@example.invalid', 9]])),
      suggest: async () => ({ name: 'Octo Work', email: 'work@example.invalid' }),
    });
    const { outcome, screen } = await play(ctx, [[down, enter], [...typed('octo-work'), enter], [enter], [enter], [enter], [enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    for (const hint of ['the name you sign in with', 'anyone who can see the repository sees it', 'anyone who can see the repository can read it']) {
      const lines = linesWith(screen, hint);
      assert.ok(lines.length > 0, 'hint never shown: ' + hint + '\n' + screen);
      for (const line of lines) assert.match(line, /^│/, 'a hint drawn outside the gutter: ' + line);
    }
    assert.match(screen, /3 other people's email addresses are in this repository's commits/);
    for (const step of ['1. Record the account octo-work', '2. Let this clone push to octo-org', '3. Pin this clone to octo-work', '4. Turn on the push guard']) {
      assert.ok(screen.includes(step), 'missing review step: ' + step + '\n' + screen);
    }
    assert.match(screen, /Run these 4 steps\?/);
  });

  test('G1 an account gh does not know is offered a sign-in', async () => {
    const gh = ok({ accounts: [{ login: 'octo-work', active: true }], active: 'octo-work' });
    const { outcome, screen } = await play(setupContext({ gh }), [[down, enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const plain = screen.replace(/\n│\s*/g, ' ');
    assert.match(plain, /Sign in to gh as octocat too\?/);
    assert.match(plain, /gh is GitHub's command-line tool \(gh pr create\); git pushes don't need it\. Yes opens your browser to sign in, and gh then acts as octocat in every terminal/);
    assert.match(plain, /gh's active account is octo-work/);
  });

  test('S3 gh as the credential helper is explained in plain words', async () => {
    const ctx = setupContext({ fixLines: ['  global  credential.https://github.com.helper = !gh auth git-credential'] });
    const { outcome, screen } = await play(ctx, [[down, enter], [enter], [enter], [up, enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /gh answers git's sign-in requests with its active account only/);
    assert.match(screen, /Stop gh answering git's sign-in requests/);
  });

  test('S4 on Azure DevOps the review says who decides the push sign-in', async () => {
    const ctx = setupContext({ host: 'azdo', owner: 'octo-org', credentialPinned: false });
    const { outcome, screen } = await play(ctx, [[down, enter], [enter], [enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /repown pins the sign-in on GitHub only/);
    assert.doesNotMatch(screen, /not pinned by repown on this host/);
  });

  test('S5 a hook another tool owns comes with what to do about it', async () => {
    const { outcome, screen } = await play(setupContext({ guard: 'foreign' }), [[down, enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /another tool \(husky, for example\) owns/);
    assert.match(screen, /repown guard check/);
  });

  test('S6 a login already recorded says how to pick it', async () => {
    const { outcome, screen } = await play(setupContext(), [[down, enter], [down, enter], [...typed('OctoCat'), enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.ok(screen.includes('"octocat" is already recorded on this machine: use it by that name'), screen);
    assert.doesNotMatch(screen, /type < to go back and pick it/, 'the same words serve a flag, where there is no prompt');
  });

  test('S6 a login with a space is refused with the characters allowed', async () => {
    const { outcome, screen } = await play(setupContext(), [[down, enter], [down, enter], [...typed('octo cat'), enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /use letters, digits and \. _ @ - only/);
  });

  test('S7 the first question asked has no Back', async () => {
    const recorded = await play(setupContext(), [[esc]]);
    assert.match(recorded.screen, /How should setup work\?/);
    assert.doesNotMatch(recorded.screen, /← Back/);
    const fresh = await play(setupContext({ recorded: {} }), [[esc]]);
    assert.match(fresh.screen, /How should setup work\?/);
    assert.doesNotMatch(fresh.screen, /type < to go back/);
  });

  test('Recommended asks how setup should work, the account, and a foreign owner, then the review lists the rest', async () => {
    const gh = ok({
      accounts: [{ login: 'octocat', active: false }, { login: 'octo-work', active: true }],
      active: 'octo-work',
    });
    const ctx = setupContext({
      gh, owner: 'octo-org', guard: 'off',
      upstream: { supported: true, enabled: null, branch: 'main', tracked: null },
    });
    const { outcome, screen } = await play(ctx, [[down], [up, enter], [enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const opening = screen.split('Which account should this clone belong to?')[0] ?? '';
    assert.match(opening, /How should setup work\?/);
    assert.doesNotMatch(opening, /← Back/);
    assert.ok(marked(opening, 'Recommended'), opening);
    const plain = screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.match(plain, /asks only what it must, fills in the rest, and shows every step before running/);
    assert.match(plain, /asks every question, and explains each change before making it/);
    assert.match(plain, /This repository belongs to "octo-org"\. Let this clone push to it\?/);
    assert.doesNotMatch(screen, /Turn on the push guard\?/);
    assert.doesNotMatch(screen, /Push branches without -u\?/);
    assert.doesNotMatch(screen, /Also make this account gh's active account\?/);
    assert.match(screen, /Let this clone push to octo-org's repositories/);
    assert.match(screen, /make it gh's active account/);
    assert.match(screen, /Turn on the push guard: each push is checked first/);
    assert.match(screen.replace(/│/g, ' ').replace(/\s+/g, ' '), /Push branches without -u: the first push sets the upstream \(this clone only\)/);
    assert.match(screen, /git config --local push\.autoSetupRemote true/);
  });

  test('S8 Change an answer can return to the review', async () => {
    const ctx = setupContext({ owner: 'octo-org' });
    const { outcome, screen } = await play(ctx, [[down, enter], [enter], [enter], [enter], [down, down, enter], [up, enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /← Back to the review/);
    assert.ok(screen.split('Review: nothing has changed yet').length > 2, 'the review is shown again\n' + screen);
  });

  test('S9 a new GitHub account without a profile gets an example address', async () => {
    const ctx = setupContext({ recorded: {}, owner: null });
    const { outcome, screen } = await play(ctx, [[down, enter], [...typed('octocat'), enter], [enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen.replace(/\n│  /g, ' '), /github\.com\/settings\/emails, like 1234\+octocat@users\.noreply\.github\.com/);
  });

  test('S10 moving a clone to another account says what changes', async () => {
    const ctx = setupContext({ pinned: 'octo-work', recorded: twoAccounts, addresses: err('git log failed') });
    const { outcome, screen } = await play(ctx, [[down, enter], [up, enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /This clone moves from octo-work to octocat/);
    assert.match(screen, /commits could not be read/);
  });

  test('S11 the hosts are named so a newcomer can tell them apart', async () => {
    const { outcome, screen } = await play(setupContext({ recorded: {} }), [[down, enter], [...typed('octocat'), enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /another host \(GitLab, Bitbucket, self-hosted\)/);
    assert.doesNotMatch(screen, /this host/);
  });

  test('S12 in a narrow window every line fits, and hints stay in the gutter', async () => {
    const ctx = setupContext({ pinned: 'octocat', guard: 'on', pinIntact: true });
    const keys = [[down, enter], [down, enter], [...typed('octo-work'), enter], [enter], [enter], [...typed('octo-work@example.invalid'), enter], [down, enter], [esc]];
    const { outcome, screen } = await play(ctx, keys, { columns: 60 });
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /This clone moves from octocat to octo-work/);
    // A text answer is redrawn at each key press, with a cursor (█) the window never keeps.
    const wide = screen.split('\n').filter((line) => line.length > 60 && !line.includes('█'));
    assert.deepEqual(wide, [], 'lines wider than the window:\n' + wide.join('\n'));
    // Each hint line as setup wrapped it: clack wraps a question again if it's too wide.
    const hint = setupFlow(ctx).steps.find((step) => step.id === 'allowOwner')!.hint;
    if (typeof hint !== 'string') throw new Error('allowOwner hint');
    for (const line of wrap(hint, textWidth(60, 13))) assert.ok(screen.includes('│  ' + line + '\n'), 'hint line rewrapped: ' + line + '\n' + screen);
  });

  test('S13 Back says where it goes, since ↑ from the first choice lands on it', async () => {
    const { outcome, screen } = await play(setupContext(), [[down, enter], [enter], [up], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /← Back \(to the previous question\)/);
  });

  test('D1 nothing recorded, and the owner is a user: that owner is listed and preselected', async () => {
    const ctx = setupContext({
      recorded: {}, owner: 'octocat', ownerIsUser: true, detected: detectedPair,
      suggest: async () => ({ name: 'Octo Cat', email: 'octocat@example.invalid' }),
    });
    const { outcome, screen } = await play(ctx, [[down, enter], [enter], [enter], [enter], [enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const first = screen.slice(0, screen.indexOf('Where is this account hosted?'));
    assert.match(first, /right now this clone isn't pinned to any account/);
    assert.ok(marked(first, 'octocat'), first);
    assert.ok(!marked(first, 'octo-work'), first);
    assert.ok(!marked(first, 'a new account'), first);
    const ownerAt = first.indexOf('octocat (owns this repository)');
    const workAt = first.indexOf('octo-work');
    const freshAt = first.indexOf('a new account');
    assert.ok(ownerAt >= 0 && workAt > ownerAt && freshAt > workAt, first);
    assert.match(screen, /Your name, as your commits show it/);
    assert.doesNotMatch(screen, /The account's user name/);
    assert.match(screen, /Record the account octocat/);
    assert.match(screen, /repown accounts add octocat/);
    assert.match(screen, /repown use octocat/);
    assert.doesNotMatch(screen, /repown (?:accounts add|use) \+/);
    assert.doesNotMatch(screen, /(?:Record the account|Pin this clone to) \+octocat/);
  });

  test('D2 an organisation owner is left out, and a gh account is not preselected', async () => {
    const ctx = setupContext({
      recorded: {}, owner: 'octo-org', ownerIsUser: false,
      detected: [{ login: 'octo-work', from: ['signed in to gh'] }],
    });
    const { outcome, screen } = await play(ctx, [[down, enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /octo-work/);
    assert.doesNotMatch(screen, /octo-org/);
    assert.ok(marked(screen, 'a new account'), screen);
    assert.ok(!marked(screen, 'octo-work'), screen);
  });

  test('D3 an owner of unknown kind may be an organisation, and is not preselected', async () => {
    const ctx = setupContext({
      recorded: {}, owner: 'octocat', ownerIsUser: null,
      detected: [{ login: 'octocat', from: ['owns this repository'] }],
    });
    const { outcome, screen } = await play(ctx, [[down, enter], [up], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const account = screen.slice(screen.indexOf('Which account should this clone belong to?'));
    const opened = account.split('↑/↓ to navigate')[0] ?? '';
    assert.ok(marked(opened, 'a new account'), opened);
    assert.ok(!marked(opened, 'octocat'), opened);
    assert.match(screen, /octocat \(owns this repository; may be an organisation\)/);
  });

  test('D9 Back from the next question keeps the detected account selected', async () => {
    const ctx = setupContext({ recorded: {}, owner: 'octocat', ownerIsUser: true, detected: detectedPair });
    const { outcome, screen } = await play(ctx, [[down, enter], [down, enter], [up, enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const restored = screen.split('Where is this account hosted?').at(-1) ?? '';
    assert.ok(marked(restored, 'octo-work'), restored);
    assert.ok(!marked(restored, 'octocat'), restored);
  });

  test('D7 a new account shows the machine default, and the typed value stays the profile suggestion', async () => {
    const ctx = setupContext({
      recorded: {}, owner: 'octocat', ownerIsUser: true,
      detected: [{ login: 'octocat', from: ['owns this repository'] }],
      machineIdentity: { name: 'Octo Work', email: 'octo-work@example.invalid' },
      suggest: async () => ({ name: 'Octo Cat', email: 'octocat@example.invalid' }),
    });
    const { outcome, screen } = await play(ctx, [[down, enter], [enter], [enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const flat = screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.match(flat, /your default git name here is Octo Work: use it only if this account does too/);
    assert.match(flat, /your default git address here is octo-work@example\.invalid: use it only if this account does too/);
    assert.doesNotMatch(flat, /type it|Octo Work </);
    assert.match(screen, /Octo Cat█/);
    assert.match(screen, /octocat@example\.invalid█/);
    assert.doesNotMatch(screen, /Octo Work█/);
    assert.doesNotMatch(screen, /octo-work@example\.invalid█/);
  });

  test('S16 step by step shows what each step changes, then Yes / Skip / Stop', async () => {
    const ctx = setupContext({
      owner: 'octo-org',
      hookPath: '/work/project/.git/hooks/pre-push',
      upstream: { supported: true, enabled: null, branch: 'main', tracked: null },
    });
    // Step by step, accept the account and the three clone questions, Run, Yes, Yes, then Stop.
    const keys = [[down, enter], [enter], [enter], [enter], [enter], [enter], [enter], [enter], [down, down, enter]];
    const { outcome, screen } = await play(ctx, keys);
    assert.equal(outcome.status, 'run', screen);
    const plain = screen.replace(/\n│\s*/g, ' ');
    assert.match(plain, /repown\.allowOwner \+= octo-org/);
    assert.match(plain, /Let this clone push to octo-org's repositories/);
    assert.match(plain, /\$ git config --local --add repown\.allowOwner octo-org/);
    assert.match(plain, /user\.name = Octo Cat/);
    assert.match(plain, /user\.email = octocat@example\.invalid/);
    assert.match(plain, /user\.useConfigOnly = true/);
    assert.match(plain, /repown\.account = octocat/);
    assert.match(plain, /credential\.https:\/\/github\.com\.username = octocat/);
    assert.match(plain, /Pin this clone to octocat: its commit name, email and push sign-in/);
    assert.match(plain, /\$ repown use octocat/);
    assert.match(plain, /pre-push hook: \/work\/project\/\.git\/hooks\/pre-push runs repown guard check/);
    assert.match(screen, /Run this step\?/);
    assert.match(screen, /Yes/);
    assert.match(screen, /Skip/);
    assert.match(screen, /Stop/);
    assert.doesNotMatch(plain, /push\.autoSetupRemote = true/);
  });

  test('pushing a branch without an upstream is one question, default Yes, and a review step', async () => {
    const ctx = setupContext({ upstream: { supported: true, enabled: null, branch: 'main', tracked: null } });
    const { outcome, screen } = await play(ctx, [[down, enter], [enter], [enter], [enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    const plain = screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.ok(screen.indexOf('Turn on the push guard?') < screen.indexOf('Push branches without -u?'), screen);
    assert.match(plain, /Push branches without -u\?/);
    assert.match(plain, /sets push\.autoSetupRemote in this clone only, so the first push of a branch without an upstream creates it on origin; the guard still checks it/);
    assert.match(plain, /Push branches without -u: the first push sets the upstream \(this clone only\)/);
    assert.match(plain, /git config --local push\.autoSetupRemote true/);
  });

  test('commits by another address: Recommended asks to re-author them, default No; Yes adds the last step', async () => {
    const theirs = { authorEmail: 'old@example.invalid', committerEmail: 'old@example.invalid', parent: 'abc1234' };
    const ctx = setupContext({ unpushed: { branch: 'main', commits: ok([theirs]), unknown: null } });
    const declined = await play(ctx, [[enter], [enter], [enter], [esc]]);
    assert.equal(declined.outcome.status, 'cancelled', declined.screen);
    const plain = declined.screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.match(plain, /Re-author your unpushed commits by old@example\.invalid as octocat\?/);
    assert.match(plain, /only if you made them/);
    assert.doesNotMatch(plain, /repown reauthor/, 'No leaves it out of the review');
    const accepted = await play(ctx, [[enter], [enter], [KEY.up, enter], [esc]]);
    const shown = accepted.screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.match(shown, /Re-author your unpushed commits by other addresses as octocat/);
    assert.match(shown, /repown reauthor --yes/);
  });

  test('a settled clone with commits by another address offers Re-author them on its first screen', async () => {
    const theirs = { authorEmail: 'old@example.invalid', committerEmail: 'old@example.invalid', parent: 'abc1234' };
    const ctx = setupContext({ pinned: 'octocat', pinIntact: true, guard: 'on', unpushed: { branch: 'main', commits: ok([theirs]), unknown: null } });
    const { outcome, screen } = await play(ctx, [[esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /This clone is already set up/);
    assert.match(screen, /Re-author them as octocat/);
  });

  test('old git skips that question and the settled screen names git push -u', async () => {
    const ctx = setupContext({
      pinned: 'octocat', guard: 'on', pinIntact: true,
      upstream: { supported: false, enabled: null, branch: 'main', tracked: null },
    });
    const { outcome, screen } = await play(ctx, [[esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.match(screen, /This clone is already set up/);
    assert.doesNotMatch(screen, /How should setup work|Push branches without -u/);
    const plain = screen.replace(/│/g, ' ').replace(/\s+/g, ' ');
    assert.match(plain, /the first push of a branch without an upstream needs: git push -u origin main/);
    assert.doesNotMatch(plain, /upstream {4}set on the first push \(push\.autoSetupRemote\)/);
  });

  test('D11 a recorded owner is preselected over the account recorded first', async () => {
    const ctx = setupContext({
      recorded: {
        'octo-work': { name: 'Octo Work', email: 'octo-work@example.invalid', host: 'github' },
        octocat: { name: 'Octo Cat', email: 'octocat@example.invalid', host: 'github' },
      },
      owner: 'octocat',
    });
    const { outcome, screen } = await play(ctx, [[down, enter], [esc]]);
    assert.equal(outcome.status, 'cancelled', screen);
    assert.ok(marked(screen, 'octocat'), screen);
    assert.ok(!marked(screen, 'octo-work'), screen);
  });
});

describe('D7 on the plain prompter, at the default width', () => {
  test('the machine address is a warning, and no wrapped line tells you to type it', async () => {
    const ctx = setupContext({
      recorded: {}, owner: 'octocat', ownerIsUser: true,
      detected: [{ login: 'octocat', from: ['owns this repository'] }],
      machineIdentity: { name: 'Octo Work', email: 'octo-work@example.invalid' },
      suggest: async () => ({ name: 'Octo Cat', email: 'octocat@example.invalid' }),
    });
    const screen = await playPlain(ctx, '\n\n\n\n\n');
    const flat = screen.replace(/\s+/g, ' ');
    assert.match(flat, /your default git name here is Octo Work: use it only if this account does too/);
    assert.match(flat, /your default git address here is octo-work@example\.invalid: use it only if this account does too/);
    for (const line of screen.split('\n')) {
      assert.doesNotMatch(line, /(?:Octo Work|octo-work@example\.invalid)\)?\s+type it\s*$/);
    }
  });
});

const SUGGEST = async (): Promise<Suggestion> => ({ name: 'Octo Cat', email: 'octocat@example.invalid' });
/** No sign-ins to compare with, so the machine's real gh or Git Credential Manager accounts never leak in. */
const NOBODY = async (): Promise<null> => null;

describe('start screen, played with key presses', () => {
  test('F1: every Accounts and Clones line starts with the gutter', async () => {
    await withProjects(async (root) => {
      cloneAt(root, 'need');
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [[esc]], { patience: 20_000 });
      const lines = run.screen.split('\n').filter((line) => /Accounts|Clones/.test(line));
      assert.ok(lines.length > 0, run.screen);
      for (const line of lines) assert.match(line, /^│/, line);
    });
  });

  test('H22: the Default and Shell rows sit in the frame between Accounts and Clones (ADR-033)', async () => {
    await withProjects(async (root, box) => {
      cloneAt(root, 'need');
      box.writeGlobalConfig('[user]\n\temail = octo-work@example.invalid\n');
      process.env['GIT_AUTHOR_EMAIL'] = 'octocat@example.invalid';
      try {
        const run = await play((prompter) => runHome({ prompter, cwd: root }), [[esc]], { patience: 20_000 });
        const order = ['Accounts', 'Default', 'Shell', 'Clones'].map((label) => run.screen.indexOf(label + ' '));
        assert.deepEqual([...order].sort((a, b) => a - b), order, run.screen);
        assert.ok(order.every((at) => at >= 0), run.screen);
        const joined = run.screen.replace(/\n│ {13}/g, ' ');
        assert.match(joined, /^│ {2}Default {4}commits as octo-work@example\.invalid · not a recorded account$/m);
        assert.match(joined, /^│ {2}Shell {6}GIT_AUTHOR_EMAIL set: the guard refuses pushes while it is/m);
      } finally {
        delete process.env['GIT_AUTHOR_EMAIL'];
      }
    });
  });

  test('H30: under Default, a pointer to doctor when another recorded account owns a clone here (ADR-036)', async () => {
    await withProjects(async (root, box) => {
      mkdirSync(dirname(registryPath()), { recursive: true });
      writeFileSync(registryPath(), JSON.stringify({ accounts: {
        octocat: { name: 'Octo Cat', email: 'octocat@example.invalid' },
        'octo-work': { name: 'Octo Work', email: 'octo-work@example.invalid' },
      } }));
      box.writeGlobalConfig('[user]\n\temail = octo-work@example.invalid\n');
      const mine = cloneAt(root, 'need');
      execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/octocat/need.git'], { cwd: mine });
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [[esc]], { patience: 20_000 });
      const joined = run.screen.replace(/\n│ {13}/g, ' ');
      assert.match(joined, /^│ {2}Default {4}commits as octo-work@example\.invalid · octo-work's new clones owned by octocat may commit as it too: repown doctor checks$/m, run.screen);
    });
  });

  // The command's own confirm reads the real terminal, which no test has: without one it shows
  // what it would write, stops and asks for --yes, and that run counts as much as an answered one.
  test('N13: Make new clones commit as their owner hands over to repown new-clones on, then the screen reopens (ADR-037)', async () => {
    await withProjects(async (root, box) => {
      const home = join(box.dir, '..', 'home');
      mkdirSync(home);
      const restore = ownHome(home);
      try {
        mkdirSync(dirname(registryPath()), { recursive: true });
        writeFileSync(registryPath(), JSON.stringify({ accounts: {
          octocat: { name: 'Octo Cat', email: 'octocat@example.invalid' },
          'octo-work': { name: 'Octo Work', email: 'octo-work@example.invalid' },
        } }));
        box.writeGlobalConfig('[user]\n\temail = octo-work@example.invalid\n');
        const mine = cloneAt(root, 'need');
        execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/octocat/need.git'], { cwd: mine });
        // Menu: Set up a clone found here, Set up the clones your accounts own, Make new clones commit as their owner, ...
        const run = await play((prompter) => runHome({ prompter, cwd: root }), [[down, down, enter], [esc]], { patience: 60_000 });
        assert.match(run.screen, /○ Make new clones commit as their owner/);
        assert.match(run.screen, /└ {2}\$ repown new-clones on/, run.screen);
        assert.match(run.stderr, /FAIL {2}new-clones this changes your global git config, so it needs confirmation\./, run.stderr);
        assert.equal(run.screen.split('repown · not a clone:').length, 3, 'the screen opened again:\n' + run.screen);
        assert.equal(existsSync(join(home, '.gitconfig-octocat')), false, 'nothing is written without a yes');
      } finally {
        restore();
      }
    });
  });

  // Two real setups: slow under the full suite's load on Windows, so the wait is long.
  test('H25: Set up the clones your accounts own: Back runs nothing; the run pins each, leaves the rest, and the screen reopens (ADR-034)', { timeout: 400_000 }, async () => {
    await withProjects(async (root) => {
      mkdirSync(dirname(registryPath()), { recursive: true });
      writeFileSync(registryPath(), '{"accounts":{"octocat":{"name":"Octo Cat","email":"octocat@example.invalid"}}}\n');
      const mine = ['alpha', 'beta'].map((name) => {
        const dir = cloneAt(root, name);
        execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/octocat/' + name + '.git'], { cwd: dir });
        return dir;
      });
      const theirs = cloneAt(root, 'theirs');
      execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/octo-org/theirs.git'], { cwd: theirs });
      // Another tool's pre-push hook: setup --guard refuses there, writing nothing, and the batch goes on.
      const hooked = cloneAt(root, 'gamma');
      execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/octocat/gamma.git'], { cwd: hooked });
      writeFileSync(join(hooked, '.git', 'hooks', 'pre-push'), '#!/bin/sh\n# another tool\nexit 0\n');
      // Menu: Set up a clone found here, Set up the clones your accounts own, Record, Remove, Check, Help, Quit.
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [
        [down, enter], [enter], [down, enter], [down, enter], [up, enter],
      ], { patience: 300_000 });
      assert.equal(run.result, 0, run.screen + run.stderr);
      const joined = run.screen.replace(/\n│ {2}/g, ' ');
      assert.match(joined, /These clones will be set up as their owner: the pin, the push guard on, and \(where git supports it\) new branches pushed without -u\./);
      assert.match(run.screen, /octocat \(3\)/);
      assert.match(joined, /Not included: 1 owned by someone else, on another host, or by no account repown can read\./);
      assert.match(run.stderr, /set up 2 of 3 clones; 1 failed$/m);
      assert.match(run.stderr, /gamma: setup exited 1 \(above\): run repown in it/);
      assert.match(run.stderr, /the sign-in was not checked online/);
      for (const dir of mine) {
        assert.equal(execFileSync('git', ['config', '--local', 'repown.account'], { cwd: dir, encoding: 'utf8' }).trim(), 'octocat');
        assert.ok(existsSync(join(dir, '.git', 'hooks', 'pre-push')), dir);
      }
      assert.throws(() => execFileSync('git', ['config', '--local', 'repown.account'], { cwd: theirs, stdio: 'pipe' }), 'the clone someone else owns is left alone');
      const frames = run.screen.split('repown · not a clone:');
      assert.equal(frames.length, 3, run.screen);
      const again = frames[2]!.replace(/\s*\n│\s+/g, ' ');
      assert.match(again, /Clones {5}4 below this folder: 2 set up 1 to set up: owned by your accounts 1 other: owned by no recorded account/);
      assert.match(again, /○ Set up the clones your accounts own/, 'the one that failed is still offered');
    });
  });

  test('F2: no empty line between the summary and What next?', async () => {
    await withProjects(async (root) => {
      cloneAt(root, 'need');
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [[esc]], { patience: 20_000 });
      const start = run.screen.indexOf('Clones');
      const end = run.screen.indexOf('What next?');
      assert.ok(start >= 0 && end > start, run.screen);
      const empty = run.screen.slice(start, end).split('\n')
        .filter((line) => line.replace(/\s+$/, '') === '');
      assert.deepEqual(empty, [], run.screen);
    });
  });

  test('H11: picking a clone prints the setup command and reaches setup\'s first screen', async () => {
    await withProjects(async (root) => {
      cloneAt(root, 'need');
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [[enter], [enter], [esc]], { patience: 30_000 });
      assert.equal(run.result, 130, run.screen + run.stderr);
      assert.match(run.screen, /└ {2}\$ repown setup --cwd /);
      assert.match(run.screen, /need/);
      const commandAt = run.screen.search(/└ {2}\$ repown setup --cwd /);
      const setupAt = run.screen.search(/┌ {2}repown setup\b/);
      assert.ok(commandAt >= 0 && setupAt > commandAt, run.screen);
      assert.match(run.screen, /How should setup work\?/);
    });
  });

  test('H12: Back from the clone list returns to the menu', async () => {
    await withProjects(async (root) => {
      cloneAt(root, 'need');
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [[enter], [down, enter], [esc]], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen);
      assert.match(run.screen, /Which clone\?/);
      assert.match(run.screen, /← Back/);
      const afterList = run.screen.split('Which clone?').pop() ?? '';
      assert.match(afterList, /What next\?/, run.screen);
      assert.doesNotMatch(run.screen, /How should setup work/);
    });
  });

  test('H29: the clone list offers the clone a recorded account owns first, naming the account (ADR-035)', async () => {
    await withProjects(async (root) => {
      mkdirSync(dirname(registryPath()), { recursive: true });
      writeFileSync(registryPath(), '{"accounts":{"octocat":{"name":"Octo Cat","email":"octocat@example.invalid"}}}\n');
      cloneAt(root, 'alpha');
      const mine = cloneAt(root, 'zeta');
      execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/octocat/zeta.git'], { cwd: mine });
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [[enter], [esc]], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen);
      const list = run.screen.split('Which clone?')[1] ?? '';
      assert.match(list, /● zeta \(not set up · octocat's\)/, run.screen);
      assert.ok(list.indexOf('zeta') < list.indexOf('alpha'), run.screen);
    });
  });

  test('H13: Show help prints the top help and exits 0', async () => {
    await withProjects(async (root) => {
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [[down, down, enter]], { patience: 20_000 });
      assert.equal(run.result, 0, run.screen + run.stdout);
      assert.match(run.screen, /└ {2}\$ repown --help/);
      assert.match(run.stdout, /repown <command>/);
      assert.match(run.stdout, /setup\s+guided setup/);
    });
  });

  test('Back from the login question returns to the menu', async () => {
    await withProjects(async (root) => {
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [
        [enter], [...typed('<'), enter], [esc],
      ], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen);
      const afterLogin = run.screen.split('The account\'s user name').at(-1) ?? '';
      assert.match(afterLogin, /What next\?/, run.screen);
    });
  });

  test('a login starting with a dash reaches accounts add as the account', async () => {
    await withProjects(async (root) => {
      const run = await play((prompter) => runHome({ prompter, cwd: root, suggest: SUGGEST, signedIn: NOBODY }), [
        [enter], [...typed('-h'), enter], [enter], [enter], [enter], [up, enter],
      ], { patience: 20_000 });
      assert.match(run.screen, /\$ repown accounts add --name "Octo Cat" --email octocat@example\.invalid "--" -h/, run.screen + run.stderr);
      assert.equal(run.result, 0, run.stderr);
      assert.match(readFileSync(registryPath(), 'utf8'), /"-h"/);
    });
  });

  test('H15: Record an account asks login, host, name and email in the frame, then runs accounts add with them all', async () => {
    await withProjects(async (root) => {
      const run = await play((prompter) => runHome({ prompter, cwd: root, suggest: SUGGEST, signedIn: NOBODY }), [
        [enter], [...typed('octocat'), enter], [enter], [enter], [enter], [up, enter],
      ], { patience: 20_000 });
      assert.equal(run.result, 0, run.screen + run.stderr);
      const frames = run.screen.split('repown · not a clone:');
      assert.equal(frames.length, 3, 'a second frame opens after the command: ' + run.screen);
      assert.match(frames[2]!, /Accounts {3}1 recorded: octocat/, 'its summary is read again');
      assert.match(frames[2]!, /What next\?[\s\S]*Quit/);
      for (const question of ["The account's user name", 'Where is this account hosted?', 'Your name, as your commits show it', 'Your email, as your commits show it']) {
        assert.ok(run.screen.includes(question), question + '\n' + run.screen);
      }
      assert.match(run.screen, /└ {2}\$ repown accounts add octocat --name "Octo Cat" --email octocat@example\.invalid/);
      assert.doesNotMatch(run.stderr, /Commit name|Commit email/, 'no prompt is left for accounts add');
      assert.doesNotMatch(run.stderr, /WARN\s+accounts/, 'what the questions said is not warned again (WIZ-10)');
      assert.match(run.stdout, /OK\s+accounts\s+octocat {2}Octo Cat <octocat@example\.invalid>/);
      assert.match(readFileSync(registryPath(), 'utf8'), /"octocat"/);
    });
  });

  test('H16: a login github.com has no account for is named on the name question; Back reaches the login again', async () => {
    await withProjects(async (root) => {
      const missing = async (): Promise<Suggestion> => ({ problem: 'github.com has no account named octocatt: check the spelling' });
      const run = await play((prompter) => runHome({ prompter, cwd: root, suggest: missing, signedIn: NOBODY }), [
        // The name starts as the login, so it is cleared before `<`.
        [enter], [...typed('octocatt'), enter], [enter], [...Array<string>(8).fill(KEY.backspace), '<', enter], [up, enter], [esc],
      ], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen);
      const host = run.screen.search(/Where is this account hosted\?/);
      const name = run.screen.search(/Your name, as your commits show it/);
      assert.ok(host >= 0 && name > host, run.screen);
      assert.doesNotMatch(run.screen.slice(host, name), /has no account named/, 'not a line above the name question');
      assert.match(run.screen.slice(name), /^Your name, as your commits show it\n(?:│[^\n]*\n)*?│ {2}github\.com has no account named octocatt: check the spelling/,
        'the sentence is in the name question\'s own block, under its hint');
      const afterName = run.screen.slice(name);
      assert.match(afterName, /The account's user name[^\n]*\n(?:│[^\n]*\n)*│ {2}octocatt/,
        'Back from the name, then from the host, is the login question, still holding the login');
      assert.equal(existsSync(registryPath()), false, 'nothing recorded');
    });
  });

  test('H18: after Check this machine the menu comes back; Quit then exits 0, Esc 130', async () => {
    await withProjects(async (root) => {
      const quit = await play((prompter) => runHome({ prompter, cwd: root }), [[down, enter], [up, enter]], { patience: 30_000 });
      assert.equal(quit.result, 0, quit.screen + quit.stderr);
      assert.match(quit.screen, /└ {2}\$ repown doctor/);
      const after = quit.screen.split('$ repown doctor').at(-1) ?? '';
      assert.match(after, /repown · not a clone:[\s\S]*What next\?/, quit.screen);
      assert.match(after, /└ {2}Quit/);
      const cancelled = await play((prompter) => runHome({ prompter, cwd: root }), [[down, enter], [esc]], { patience: 30_000 });
      assert.equal(cancelled.result, 130, cancelled.screen);
    });
  });

  test('H20: a login this machine isn\'t signed in as is named on the name question', async () => {
    await withProjects(async (root) => {
      const run = await play((prompter) => runHome({ prompter, cwd: root, suggest: SUGGEST, signedIn: async () => ['octo-work'] }), [
        [enter], [...typed('octocat'), enter], [enter], [esc],
      ], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen);
      const name = run.screen.search(/Your name, as your commits show it/);
      assert.ok(name >= 0, run.screen);
      assert.match(run.screen.slice(name).replace(/\n│ {2}/g, ' '),
        /signed in as octo-work, not octocat: if octocat isn't your account, go back; otherwise the first push asks you to sign in as it/);
      assert.equal(existsSync(registryPath()), false, 'nothing recorded');
    });
  });

  test('H21: Remove an account asks which, then to confirm, runs accounts remove, and the menu comes back one fewer', async () => {
    await withProjects(async (root) => {
      const two = '{"accounts":{"octocat":{"name":"Octo Cat","email":"octocat@example.invalid"},' +
        '"octo-work":{"name":"Octo Work","email":"octo-work@example.invalid"}}}\n';
      mkdirSync(dirname(registryPath()), { recursive: true });
      writeFileSync(registryPath(), two);
      // Menu: Record, Remove, Check, Help, Quit. Accounts: octo-work, octocat, Back. Confirm: Back, Remove.
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [
        [down, enter], [down, enter], [down, enter], [up, enter],
      ], { patience: 20_000 });
      assert.equal(run.result, 0, run.screen + run.stderr);
      assert.match(run.screen, /Which account\?/);
      assert.match(run.screen, /Octo Cat <octocat@example\.invalid>/);
      assert.match(run.screen.replace(/\n│ {2}/g, ' '), /clones pinned to octocat keep their settings and the push guard; repown use octocat needs it recorded again/);
      assert.match(run.screen, /└ {2}\$ repown accounts remove octocat/);
      assert.match(run.stdout, /OK\s+accounts\s+removed octocat/);
      const frames = run.screen.split('repown · not a clone:');
      assert.equal(frames.length, 3, run.screen);
      assert.match(frames[2]!, /Accounts {3}1 recorded: octo-work/);
      assert.doesNotMatch(readFileSync(registryPath(), 'utf8'), /"octocat"/);
    });
  });

  test('H21b: Back from the account list and from the confirm returns to the menu; Esc then exits 130 with nothing removed', async () => {
    await withProjects(async (root) => {
      const one = '{"accounts":{"octocat":{"name":"Octo Cat","email":"octocat@example.invalid"}}}\n';
      mkdirSync(dirname(registryPath()), { recursive: true });
      writeFileSync(registryPath(), one);
      const run = await play((prompter) => runHome({ prompter, cwd: root }), [
        [down, enter], [down, enter], [down, enter], [enter], [enter], [esc],
      ], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen);
      assert.match(run.screen, /Remove octocat from this machine\?\n│ {2}● ← Back/, 'the confirm starts on Back');
      assert.equal((run.screen.match(/Which account\?/g) ?? []).length >= 2, true, run.screen);
      assert.doesNotMatch(run.screen, /\$ repown accounts remove/);
      assert.equal(readFileSync(registryPath(), 'utf8'), one);
    });
  });

  test('H22: Record an account on an account list it can\'t save says why, asks nothing, and the menu comes back', async () => {
    await withProjects(async (root) => {
      mkdirSync(dirname(registryPath()), { recursive: true });
      for (const [body, reason] of [['{', /is not valid JSON/], ['{"accounts":{"broken":{"name":1}}}\n', /has entries repown cannot read \(broken\)/]] as const) {
        writeFileSync(registryPath(), body);
        const run = await play((prompter) => runHome({ prompter, cwd: root, suggest: SUGGEST, signedIn: NOBODY }), [[enter], [esc]], { patience: 20_000 });
        assert.equal(run.result, 130, run.screen);
        const flat = run.screen.replace(/\n│ {2}/g, ' ');
        assert.match(flat, reason, run.screen);
        assert.match(flat, /Nothing was asked/);
        assert.doesNotMatch(run.screen, /The account's user name/, 'no question before the list can be saved');
        assert.equal((run.screen.match(/What next\?/g) ?? []).length >= 2, true, 'the menu comes back');
        assert.equal(readFileSync(registryPath(), 'utf8'), body, 'nothing was written');
      }
    });
  });

  test('H17: a login already recorded, in any case, is refused with the words setup uses', async () => {
    await withProjects(async (root) => {
      mkdirSync(dirname(registryPath()), { recursive: true });
      writeFileSync(registryPath(), '{"accounts":{"octocat":{"name":"Octo Cat","email":"octocat@example.invalid"}}}\n');
      const run = await play((prompter) => runHome({ prompter, cwd: root, suggest: SUGGEST, signedIn: NOBODY }), [
        [enter], [...typed('OctoCat'), enter], [esc],
      ], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen);
      assert.match(run.screen, /"octocat" is already recorded on this machine: use it by that name/);
    });
  });

  test('F7: the plain prompter indents the summary two spaces', async () => {
    await withProjects(async (root) => {
      cloneAt(root, 'need');
      const input = new PassThrough();
      const output = new PassThrough();
      let screen = '';
      output.on('data', (chunk: Buffer) => { screen += chunk.toString(); });
      input.end();
      const prompter = plainPrompter({ input, output });
      await runHome({ prompter, cwd: root });
      assert.match(screen, /^ {2}Accounts {3}/m);
      assert.match(screen, /^ {2}Clones {5}/m);
    });
  });

  test('H14: Quit and Esc leave global config, local config and the registry byte-identical', async () => {
    await withProjects(async (root, box) => {
      const registry = registryPath();
      mkdirSync(dirname(registry), { recursive: true });
      writeFileSync(registry, '{"accounts":{"octocat":{"name":"Octo Cat","email":"octocat@example.invalid"}}}\n');
      const paths = [box.globalConfig, join(box.dir, '.git', 'config'), registry];
      const before = paths.map(bytes);
      const quit = await play((prompter) => runHome({ prompter, cwd: root }), [[down, down, down, enter]], { patience: 20_000 });
      assert.equal(quit.result, 0, quit.screen);
      assert.deepEqual(paths.map(bytes), before);
      const cancelled = await play((prompter) => runHome({ prompter, cwd: root }), [[esc]], { patience: 20_000 });
      assert.equal(cancelled.result, 130, cancelled.screen);
      assert.deepEqual(paths.map(bytes), before);
    });
  });
});

describe('setup lead inside a clone', () => {
  test('F5: an unpinned clone draws the not-set-up line inside setup\'s frame', async () => {
    await withClone(async (box) => {
      unpinClone(box);
      const run = await play(leadSetup(box, SETUP_NOTE), [[esc]], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen + run.stderr);
      assertLeadInside(run.screen, 'isn\'t set up yet');
      assert.doesNotMatch(run.stderr, /isn't set up yet/);
    });
  });

  test('F6: a pinned clone draws the check-this-clone line inside setup\'s frame', async () => {
    await withClone(async (box) => {
      pinClone(box);
      const run = await play(leadSetup(box, PINNED_NOTE), [[esc]], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen + run.stderr);
      assertLeadInside(run.screen, 'Starting setup to check this clone');
      assert.doesNotMatch(run.stderr, /Starting setup to check this clone/);
    });
  });

  test('F8: typed setup draws neither lead', async () => {
    await withClone(async (box) => {
      unpinClone(box);
      const run = await play(leadSetup(box), [[esc]], { patience: 20_000 });
      assert.equal(run.result, 130, run.screen + run.stderr);
      assert.match(run.screen, /┌ {2}repown setup/);
      assert.doesNotMatch(run.screen, /isn't set up yet/);
      assert.doesNotMatch(run.screen, /Starting setup to check this clone/);
    });
  });
});

function leadSetup(box: Sandbox, lead?: string): (prompter: Prompter) => Promise<number> {
  const deps = lead === undefined ? { interactive: true } : { interactive: true, lead };
  return (prompter) => runSetup({ positional: [], flags: new Map([['cwd', box.dir]]) }, { ...deps, prompter });
}

function assertLeadInside(screen: string, phrase: string): void {
  const introAt = screen.search(/┌ {2}repown setup/);
  const leadAt = screen.indexOf(phrase);
  const readingAt = screen.indexOf('Reading this clone');
  assert.ok(introAt >= 0 && leadAt > introAt && readingAt > leadAt, screen);
  const lines = screen.split('\n').filter((line) => line.includes(phrase));
  assert.ok(lines.length > 0, screen);
  for (const line of lines) assert.match(line, /^│/, line);
}

async function withClone(run: (box: Sandbox) => Promise<void>): Promise<void> {
  const box = sandbox();
  const saved = process.env['PATH'];
  process.env['PATH'] = pathWithoutGh(saved ?? '');
  try {
    await run(box);
  } finally {
    restorePath(saved);
    box.dispose();
  }
}

function restorePath(saved: string | undefined): void {
  if (saved === undefined) delete process.env['PATH'];
  else process.env['PATH'] = saved;
}

function unpinClone(box: Sandbox): void {
  box.git('config', '--local', '--unset', 'user.name');
  box.git('config', '--local', '--unset', 'user.email');
}

function pinClone(box: Sandbox): void {
  box.git('remote', 'add', 'origin', 'https://github.com/octocat/project.git');
  box.git('config', '--local', 'user.name', 'Octo Cat');
  box.git('config', '--local', 'user.email', 'octocat@example.invalid');
  box.git('config', '--local', 'credential.https://github.com.username', 'octocat');
}

async function withProjects(run: (root: string, box: Sandbox) => Promise<void>): Promise<void> {
  const box = sandbox();
  const root = join(box.dir, '..', 'projects');
  mkdirSync(root);
  const saved = process.env['GIT_CEILING_DIRECTORIES'];
  process.env['GIT_CEILING_DIRECTORIES'] = join(box.dir, '..');
  try {
    await run(root, box);
  } finally {
    if (saved === undefined) delete process.env['GIT_CEILING_DIRECTORIES'];
    else process.env['GIT_CEILING_DIRECTORIES'] = saved;
    box.dispose();
  }
}

function cloneAt(parent: string, name: string): string {
  const dir = join(parent, name);
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  return dir;
}

function bytes(path: string): Buffer | null {
  return existsSync(path) ? readFileSync(path) : null;
}

/** Columns unset: the plain prompter wraps as it does in an 80-column window. */
async function playPlain(ctx: SetupContext, lines: string): Promise<string> {
  const input = new PassThrough();
  const output = new PassThrough();
  let screen = '';
  output.on('data', (chunk: Buffer) => { screen += chunk.toString(); });
  input.write(lines);
  input.end();
  const prompter = plainPrompter({ input, output });
  try {
    await wizard(setupFlow(ctx), ctx, {}, prompter);
  } finally {
    prompter.close();
  }
  return screen;
}

const detectedPair = [
  { login: 'octocat', from: ['owns this repository'] },
  { login: 'octo-work', from: ['signed in to gh', 'stored in Git Credential Manager'] },
];

/** The active radio: clack's disc, or `>` where the terminal has no unicode. */
function marked(screen: string, label: string): boolean {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:\u25cf|>) ' + escaped).test(screen);
}
