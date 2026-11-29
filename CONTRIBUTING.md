# Contributing to repown

Thanks for helping. This page covers running repown from a clone, trying it without
touching your real accounts, and getting a change merged. The rules behind the code are
in [CLAUDE.md](CLAUDE.md) (written for coding agents, and just as true for people) and the
reasons in [docs/decisions/](docs/decisions/README.md).

## What you need

- **Node 22.18+** to develop. It runs the TypeScript sources directly; the published
  package needs only Node 20 ([ADR-010](docs/decisions/ADR-010-typescript-on-node.md)).
- **git 2.32+**: the tests isolate git with `GIT_CONFIG_GLOBAL`.
- **bash** for the sandbox below (Git Bash on Windows).

```
git clone https://github.com/makubexD/repown.git
cd repown
npm install        # also builds dist/ (the prepare script)
npm test
```

## Three ways to run your working copy

| How | Command | When |
| --- | --- | --- |
| From source, no build | `node src/cli.ts <args>` | everyday development |
| As `repown` on PATH | `npm link`, then `npm run watch` in another terminal | trying it the way users do; `npm link` runs `dist/`, so it needs the watch (or `npm run build`) after each edit |
| Exactly what npm ships | `npm pack`, then `npm install -g ./repown-<version>.tgz` | checking the package itself |

Undo `npm link` with `npm unlink -g repown`.

## Try it without touching your real accounts

`use`, `accounts add`, `fix` and `guard on` change real git config and the account
registry. To try them safely, source [demo/setup.sh](demo/setup.sh) in a **new** bash
(on Windows, open Git Bash: from PowerShell, `bash` may start WSL instead):

```
bash                      # a throwaway shell: setup.sh changes HOME, PATH and the prompt
source demo/setup.sh      # run from the repository root
repown status             # bare repown would open guided setup here (ADR-021)
repown use octocat
repown guard on
git commit -qm first --allow-empty && git push -u origin main    # passes
git -c user.email=someone@example.invalid commit -qm other --allow-empty
git push                  # refused: that commit carries another identity
exit                      # back to your own shell and config
```

`repown` there is a shell function that runs `node src/cli.ts` from your clone. Skip the
first `bash` and `exit` closes the window instead; nothing is lost, since the
sandbox's settings only ever lived in that shell.

Each push also warns `destination not checked`: the origin is a local path, so there is
no owner to compare.

To try the guided setup there, run `repown setup` in the sandbox's clone. The sandbox's
`PATH` has no gh, so the gh questions don't appear; `NO_COLOR=1 repown setup` (with `FORCE_COLOR` unset) shows the
plain, numbered prompter instead of the arrow-key one.

What it sets up, under `/tmp/repown-demo` (`C:\repown-demo` in Git Bash), deleted and
rebuilt on every run:

- its own `HOME`, an empty global git config, no system config (`GIT_CONFIG_NOSYSTEM`);
- its own account registry (`REPOWN_CONFIG_DIR`), with `octocat` already added;
- a clone whose "GitHub" origin is a local bare repository, so a push goes nowhere real;
- a `PATH` without gh (node and git, plus Git Bash's own `/usr/bin` on Windows), so no gh
  login is reachable.

Placeholders only (octocat, `*.example.invalid`): never put a real name or address in an
example, a test or a commit to this repository.

**A hook remembers where repown ran from.** `repown guard on` writes the absolute path of
the running CLI into the hook
([ADR-003](docs/decisions/ADR-003-hook-calls-installed-cli.md)). Run from a clone, that is
your working copy's `src/cli.ts`: the guarded repository then runs whatever that checkout
holds, and if it moves, falls back to a `repown` on PATH or refuses. In your real repositories, turn the guard on
with an installed repown.

## Making a change

- **Read the ADR** for the behaviour you're changing first. A new decision is a new ADR; a
  reversed one is superseded, never rewritten.
- **Tests first.** Anything that touches git uses `sandbox()` from
  [test/helpers.ts](test/helpers.ts), which isolates git config and clears the variables
  that would leak your identity into a test. `sandbox()` and `plainTerminal()` also clear
  `NO_COLOR`, `FORCE_COLOR`, `CLICOLOR`, `CLICOLOR_FORCE`, `COLORTERM` and `TERM`.
  `plainTerminal()` is what a file uses when it does not call `sandbox()`. A test that
  wants colour sets it explicitly. Each sandbox is a copy of a repository initialised once per
  test process: a test that needs another starting state changes its own copy. `node --test test/guard.test.ts` runs one file;
  `node --test --test-name-pattern="<regex>" test/guard.test.ts` one test;
  `node --test --test-shard=1/3 "test/*.test.ts"` one shard. CI runs the Windows suite
  as three of those.
- **Keeping `npm test` fast.** `node --test` runs files in parallel and each file's tests in
  order, so one long file sets the wall time: split a file by suite once it passes about
  150 s (`*-helpers.ts` holds what the parts share; a suite split by test keeps its name).
  The cost per test is process starts, mostly git; the measured run times are in ADR-029.
  `test/spawn-budget.test.ts` fails when `setup`,
  `use` or `status` starts more git processes than its budget: lower a budget when a change
  reads less; raising one needs a reason in ADR-029.
- **Fake executables.** `gh.exe` and `git-credential-manager.exe` are compiled once per
  test process, outside every sandbox, and put on `PATH` from there (`fakeExeDir`), never copied
  into a sandbox: Windows can keep a new executable locked, and the sandbox then can't be deleted. They are reused ([test/fake-exe.ts](test/fake-exe.ts)).
- **Changing what `repown setup` shows?** [test/wizard-screens.test.ts](test/wizard-screens.test.ts)
  plays it as a newcomer would, pressing arrows, Enter, typed text and Esc on the real
  screens (`play()` in [test/setup-fixtures.ts](test/setup-fixtures.ts)), in one scenario
  per situation. Add one for a new situation.
- **Printing a command to copy?** Build it with `copyableCommand` (`src/core/shell.ts`; or the whole line with
  `formatCommand`); a null means no quoting is safe in every shell, so say what to do instead. [test/paste.test.ts](test/paste.test.ts) runs printed lines through every
  shell it finds (sh, bash, dash, zsh, fish, PowerShell 7, Windows PowerShell, cmd) against
  probes shaped like npm's `repown`, `repown.cmd` and `repown.ps1`; a shell that isn't
  installed is skipped. CI installs zsh and fish on Linux, so each is measured somewhere.
- **Before you push:** `npm test` and `npm run build` (the build is also the type check;
  there is no linter). CI repeats both on Linux, Windows and macOS, so watch path
  separators and line endings.
- **The hard rules** are in [CLAUDE.md](CLAUDE.md#hard-rules): strip-only TypeScript,
  one optional runtime dependency that only the wizard loads (ADR-016), one place that
  spawns processes, and no names or email addresses in the repository.
- **Docs change with the behaviour**, in the same commit:
  - README for what users see;
  - the matching [HOW-IT-WORKS](docs/HOW-IT-WORKS.md) card when output changes;
  - `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), written for users.

  `test/docs.test.ts` fails when a doc shows a command or option that help doesn't have;
  when an option help declares is in no doc; when an environment
  variable help lists is missing from docs/CONFIGURATION.md; when a command is missing from
  the map below or a path in it doesn't exist; and when a relative link or `#anchor`
  doesn't resolve.
- **Commits** are one plain sentence saying what changes and why, like the existing
  history; no prefixes.

## Measuring a sign-in case nobody has measured

`repown doctor --online` classifies git's answer to one dry-run push
([ADR-031](docs/decisions/ADR-031-doctor-online-asks-origin-with-a-dry-run-push.md),
[ADR-032](docs/decisions/ADR-032-repown-guides-the-sign-in-until-origin-accepts.md)). Some
answers were never seen, so they stay a WARN with git's reason, and are listed under
[Residual risks](docs/decisions/README.md#residual-risks). If you have a machine or an
organisation where one happens, this is how to measure it.

**The command repown runs**, in the clone, with prompts off. It sends nothing:

    env -u GIT_ASKPASS -u SSH_ASKPASS GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never GIT_SSH_COMMAND='ssh -o BatchMode=yes' \
      git -c core.askPass= -c credential.interactive=false push --dry-run --no-verify --no-recurse-submodules --porcelain origin HEAD:refs/heads/repown-sign-in-check

    # PowerShell
    Remove-Item Env:GIT_ASKPASS, Env:SSH_ASKPASS -ErrorAction SilentlyContinue
    $env:GIT_TERMINAL_PROMPT='0'; $env:GCM_INTERACTIVE='never'; $env:GIT_SSH_COMMAND='ssh -o BatchMode=yes'
    git -c core.askPass= -c credential.interactive=false push --dry-run --no-verify --no-recurse-submodules --porcelain origin HEAD:refs/heads/repown-sign-in-check

Leave `GIT_SSH_COMMAND` as it is when you already set one, or `core.sshCommand`: repown does
too. An editor's terminal often sets `GIT_ASKPASS` (VS Code does); with it set, git prompts
instead of failing, and the text is not what repown reads.

**What to record for every case:**

1. The OS, `git --version`, the helper (`git config --get-urlmatch credential.helper
   https://github.com`) and its version (`git credential-manager --version`).
2. The command above: its exit code and its **whole** stderr.
3. `repown doctor --online`, not in a pipe: its output, what it offered, and its exit code.
4. Replace every account, organisation and repository name with `octocat`, `octo-org` and
   `project`, and remove tokens and the query of any link, before pasting anything.

**The cases:**

| Case | Needs | Steps beyond the three above |
| --- | --- | --- |
| SAML SSO, end to end | an organisation that enforces SAML SSO, a clone of one of its repositories pinned to your account, and a stored sign-in that is not authorised for it (a fresh GCM sign-in, or revoke its SSO authorisation under GitHub's Settings, Applications) | run the command twice, and check the helper still holds the sign-in after the refusal (`git credential-manager github list`): git's source erases on a 401 only. In `repown doctor --online`, note the link printed, approve it in the browser, press Enter, and record the second answer. Repeat and press `q` instead |
| A fine-grained token without write access | a fine-grained personal access token with read-only Contents on one repository | set it as that clone's only helper for the test, an empty entry first so the machine's own helper is not asked: `git config --local --add credential.https://github.com.helper ""`, then `git config --local --add credential.https://github.com.helper '!f() { echo username=octocat; echo password=<token>; }; f'`. Record, then `git config --local --unset-all credential.https://github.com.helper` and revoke the token |
| An OAuth app the organisation has not approved | an organisation with OAuth app access restrictions on, and a GCM sign-in (GCM is an OAuth app) | record for a repository of that organisation |
| GCM's forced sign-in on macOS and on Linux | GCM installed and configured as the helper, an account it already holds | `git credential-manager github list`, then `git credential-manager github login --username octocat --browser --force`: its exit code, whether a browser opened, how long it took, the list afterwards, then `repown doctor --online`. On Linux also `git config --get credential.credentialStore`, and what happens with no browser (over ssh) |
| Opening a link without a shell | a desktop session on each OS | which command opens `https://github.com` with no shell involved and returns at once (`open` on macOS, `xdg-open` on Linux, `rundll32 url.dll,FileProtocolHandler` on Windows), and what it does when no browser is set |

**Where a result goes.** Add it, dated, with the versions, to ADR-032's Measurements. When
git's text matches what `classifySignIn` already says, add that exact stderr as a case in
[test/signin-check.test.ts](test/signin-check.test.ts) and take the case out of Residual
risks. When it does not, that is a behaviour change: tests first, and a new ADR if the
decision changes.

## Where each feature lives

Every command, where its code is, and where it's explained. A command declares its options
and help text in its own file under `src/commands/`, so help can't drift from the parser.

| Command | Code | Explained in |
| --- | --- | --- |
| `repown status` (bare `repown` when stdin or stderr is not a terminal, and inside a clone when stdout is redirected) | `src/commands/status.ts`, `src/commands/start.ts`, `src/ui/dispatch.ts`, `src/core/inspect.ts`, `src/core/push-state.ts`, `src/core/blockers.ts` | [card 5](docs/HOW-IT-WORKS.md#5-check-where-you-are) |
| Start screen (bare `repown` in a terminal, outside a clone or in a bare repository) | `src/commands/start.ts`, `src/core/machine-default.ts`, `src/wizard/home-context.ts`, `src/wizard/home-flow.ts`, `src/wizard/home-text.ts`, `src/wizard/home-run.ts`, `src/wizard/setup-flow.ts` and `src/wizard/setup-context.ts` (Record an account asks setup's own steps), `src/wizard/engine.ts`, `src/wizard/clack.ts` (its frame and accents), `src/program.ts` | [card 14](docs/HOW-IT-WORKS.md#14-outside-a-clone) |
| `repown doctor` | `src/commands/doctor.ts`, `src/core/machine-default.ts` (the machine default), `src/commands/doctor-online.ts`, `src/core/signin-check.ts`, `src/core/signin-repair.ts`, `src/commands/signin-guide.ts`, `src/commands/signin-terminal.ts` (the guided repair), `src/core/inspect.ts`, `src/core/credential/gcm.ts`, `src/core/credential/gh.ts` | [card 1](docs/HOW-IT-WORKS.md#1-set-up-the-machine) |
| `repown fix` | `src/commands/fix.ts`, `src/core/credential/repair.ts` | [card 1](docs/HOW-IT-WORKS.md#1-set-up-the-machine) |
| `repown new-clones on`, `repown new-clones off`, `repown new-clones status` | `src/commands/new-clones.ts`, `src/commands/new-clones-report.ts` (the section doctor prints too), `src/core/new-clones.ts` (asking git), `src/core/new-clones-rule.ts` (the plan, writing and removing through git), `src/core/machine-default.ts` | [card 1](docs/HOW-IT-WORKS.md#1-set-up-the-machine), [what repown writes](docs/CONFIGURATION.md#what-repown-writes) |
| `repown reauthor` | `src/commands/reauthor.ts`, `src/core/reauthor.ts`, `src/core/push-destination.ts` | [card 8](docs/HOW-IT-WORKS.md#8-push-refused-and-the-fix) |
| `repown accounts list`, `repown accounts add`, `repown accounts remove` | `src/commands/accounts.ts`, `src/core/registry.ts`, `src/core/hosts/index.ts` and `src/core/hosts/github.ts` (the profile lookup), `src/core/credential/gh.ts` | [card 2](docs/HOW-IT-WORKS.md#2-remember-an-account), [the registry](docs/CONFIGURATION.md#the-account-registry) |
| `repown use` | `src/commands/use.ts`, `src/core/identity.ts`, `src/core/registry.ts`, `src/core/credential/gh.ts`, `src/core/unpushed.ts`, `src/core/push-destination.ts` | [card 3](docs/HOW-IT-WORKS.md#3-pin-a-clone), [per-clone keys](docs/CONFIGURATION.md#per-clone-keys) |
| `repown off` | `src/commands/off.ts`, `src/core/identity.ts` | [card 12](docs/HOW-IT-WORKS.md#12-uninstall-or-repown-missing) |
| `repown guard on`, `repown guard off`, `repown guard status` | `src/commands/guard.ts`, `src/core/guard/hook.ts` | [card 7](docs/HOW-IT-WORKS.md#7-push-what-the-guard-checks), [card 10](docs/HOW-IT-WORKS.md#10-other-hook-tools) |
| `repown guard check` (the hook calls it) | `src/commands/guard.ts`, `src/core/guard/check.ts` | [card 7](docs/HOW-IT-WORKS.md#7-push-what-the-guard-checks), [card 8](docs/HOW-IT-WORKS.md#8-push-refused-and-the-fix) |
| `repown scan` | `src/commands/scan.ts`, `src/core/inspect.ts`, `src/core/git.ts` | [card 11](docs/HOW-IT-WORKS.md#11-audit-re-point-move-machines), [JSON](docs/CONFIGURATION.md#scripts-and-ci) |
| `repown setup` | `src/commands/setup.ts`, `src/core/push-state.ts`, `src/core/blockers.ts` (what stops the next push), `src/wizard/setup-run.ts`, `src/wizard/setup-context.ts`, `src/wizard/setup-flow.ts`, `src/wizard/setup-changes.ts`, `src/wizard/engine.ts`, `src/wizard/review-text.ts`, `src/wizard/clack.ts`, `src/wizard/plain.ts`, `src/core/unpushed.ts`, `src/core/push-destination.ts`, `src/wizard/setup-signin.ts` and `src/commands/doctor-online.ts` (the closing sign-in check, ADR-032) | [card 13](docs/HOW-IT-WORKS.md#13-guided-setup), [scripts and CI](docs/CONFIGURATION.md#scripts-and-ci) |

Shared by all of them:
- **Parsing, help and dispatch:** `src/program.ts` (the command table; `src/cli.ts` imports it and starts the program), `src/ui/dispatch.ts`, `src/ui/command.ts`
  (how a command declares its options), `src/ui/args.ts`, `src/ui/help.ts`,
  `src/ui/suggest.ts` (did-you-mean).
- **Output, colour and prompts:** `src/ui/format.ts`, `src/ui/prompt.ts`.
- **Reading a clone and the machine:** `src/core/inspect.ts`, `src/core/config-snapshot.ts` (config read once per scope by read-only commands, ADR-029), `src/core/git.ts` (every git
  call), `src/core/version.ts` (whether git or gh is new enough), `src/core/url.ts` (remote URLs and owners), `src/core/result.ts` (answers that can fail).
- **Hosts** (what each one can pin): `src/core/hosts/`. Adding one is one file there plus
  one line in `providers()` (`src/core/hosts/index.ts`), with `generic` last, plus its
  label and hint in setup's `HOSTS` (`src/wizard/setup-flow.ts`).
- **The one place that runs processes:** `src/core/exec.ts`.
- **The release tool:** `scripts/release.ts` ([RELEASING](docs/RELEASING.md)).

## Pull requests and issues

Open an issue first for anything larger than a fix, so the approach can be agreed before
the work. The issue forms ask for `repown --version`, your OS and the output of `repown status`
and `repown doctor`, with placeholders for names and addresses. Pull requests run CI on
all three operating systems, and the template's checklist is the list above. Dependabot
proposes updates to the pinned actions and the npm dependencies weekly; they go through CI
and review like any other pull request.

Found a security problem? Don't open an issue: see [SECURITY.md](SECURITY.md).

## Releasing

Maintainers only: [docs/RELEASING.md](docs/RELEASING.md).

## The demo

`vhs demo/demo.tape` records the sandbox above with [VHS](https://github.com/charmbracelet/vhs).
No GIF is committed yet: VHS hasn't rendered on the machines tried so far.
