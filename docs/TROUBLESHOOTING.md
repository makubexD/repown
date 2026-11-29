# Troubleshooting

Find what you see, word for word, then run the fix. Each row links the card in
[HOW-IT-WORKS.md](HOW-IT-WORKS.md) that explains it. Names in the examples (`octocat`,
`octo-work`, `octo-org`, `origin`, `main`) stand for yours.

> 🩺 **First, run these three.** `repown` opens setup in a clone and changes nothing until you
> confirm; `repown doctor` only reads; `repown doctor --online` asks the remote with a dry-run
> push that sends nothing.
>
> ```
> repown                    # in the clone: setup, or what is already set up
> repown doctor             # this machine: what answers git's sign-in requests
> repown doctor --online    # this clone: does the remote accept its sign-in? (a dry-run push)
> ```

**Contents:** [repown doctor](#repown-doctor) ·
[repown doctor --online](#repown-doctor---online) · [repown status](#repown-status) ·
[Setup's closing line](#setups-closing-line) · [A push the guard refused](#a-push-the-guard-refused) ·
[What git itself says](#what-git-itself-says) · [repown can't be found](#repown-cant-be-found) ·
[The helper on macOS and Linux](#the-helper-on-macos-and-linux)

## repown doctor

The closing line, on stderr after a blank line, and the rows above it
([card 1](HOW-IT-WORKS.md#1-set-up-the-machine)).

| You see | Why | Fix |
| --- | --- | --- |
| 🟢 `ready: each clone signs in as its own account through Git Credential Manager` | All set | nothing |
| 🟢 `ready · no accounts stored yet: the first push signs in once` (and `WARN store no accounts stored yet`) | GCM is the helper and holds no sign-in yet | nothing: the first push signs in once, or `repown doctor --online` offers the sign-in now (in a terminal) |
| 🔴 `1 problem: gh answers git's sign-in requests: run repown fix` (`FAIL helper gh is the credential helper for github.com.`) | `gh auth setup-git` made gh the helper; it serves only its active account | `repown fix` (`repown fix --dry-run` shows what it removes; `gh auth setup-git` undoes it) |
| 🟡 `unchecked: repown can't tell whether <helper> honours the per-clone pin` | Another helper (osxkeychain, libsecret, store…) serves github.com | [install GCM](#the-helper-on-macos-and-linux), then `git credential-manager configure` |
| 🟡 `unchecked: no credential helper serves github.com: git credential-manager configure` | No helper at all, so a push has nothing to sign in with | [install GCM](#the-helper-on-macos-and-linux), then `git credential-manager configure` |
| `user.email  <address>` under Machine default, and the advice `optional: to make a clone repown hasn't pinned refuse to commit instead: …` | Every clone repown hasn't pinned commits as this address | pin each clone you push from (`repown` in it). To make an unpinned clone refuse to commit instead, do what the advice says: remove the default `user.email`, then `git config --global user.useConfigOnly true` (repown prints it, never runs it; `useConfigOnly` alone changes nothing while an address is set) |
| Under New clones: `<login>  commit as <other>, not as <address>`, `fix: repown new-clones on <login>`, and the closing line's `· new <login> clones don't commit as <login>` | A fresh clone of that account's repository commits as the machine default until repown is run in it | `repown new-clones on <login>`: it shows what it will write, asks, and checks it worked ([card 1](HOW-IT-WORKS.md#1-set-up-the-machine)). Or run `repown` in each new clone before committing |
| `<login>  git could not be asked (…)` under New clones | git failed when asked who such a clone commits as | the row carries git's own reason, usually a config file it can't parse: fix that file (`git config --get user.email` in an empty folder repeats the error) |
| `repown can't change this: the default address is set for every git command …` | An address is set with `-c` or `GIT_CONFIG_*`, which outranks every file | remove that setting from your shell or the tool that sets it |
| `FAIL  new-clones <login>: … exists with other content (repown new-clones off <login> removes one repown wrote)` | `~/.gitconfig-<login>` is not what `on` would write now: yours, or repown's from before the account's name or address changed | `repown new-clones off <login>` if it is repown's, then `on` again; otherwise move it, or add the rule by hand: `repown new-clones on <login> --dry-run` shows every key |
| `FAIL  new-clones <login>: a rule for <url> already includes <file>` | You already have a rule for that account's URLs | nothing, if yours sets the right identity; otherwise remove yours, then run the command again |
| `FAIL  new-clones <login>: new clones still would not commit as <address> with the rule in place; what this run wrote has been removed` | Something outranks the rule, usually an address set for every command | find it (`git config --show-origin --get user.email` in an empty folder), remove it, and run the command again. Rules that were there before the run are left as they were |
| `kept    <file> (repown can't tell it wrote this file as it is now)` or `(still included by a rule in <file>)`, from `repown new-clones off` | The file was edited, or a rule in the file it names still points at it (one you keep in an included file, a rule set twice, or one written when your global config was another file) | nothing, if you want that rule; otherwise remove the rule from the file named, then delete the file |
| `FAIL  new-clones <login>: your git config changed since the preview; nothing was written for it: run the command again` | The plan shown is no longer what would be written | run it again. If two recorded accounts differ only by case, only one can have the rule on a file system that folds case |
| `FAIL  new-clones <login>: the global git config could not be read (…)` | git can't parse your global config | fix the line git names; nothing was changed |
| `FAIL  new-clones this changes your global git config, so it needs confirmation.` | No terminal to ask in | add `--yes`, or `--dry-run` to see it and stop |
| `pushes as  <user> on github.com` under Machine default | Who a clone repown hasn't pinned signs in to github.com as (`credential.username`) | nothing, if that's right: pin each clone that should push as another account (`repown` in it) |
| `under https://github.com/<org>: <user>` | Clones under that organisation that repown hasn't pinned push as that user | nothing, if that's the organisation's account; a pinned clone uses its own account either way. `, overridden by a later entry` means the entry does nothing: remove it to tidy up (`git config --global --unset credential.https://github.com/<org>.username`) |
| `user.email  none: git makes one up from this machine's user and host name` | No default address, and git invents one | pin each clone, or `git config --global user.useConfigOnly true` so git refuses instead |
| `belongs to  no recorded account` | The default address isn't one of your recorded accounts' | nothing, if it's another identity you mean to keep; record it with `repown accounts add` if it's one of yours |
| `WARN  shell  GH_TOKEN is set: the guard refuses every push while it is` (or `GITHUB_TOKEN`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_EMAIL`) | The variable is set in this shell | `unset GH_TOKEN` (PowerShell: `Remove-Item Env:GH_TOKEN`), and remove it from your shell profile |
| `GCM  not found` | Git Credential Manager isn't installed | [install it](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/install.md), then `repown doctor` |
| `helper  none configured` | git has no credential helper | `git credential-manager configure`, then `repown doctor` |
| `… · 1 warning` at the end | The registry, GCM's store or gh couldn't be read | the `WARN` above names which; `repown accounts list` for the registry |
| `for github.com, ready: …` | This clone has no pinned credential (SSH, Azure DevOps, another host), so the verdict is about github.com | nothing; the `This clone` block says why |

## repown doctor --online

One `git push --dry-run` to the remote a plain push uses, prompts off. The answer is a
`sign-in` row under `This clone, asked online`, with the fix under it. In a terminal, after
a `FAIL`, repown offers the one repair that matches, runs it, then asks again
([card 1](HOW-IT-WORKS.md#check-the-sign-in-online)).

| You see (after `sign-in`) | Why | Fix |
| --- | --- | --- |
| 🟢 `OK origin accepts octocat's sign-in for a push (a dry run: nothing was sent)` | The sign-in works | nothing |
| 🔴 `origin refused octocat's sign-in: the organisation enforces SAML SSO, and this sign-in isn't authorised for it.` | The org requires SSO approval for this token | open the `authorise it:` link, then `repown doctor --online` (in a terminal it waits: press Enter once approved, `q` to stop) |
| 🔴 `origin rejected octocat's sign-in: the token or password git held was expired, revoked or wrong, …` | The stored token is dead; git has erased it | GCM on github.com: `git credential-manager github login --username octocat --browser --force` (offered). gh as the helper: `repown fix`. Another helper: its own sign-in. None: install GCM |
| 🔴 `origin: no sign-in is stored for octocat, so a push would ask for one.` | Nothing stored yet, or erased after a rejection | the same as the row above |
| 🔴 `origin refused the push: git signed in as octo-work, not octocat, and octo-work can't push here.` | git sent the wrong account | `repown use octocat` (offered). When it adds `the stored sign-in for octocat is another account's`: sign in again with the GCM command above. Over SSH: `ssh -T git@github.com` shows the key's account |
| Under one of the three rows above: `the push URL names octo-work, so git signs in as it; remove it (repown status prints the command)` | The push URL carries a username other than the pinned account, which outranks the pin | `repown status`, then run the `remove it:` command it prints ([below](#repown-status)) |
| 🔴 `origin refused the push: octocat can't push here.` | The right account, without write access | ask the owner for write access |
| 🔴 `origin was not found with octocat's sign-in: that account can't see it (the wrong account, or no access).` | GitHub hides private repositories from accounts without access | `repown status` to check the account, or ask for access |
| 🔴 `origin refused the push: the SSH key is a deploy key without write access here.` | A deploy key, read-only | give the key write access, or use an account's own key |
| 🔴 `origin refused this machine's SSH key: it isn't added to an account that can push here.` | The SSH key belongs to no account with access | `ssh -T git@github.com` shows which account the key signs in as |
| 🔴 `origin: ssh doesn't trust github.com's host key yet, so it stopped before signing in.` | First SSH connection to this host | `ssh -T git@github.com` once, check the fingerprint, accept it |
| 🟡 `WARN sign-in couldn't check the sign-in: <git's last line>` (or `timed out`) | No network, a timeout, or an answer repown can't classify | read git's reason; run `repown doctor --online` again |
| 🟡 `WARN sign-in not checked: there is no commit to try a push with yet. …` | An empty clone | commit once, then `repown doctor --online` |
| 🟡 `WARN sign-in not checked: --online asks the remote a push goes to, and there is no clone with one here.` | Outside a clone, or no remote | run it in a clone with a remote |
| `that repair ran, and the remote still refuses the sign-in; repown won't offer it again.` | The repair didn't change the answer | follow the advice printed above it |

**Exit codes:** 0 when the remote accepts (and the offline checks pass); 1 when it refuses,
or the offline checks fail; 3 when the sign-in couldn't be checked (no network, a timeout, no
commit, no remote, an answer it can't classify), unless the offline checks already exit 1.
Once a repair has run, only the online answer decides the code.
The closing line adds `· origin accepts the sign-in`, `· and origin refused the sign-in`
(or is `1 problem: origin refused the sign-in (above)`), or `· sign-in not checked online`.
After a repair it starts `a repair ran (…)`: run `repown doctor` to see the state now.

## repown status

`FAIL` rows are problems (exit 1); `WARN push` rows are what will stop the next push, and the
closing line names the first: `the next push will fail: <summary>`
([card 5](HOW-IT-WORKS.md#5-check-where-you-are)).

| You see | Why | Fix |
| --- | --- | --- |
| 🔴 `FAIL identity This clone sets no identity of its own, so it inherits the machine default (…)` | Not pinned | `repown setup` (or `repown use <account>`) |
| 🔴 `FAIL identity No account is pinned, so pushes fall back to the machine default (…)` | Identity pinned, push account not | `repown setup` (or `repown use <account>`) |
| 🔴 `FAIL identity gh is the git credential helper, so only its ACTIVE account can authenticate …` | gh is the helper | `repown fix` |
| 🟡 `the next push will fail: the push URL signs in as octo-work` | The push URL (or an `insteadOf`/`pushInsteadOf` rule) names a user, and git signs in as it | run the `remove it: git remote set-url …` command printed under it; for a rule, remove the user from it (`git config --get-regexp ^url[.]` lists them) |
| 🟡 `the next push will fail: the branch pushes with its own sign-in` | The branch pushes to a URL that carries its own credential | `repown setup --repoint` when it says `point it back at origin`; otherwise point the branch at a remote |
| 🟡 `the next push will fail: 2 commits by another address` | Commits made before pinning, or by an IDE | yours: `repown reauthor`; a teammate's: don't ([card 8](HOW-IT-WORKS.md#8-push-refused-and-the-fix)) |
| 🟡 `the next push will fail: 1 commit from another remote` | A commit by another address is on another remote but not this one | a fork mirroring upstream: `repown.mirrorBranch` ([CONFIGURATION.md](CONFIGURATION.md#per-clone-keys)) |
| 🟡 `the next push will fail: the push goes to "octo-org"` (or `origin also pushes to "octo-org"`) | The destination's owner isn't the account | if you belong there: `git config --local --add repown.allowOwner octo-org` |
| 🟡 `the next push will fail: GH_TOKEN is set` (`GITHUB_TOKEN`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_EMAIL`) | The guard refuses while it's set | unset it in that shell |
| 🟡 `the next push will fail: author.email is set` (or `committer.email`) | git config overrides the pinned email | `git config --unset author.email` |
| 🟡 `the next push will fail: main has diverged from origin/main` | Behind and ahead | `git pull --rebase` |
| 🟡 `the next push will fail: HEAD is detached` | No branch checked out | `git switch <branch>` |
| 🟡 `upstream  none yet: git push -u origin main` | The branch tracks nothing | `git push -u origin main` once, or `repown setup --auto-upstream` |
| 🟡 `WARN guard off -- pushes are not checked. Enable it: repown guard on` | The guard is off | `repown guard on` |
| 🟡 `WARN helper no credential helper is set, …` or `"<helper>" serves credentials here, …` | The pin selects nothing, or repown can't tell | [the helper on macOS and Linux](#the-helper-on-macos-and-linux) |
| 🟡 `WARN origin origin belongs to "octo-org", which is not an owner this clone pushes to.` | An organisation's repository | `git config --local --add repown.allowOwner octo-org` |
| 🟡 `WARN account this clone commits as …, but octocat is recorded as …` | The clone and the registry differ | `repown use octocat` |
| 🟡 `WARN guard core.hooksPath makes git run hooks from another tool's directory; …` | husky or another hook tool | call the check from that tool's hook ([card 10](HOW-IT-WORKS.md#10-other-hook-tools)) |
| `NOTE gh active as "octo-work", …` | Only `gh` commands would act as another account | `gh auth switch -u octocat`, or ignore it |

## Setup's closing line

The last line `repown setup` prints. The sign-in check is offered only when nothing blocks
the next push, and a refusal is said in this line, not in the exit code
([card 13](HOW-IT-WORKS.md#the-last-step-the-sign-in)).

| You see | Why | Fix |
| --- | --- | --- |
| 🟢 `done: this clone is set up for octocat · origin accepts the sign-in` | Set up, and the sign-in works | nothing |
| 🟢 `done: this clone is set up for octocat · sign-in not checked online` | You answered No, or the check couldn't run | `repown doctor --online` when you like |
| 🟢 `done: … · sign-in not checked online (no commit to try a push with yet)` (or `(no remote to ask yet)`) | Nothing to try a push with | commit (or add a remote), then `repown doctor --online` |
| 🟡 `set up for octocat; the next push will fail: <summary>` (`(and 2 more below)`) | Pinned, but something blocks the push; the lines under it say what and how to fix it | the matching [repown status](#repown-status) row |
| 🟡 `set up for octocat; origin refused the sign-in (above)` | The online check failed and the repair didn't fix it, or you declined it | the `FAIL` above; the matching [doctor --online](#repown-doctor---online) row |
| 🟡 `sign-in not checked online: the next push will fail: <summary>` | **Done** on a settled clone with something in the way | the matching [repown status](#repown-status) row |

## A push the guard refused

The refusal ends `Push stopped by the repown identity guard (above).`
([card 8](HOW-IT-WORKS.md#8-push-refused-and-the-fix)). `git push --no-verify` overrides one
push, only when you mean to publish what it names.

| You see | Fix |
| --- | --- |
| `FAIL guard 2 commit(s) bound for refs/heads/main were not authored as octocat@users.noreply.github.com, or were committed by someone else.` | yours: `repown reauthor` (it fetches, rewrites only what no remote has, keeps a backup ref, never pushes), then push. Just the last commit: `git commit --amend --reset-author --no-edit`. A teammate's: let them push it |
| `This clone sets no identity of its own, so the guard cannot tell your commits from anyone else's.` | `repown use <account>` |
| `This push goes to "octo-org", which this clone is not pinned to.` | if you belong there: `git config --local --add repown.allowOwner octo-org` |
| `GH_TOKEN is set, and it …` (or `GITHUB_TOKEN`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_EMAIL`) | unset it, then push again: the email variables override the pinned identity, and the token variables make gh serve that token |
| On Azure DevOps, a push refused as going to another owner | the owner there is the organisation: `git config --local --add repown.allowOwner <organisation>` |
| `repown guard on` refuses because husky or another tool owns the hook | have that hook run `repown guard check --remote="$1" --url="$2"`, passing its stdin through ([card 10](HOW-IT-WORKS.md#10-other-hook-tools)) |
| `The tag bound for refs/tags/v1 was not tagged as …` | [card 8](HOW-IT-WORKS.md#8-push-refused-and-the-fix) |
| `The guard could not read the commits bound for …` | `git fetch`, then push again |

## What git itself says

| You see | Why | Fix |
| --- | --- | --- |
| `remote: Invalid username or token` or `Authentication failed` | The token is expired, revoked or another account's | `repown doctor --online` |
| `… SAML SSO …` | The org needs SSO approval for this sign-in, often right after the first sign-in | `repown doctor --online`: it prints the link and waits ([card 6](HOW-IT-WORKS.md#6-commit-and-first-push)) |
| `403`, `Permission to octo-org/app.git denied to octo-work` | Signed in as the wrong account | `repown doctor --online` |
| `404`, `Repository not found` | The account can't see the repository | `repown doctor --online`, then `repown status` |
| `Username for 'https://github.com':` (asked for a password) | gh is the helper, or there is none | `repown doctor`: it names the cause and the fix ([card 1](HOW-IT-WORKS.md#1-set-up-the-machine)) |
| `fatal: The current branch main has no upstream branch.` | No upstream yet | `git push -u origin main` once, or `repown setup --auto-upstream` |
| The first push opened a browser | Expected, once per account | sign in as this clone's account; Git Credential Manager stores it |
| The push waits and no browser window opens | Git Credential Manager is waiting for a sign-in it couldn't show | Ctrl-C, then `repown doctor --online`: in a terminal it offers the sign-in and checks again |

## repown can't be found

| You see | Fix |
| --- | --- |
| `repown: command not found` (or `'repown' is not recognized`) | `npm install -g repown`; check npm's global folder is on `PATH` (`npm prefix -g`) |
| `repown: the identity guard is installed but repown cannot be found,` on push | reinstall, then `repown guard on` in that clone; turned on through `npx`? install globally first ([card 12](HOW-IT-WORKS.md#12-uninstall-or-repown-missing)) |

## The helper on macOS and Linux

git's default there isn't Git Credential Manager: on macOS it's usually `osxkeychain`, and on
Linux often none. GCM is the one helper measured to read the per-clone pin
(`credential.<url>.username`), so with any other doctor says, for example,
`unchecked: repown can't tell whether osxkeychain honours the per-clone pin`, and with none,
`unchecked: no credential helper serves github.com: git credential-manager configure`.

1. Install GCM ([its guide](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/install.md)).
2. `git credential-manager configure` makes it git's helper.
3. `repown doctor` should now end `ready`.

Over SSH no helper is asked: your key decides which account pushes. To pick a key per clone,
see the [FAQ](FAQ.md#questions) ("Choosing an SSH key per clone").
