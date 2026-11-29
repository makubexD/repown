# Configuration

What you can set, where repown keeps things, and how to use it from scripts. None of this
is needed to get started: [README](../README.md#quick-start) covers that.

**Contents:** [Environment variables](#environment-variables) ·
[The account registry](#the-account-registry) · [Per-clone keys](#per-clone-keys) ·
[Scripts and CI](#scripts-and-ci) · [What repown writes](#what-repown-writes)

## Environment variables

| Variable | Effect |
| --- | --- |
| `REPOWN_CONFIG_DIR` | the folder that holds `accounts.json`, on any OS; overrides the [default](#the-account-registry) |
| `NO_COLOR` | a non-empty value turns colour off |
| `FORCE_COLOR` | colour even when output isn't a terminal; `0` or `false` turns it off. Wins over `NO_COLOR` and `TERM` |
| `TERM=dumb` | colour off (unless `FORCE_COLOR`) |
| `GH_TOKEN`, `GITHUB_TOKEN`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_EMAIL` | not settings: the guard **refuses** a push while any is set to a non-empty value, because the email variables override the pinned identity and the token variables make gh serve that token ([card 7](HOW-IT-WORKS.md#7-push-what-the-guard-checks)) |

`repown setup` asks with plain numbered choices instead of arrow-key lists when colour is
off on stderr (`NO_COLOR` without `FORCE_COLOR`, or `FORCE_COLOR=0`/`false`), always with
`TERM=dumb`, and when the optional prompt library can't load.

**Network calls** (`repown doctor --online`, setup's `--fetch`, and the fetch and
`ls-remote` that `repown reauthor` runs first) never prompt: they turn off git's terminal and
askpass prompts and GCM's interactive mode, and give up after 120 s. ssh runs with
`GIT_SSH_COMMAND='ssh -o BatchMode=yes'` unless `GIT_SSH_COMMAND` or `GIT_SSH` is set, or
git config sets `core.sshCommand`, so a per-account key (`ssh -i …`) is kept.

Colour needs no setting: a terminal gets it. Where it does, the wizard's frame and setup's
closing mark (✔ or ▲) use Unicode, or ASCII (`+` or `!`) on the Linux console
(`TERM=linux`) and on Windows unless the terminal is known to draw Unicode: Windows Terminal
(`WT_SESSION`), VS Code (`TERM_PROGRAM=vscode`), Git Bash's mintty (`TERM=xterm-256color`),
alacritty, cmder, JetBrains, or `CI`
([ADR-027](decisions/ADR-027-the-wizard-decorates-only-where-it-draws-colour.md)).

## The account registry

One file, `accounts.json`, holding each account's name, email and host (no credentials).
Once one is recorded, `repown accounts list` prints its path:

| OS | Folder |
| --- | --- |
| Any, when set | `$REPOWN_CONFIG_DIR` |
| Windows | `%APPDATA%\repown` |
| macOS, Linux (and Windows without `%APPDATA%`) | `$XDG_CONFIG_HOME/repown`, else `~/.config/repown` |

On macOS and Linux the file is readable by you only (on Windows, your user folder's
permissions apply). repown never overwrites one it can't read; fix or
delete it, and saving works again.

## Per-clone keys

`repown use` writes these repo-local keys and nothing else:

| Key | What it decides |
| --- | --- |
| `user.name`, `user.email` | who **authored** the commit |
| `repown.account` | whose clone this is; the guard checks the destination against it |
| `credential.https://github.com.username` | which stored credential serves the **push** (GitHub over https only: set when origin fetches or pushes over https, after `insteadOf` and `pushInsteadOf`) |
| `user.useConfigOnly` | git refuses to invent an identity from the hostname |

Three more keys widen what the guard accepts. They are optional and count only in this
clone's own config, never global. repown prints the exact `git config` line when you need
`allowOwner` (from `repown`, `use`, the setup review, or a refusal) or `allowTagger` (from
a refusal); `mirrorBranch` you set yourself.

| Key | Value | Allows | Card |
| --- | --- | --- | --- |
| `repown.allowOwner` | an owner login; add one line each (`--add`) | pushing to repositories another owner holds: an organisation you're in, or an account you collaborate with (`repown setup` asks about it) | [8](HOW-IT-WORKS.md#8-push-refused-and-the-fix) |
| `repown.allowTagger` | an email address; one line each | pushing another tagger's annotated tags (a fork pushing upstream's tags) | [8](HOW-IT-WORKS.md#8-push-refused-and-the-fix) |
| `repown.mirrorBranch` | one branch name | a fork's branch that only fast-forwards to upstream: there, and on tag pushes, commits already on any remote (upstream included) stop counting | [8](HOW-IT-WORKS.md#8-push-refused-and-the-fix) |

`push.autoSetupRemote` is git's own key, from git 2.37. `repown setup` may set it to
`true` in this clone only (`git config --local push.autoSetupRemote true`), so the first
`git push` of a branch without an upstream sets that upstream and creates the branch on
origin. It does not change what the guard checks. When the effective value is already
true, from any scope, setup leaves it alone. The flag is `--auto-upstream`.

## Scripts and CI

**Nothing prompts without a terminal** (stdin and stderr must both be one, so
`repown setup 2>log` counts as none). Record accounts with `repown accounts add --name
--email`, confirm `repown fix` with `--yes`, and give `repown setup` its answers as flags
with `--no-input`. Yes/no questions you don't pass as a flag are answered No; the account
must be given, with `--name` and `--email` if it isn't recorded yet (`--host` defaults to
origin's). There's no review. Re-running is safe once the account is recorded: drop
`--name`, `--email` and `--host` then, or it exits `2`. `--repoint`, `--fetch` and `--reauthor`
act only where they apply (a URL a remote also names; commits by another address behind a
remote never fetched; commits by another address); elsewhere they say so and do nothing. A
failed `--fetch` is a warning, and the rest of the steps run. `--reauthor` is the confirmation
for the rewrite, as `--fix` is for `fix`; it runs last, and a refusal ends setup with exit `1`.

```
repown setup octocat --guard --auto-upstream --no-input
repown setup octocat --repoint --fetch --guard --no-input
repown setup octo-work --allow-owner octo-org --guard --no-input
repown setup octo-work --name "Octo Work" --email octo-work@users.noreply.github.com --no-input
```

Nothing is written when `repown setup` refuses:

- **exit `2`:** no terminal and no `--no-input` (it names the flags it needs); no
  `<account>`, or a new one without `--name`/`--email`; `--name`/`--email`/`--host` for an
  account already recorded; `--allow-owner` that isn't origin's owner;
  `--step-by-step` together with `--no-input` (step by step needs a terminal).
  `--no-input` does not use Recommended's Yes answers.
- **exit `1`:** not in a clone; an unreadable registry; `--guard` where another tool owns the hook or
  `core.hooksPath` points elsewhere. `--fix` when gh isn't the helper is dropped with a note.

Other commands without a terminal: `repown use` of an unrecorded account exits `1` (record
it first, or pass `--name` and `--email`), `repown fix` without `--yes` exits `1` when it has something to remove, and `repown reauthor`
without `--yes` exits `1` when it has something to rewrite (and refuses when `commit.gpgsign`
is on, since signing may need a terminal). For
checks, `repown` exits `1` when something is wrong (a fresh CI clone is never pinned, so
it always does there), and `repown doctor` when gh is the credential helper. `repown doctor --online` exits `1` when
the remote refuses the sign-in, and `3` when the sign-in wasn't confirmed: no network, a
timeout, no commit, no remote, or an answer repown can't classify (if the offline checks
already failed, it exits `1` instead). Without a terminal it offers and waits for nothing. `repown setup --no-input`, or setup
without a terminal, never runs the online check. More in [card 13](HOW-IT-WORKS.md#13-guided-setup).

**JSON:** `repown scan --format json` and `repown accounts list --format json` print one
JSON document on stdout (warnings still go to stderr; nothing found prints `[]`). Scripts
should read JSON: its field names don't change without a major version, while the text
layout may. `scan`'s fields are `repo`, `path`, `remote`, `owner`, `host`, `identity`,
`guard`, `mirrorExcluded` and `history` (`{domain, count}`, or `{email, count}` with
`--emails`; `null` when unread); details in
[ADR-014](decisions/ADR-014-json-for-scripts.md):

```
$ repown accounts list --format json
[
  {
    "account": "octocat",
    "name": "Octo Cat",
    "email": "octocat@users.noreply.github.com",
    "host": "github"
  }
]
```

## What repown writes

Everything, in one place. Nothing here is pushed; only `repown reauthor` makes commits.

| Where | What | Written by |
| --- | --- | --- |
| the clone's `.git/config` | `user.name`, `user.email`, `user.useConfigOnly`, `repown.account`, and `credential.https://github.com.username` on GitHub over https | `repown use` (and `setup`); removed by `repown off` |
| the clone's `.git/config` | `repown.allowOwner`, `repown.allowTagger`, `repown.mirrorBranch` | you (`setup` writes `allowOwner` when you say Yes) |
| the clone's `.git/config` | `push.autoSetupRemote` | `repown setup`, when you say Yes, in this clone only (git 2.37+) |
| the clone's `.git/config` | the key that names a URL as the branch's push destination (`branch.<name>.pushRemote`, `remote.pushDefault` or `branch.<name>.remote`), set to the remote that has that URL | `repown setup --repoint` (or Yes to its question), with `git config --local` |
| the clone's remote-tracking refs | what `git fetch` brings | `repown setup --fetch` (or Yes), and `repown reauthor`, which fetches first |
| the current branch | its unpushed commits by another address, rewritten with the pinned identity; the original stays at `refs/repown/backup/<branch>/<time>` | `repown reauthor` (or `setup --reauthor`), after you confirm; never pushed ([card 8](HOW-IT-WORKS.md#8-push-refused-and-the-fix)) |
| the clone's own hooks folder: `pre-push` | the guard (`guard on` refuses if `core.hooksPath` points elsewhere: [card 10](HOW-IT-WORKS.md#10-other-hook-tools)) | `repown guard on`; removed by `repown guard off` |
| your user config folder | `accounts.json`: each account's name, email and host | `repown accounts add` and `remove`; `use` or `setup` when they ask for a new account |
| git config, whichever scope holds them, or a file it includes (`include.path`) | removes the credential-helper entries `gh auth setup-git` added | `repown fix`, after showing them; undo: `gh auth setup-git` |
| gh | its active account; in a terminal, an account gh doesn't list yet is added by `gh auth login` (the terminal is handed to gh) | `repown use --gh` (and `setup` when you say Yes) |
| a new file, `~/.gitconfig-<login>` | the account's recorded `user.name` and `user.email`, and `credential.https://github.com.username` | `repown new-clones on`, after showing it and a yes; removed by `repown new-clones off` while its content is still what repown wrote ([ADR-037](decisions/ADR-037-repown-applies-the-new-clones-rule.md)) |
| your global git config (where `git config --global` writes) | one `includeIf "hasconfig:remote.*.url:<form><login>/**"` rule per URL form, with `path = ~/.gitconfig-<login>`, appended at the end | `repown new-clones on`, after showing it and a yes; removed by `repown new-clones off` |
| Git Credential Manager's store | a new github.com sign-in for the account (`git credential-manager github login --force`; the terminal is handed to GCM) | the guided repair of `repown doctor --online` and setup's last step, when you say Yes |

Never written: your default identity. `repown doctor` prints how to turn on
`user.useConfigOnly`, and leaves it to you
([ADR-033](decisions/ADR-033-the-first-meet-says-where-you-are.md)).
