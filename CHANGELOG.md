# Changelog

Every release of repown, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Before 1.0, a minor version may change
commands. How a release is cut: [docs/RELEASING.md](docs/RELEASING.md).

## [Unreleased]

## [0.11.1] - 2026-11-30

### Changed

- `repown new-clones on` asks `Make new clones of <account>'s repositories commit as
  <account>?`, and its preview says that every other repository keeps committing as it
  does today, with your default address, and that a pinned clone keeps its account. The
  old question read as if every new clone would change. What it writes is the same.

## [0.11.0] - 2026-11-30

### Added
- `repown new-clones on [<account>]` makes a clone you have just made commit as its owner's
  account from the first commit (and sign in as it, over https), before repown is run in it. It shows what it
  will add to your global git config and the undo, asks, writes it through git, and checks
  that it worked. `repown new-clones off <account>` removes it, and bare `repown new-clones`
  shows who new clones commit as. The start screen offers it as **Make new clones commit as
  their owner**.

### Changed
- `repown doctor` no longer prints git config to paste. New clones is its own section: one
  row per account, a sentence saying what goes wrong, and the one command that fixes it.
  The closing line names it too (`· new octocat clones don't commit as octocat: repown
  new-clones on`), without changing the exit code. The `useConfigOnly` advice is shown only
  when nothing else applies.
- The top help's command column fits the longest command name.

## [0.10.0] - 2026-11-29

### Added
- `repown doctor` says who a new clone commits as before repown pins it: a `new clones` row
  for each recorded github.com account, as git itself answers for https and ssh URLs. Where
  that is another account's address, it prints a rule to paste once (a small file and
  `includeIf "hasconfig:remote.*.url:…"` sections, git 2.36 or later) so a fresh clone of
  that account's repositories commits as it from the first commit. Nothing is written for
  you, and it is not a warning.
- The start screen points at `repown doctor` under `Default` when the default address is one
  recorded account's and another recorded account owns a clone found there.

### Changed
- The start screen's `Clones` row no longer counts other people's clones as work to do. Once
  one of your recorded accounts owns a clone that is not set up, it shows a line per group:
  how many are set up, how many are `to set up: owned by your accounts`, and how many
  `others` no recorded account owns. **Set up a clone found here** lists the owned clones
  first, each with the account that owns it.
- The setup wizard's prompt library, `@clack/prompts`, is updated from 1.8.1 to 1.9.0.

## [0.9.0] - 2026-11-29

### Added
- The start screen (bare `repown` outside a clone) can set up every clone your recorded
  accounts own in one pass: **Set up the clones your accounts own** shows the clones by
  account, asks once, then runs `repown setup <account> --guard --auto-upstream --no-input`
  in each and ends with a summary that names each clone still in the way of its next push.

## [0.8.1] - 2026-11-29

### Added
- `repown doctor`'s Machine default also says who a clone repown hasn't pinned pushes as:
  the username git sends to github.com (`credential.username`) and the file it is set in,
  and, for a username set for an organisation's path, who clones under it push as instead
  (or that a later entry overrides it).

### Changed
- The advice to make such a clone refuse to commit starts `optional:` (pinning each clone is
  the fix), and shows its file with Windows separators on Windows.

## [0.8.0] - 2026-11-29

### Added
- `repown doctor` shows the machine default: who a clone repown hasn't pinned commits as
  (your global `user.name` and `user.email`, the file the email comes from, and which
  recorded account it belongs to), what git does when no address is set (refuses, with
  `user.useConfigOnly`, or makes one up), and any `includeIf` folder rules. A variable the guard refuses (`GH_TOKEN`, `GITHUB_TOKEN`,
  `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_EMAIL`) set in your shell is a warning. Nothing is
  changed: how to make such a clone refuse to commit is printed, never run.
- The start screen (bare `repown` outside a clone) shows the same default in a `Default`
  row, a `Shell` row when such a variable is set, and counts the clones not set up that one
  of your recorded accounts owns.

### Changed
- The start screen looks for clones 3 levels down, as `repown scan` does, instead of 2.

## [0.7.1] - 2026-11-29

### Added
- `docs/TROUBLESHOOTING.md` lists every message repown and git print, with its fix.

### Changed
- The guard's refusal of commits by another address now ends with the fix:
  `repown reauthor`, which rewrites that branch's unpushed commits as the pinned account,
  asks first, and never pushes.
- `repown use`, when no credential is stored yet, points at `repown doctor --online` to
  check the sign-in (it pointed at `repown doctor`, which can't check it).

### Fixed
- Done on an already set-up clone offered the online sign-in check even when something
  would stop the next push. It now says `sign-in not checked online: the next push will
  fail: …` instead, as after a run.
- Where the push URL names a user other than the pinned account, a rejected or missing
  sign-in suggested a Git Credential Manager sign-in as that user. It now says the URL
  names that user, and to remove it.
- With no credential helper at all, `repown doctor` said it couldn't tell whether
  "nothing" honours the per-clone pin. It now says no helper serves github.com, and how to
  set up Git Credential Manager.

## [0.7.0] - 2026-11-28

### Added
- repown now guides the sign-in until the remote accepts it. In a terminal, when
  `repown doctor --online` finds a refusal, it offers the matching fix, runs it on a yes,
  and checks again: Git Credential Manager's github.com sign-in (your browser opens),
  `repown fix` when gh is the helper (it shows what it removes and asks first), pinning the
  account again, or, for SAML SSO, waiting while you approve the page. Without a terminal it
  prints the verdict and the fix, as before.
- `repown setup` ends by asking to check the sign-in online (one dry-run push, nothing sent),
  with the same guided repair. Its closing line says `done` with `· origin accepts the
  sign-in` only on a pass, and says what is left otherwise. Never asked under `--no-input`.
- `doctor --online` names an SSH key the host refused, a host key ssh doesn't trust yet, and
  a deploy key without write access, each with its fix.

### Changed
- `repown doctor --online` exits 3 when the check couldn't run (offline, no commit, no
  remote), so a script never reads a skipped check as a pass.
- `doctor --online` asks the remote a plain `git push` uses, and describes that remote's
  push URL: its account, helper and SSO link.
- A failed check always names a next step, by credential helper.

### Fixed
- A username in the push URL (`https://octo-work@github.com/…`) other than the pinned
  account was reported as ready, though git signs in as that user. `repown status` and setup
  now report it as blocking the next push, with the `git remote set-url` command that
  removes it.
- A remote that refused only the pushed ref, after signing in, read as a failed sign-in.

## [0.6.0] - 2026-11-27

### Added
- `repown doctor --online` checks the sign-in itself. It runs one dry-run push to origin
  as the clone's account, which sends nothing and skips the pre-push hook. Then it says what
  the host answered, and the fix: a token that was rejected (expired, revoked or wrong) gets the
  Git Credential Manager command to sign in again; an organisation that enforces SAML SSO gets
  the approval link GitHub sent; a sign-in as the wrong account, or an account that can't see
  the repository, is named. Without the flag, doctor stays offline.

## [0.5.5] - 2026-11-27

### Fixed
- `repown fix` said "nothing to undo -- gh is not installed as a credential helper" while
  `repown doctor` reported gh as the helper, when `gh auth setup-git`'s entries sat in a
  file your git config includes (`include.path`, for example `~/.gitconfig.local`). `fix`
  now finds them there, removes them from that file, and its preview names the file.
- A `user.name` or `user.email` kept in a file your global config includes is now shown as
  the machine default by setup and `repown status`.

## [0.5.4] - 2026-10-12

### Changed
- Reading a clone starts up to three fewer git processes (about 75 ms each on
  Windows): the guard's state now comes from the hook location already read, and the
  sign-in and later-push-URL checks share one read of origin's push URLs. Output is
  unchanged.

## [0.5.3] - 2026-10-11

### Fixed
- Setup and `repown status` missed a push's own sign-in when a `url.<base>.insteadOf` or
  `pushInsteadOf` rule put a token in origin's push URL, or when a remote with several URLs
  had the token in one but the last. They now judge every URL git pushes with, and say
  `origin's push URL, as git resolves it, carries its own sign-in` without printing the rule,
  whose name holds the token. A rule that takes a token out is no longer reported.
- The same check printed an `http.<url>.extraheader` key whole, password included when that
  `<url>` held one; such a key is now printed as `an http.<url>.extraheader setting`. A push
  straight to a URL that an `insteadOf` rule gives a token is now found too, named by the key
  that holds the URL.
- With two push URLs for origin, a push could land on one and be refused by the guard on the
  other, and setup and `repown status` said nothing: they read only the first URL's owner.
  They now name a later URL's owner that this clone isn't allowed to push to, with the
  command that allows it.
- A branch that pushes straight to a URL was judged by that URL's owner even when a
  `pushInsteadOf` rule sends the push elsewhere. Setup and `repown status` now say they can't
  tell where such a push lands, name no owner for it, and leave it to the guard.

## [0.5.2] - 2026-10-10

### Fixed
- In Git Bash's mintty without ConPTY, bare `repown` showed status with no word on why the start
  screen or setup never opened. It now notes on stderr that `winpty repown` asks: setup in a
  clone, the start screen outside one.
- Setup's and the start screen's text wrapped by character count, so a line holding
  Chinese, Japanese or Korean characters, or emoji, ran past the frame. It now wraps by the
  columns a terminal draws.
- Typed `repown accounts add` recorded a login setup refuses, overwrote or doubled one already
  recorded, and never said whom this machine is signed in as, all silently. It now warns for each
  (`so setup would not take it (recording it anyway)`, `is already recorded: this replaces its
  name and email`, `signed in as octo-work, not octocat: …`) and still records. A question cancelled
  records nothing and warns of nothing.
- `repown status` said nothing about a push destination owned by someone else when origin's
  own owner already had a warning, though the destination was another remote (a
  `pushRemote` fork): both are now said. Setup's fetch step says `prompts off: a sign-in that
  would ask fails instead`, as it runs.
- A timed-out `git fetch`, `ls-remote` or `reauthor` rebase was reported only when it finished
  on its own: on Windows the `git` on PATH is often a wrapper whose real git kept running (and
  holding the clone's locks) after repown killed the wrapper. A timeout now ends the whole
  process tree on Windows and is reported within seconds everywhere.
- A remote whose name starts with `-` (set by hand in config) could not be fetched by
  `reauthor` or setup, and the advice printed no command for it. git now gets `--` before the
  name, and printed commands read `git fetch "--" <remote>` and `git push -u "--" <remote>
  <branch>`.
- `repown use` printed `push-as:<account>` where it pins no credential (SSH, Azure DevOps,
  another host, no remote). The `identity` line now ends at the address there, and the
  warning reads `credentials on GitHub are not pinned by repown.` (`on this host` for another
  host) instead of `this host credentials are not pinned by repown.`
- The credential pin followed origin's URL as written. A clone that fetches over SSH and
  pushes over https (a `pushurl` or `pushInsteadOf`) is now pinned, and `repown setup` no
  longer offers `use` again there; a clone whose https URL an `insteadOf` sends over SSH is no
  longer reported as pinned (`status` says `not pinned by repown on GitHub`). The credential
  helper `status`, `use`, `doctor` and setup check is the one serving the URL the pin is for,
  and `repown off` also removes the key of origin's URLs as configured.
- In a clone that fetches only some branches (`git clone --single-branch`, `--depth`, or a
  `^refs/heads/<branch>` refspec), a branch pushed from it gets no remote-tracking ref, yet
  `repown use`, setup and status offered the plain `git rebase` over commits that push had
  published. They now say `origin's <branch> is not fetched here (remote.origin.fetch leaves
  it out), so some of these may already be there` and offer the rebase only for the case where
  origin has none of them. Tracking refs are also looked for where the remote's own refspecs
  write them, so a remote fetching into another namespace no longer reads as never fetched.
- `repown reauthor` rewrote commits the destination already had when the clone fetches only
  some branches or a tag had been pushed, so the next push was refused as non-fast-forward. It
  now asks the destination which branches and tags it has, leaves alone what they reach, and
  refuses when a branch there was never fetched here: `origin has commits this clone has not
  fetched (…)`. It now runs in a single-branch clone, where it refused before. A push that
  `pushInsteadOf` or a second `url` sends elsewhere is refused, and `repown use`, setup and
  status make their rebase conditional for it, as they already did for a `pushurl`.
- `repown reauthor` refused in every sparse checkout (`uncommitted changes (or files hidden with
  skip-worktree)`), since sparse-checkout marks the files it leaves out that way. Those files no
  longer count; a skip-worktree file that is on disk, or an assume-unchanged one, still refuses.
  Run from a subfolder, it saw only that folder's hidden files; it now checks the whole clone.
- `repown use` no longer says `No stored credential … the first push signs in` or `gh is still
  the git credential helper, so this pin is not honoured` in a clone where it pins no credential
  (an SSH remote, Azure DevOps, another host): pushes there use that host's own sign-in. Setup
  already said nothing there.
- `repown doctor` in a clone repown pins no credential for (SSH, Azure DevOps, another host)
  diagnosed that host's helper in words about github.com and per-clone sign-in. It now opens
  with a `This clone` section (why origin gets no pin, and the helper serving it, with no
  verdict), then reports on the machine for github.com, as it does outside a clone: no row is
  marked `(this clone)`, and a passing verdict starts `for github.com, `. So gh serving
  github.com now fails there too (exit 1), as it does outside a clone. Helper names and gh's
  active login are drawn escaped.
- `repown --help` lists exit code 130 (setup or the start screen cancelled), describes
  `accounts` as list, record or forget, and `accounts add` says that on GitHub the name and
  email are suggested from the profile through gh.

## [0.5.1] - 2026-10-03

A safety release: account lookups can no longer borrow another account's profile, the start
screen won't ask questions it can't save, and the owner repown names for a push is the one the
push guard checks.

### Fixed
- **Security: a typed login can no longer pull in another account's GitHub profile.**
  `repown accounts add ../user` made the lookup GitHub's own `/user`, your signed-in account,
  and suggested its name and noreply id for a different login. Now only a login spelled the way
  GitHub spells one (letters, digits, `-`, `_`) is looked up, as one URL path segment; anything
  else is recorded as typed with nothing suggested, and a login GitHub can't have (a dot, a
  slash) is named as no account on github.com without asking it. A profile name with control or
  bidi characters is dropped instead of drawn and saved (the name question then says `GitHub
  gives no usable name for …`), the missing-account warning escapes the login, and setup and the
  start screen refuse a login made only of dots.
- The start screen's Record an account checks first that the account list can be saved. When
  it can't be read, or has entries repown can't read, it says why and asks nothing, instead of
  asking four questions and then failing to save (and skipping the "already recorded" check).
- Setup, `repown status`, `repown use`, `repown scan` and the push blockers name the owner your
  pushes really go to, after `pushurl` and git's `url.<base>.insteadOf` / `pushInsteadOf`
  rewrites, the same owner the pre-push guard checks, with the host of that same URL. Before,
  they read the configured URL and could say a push was fine that the guard then refused, or
  warn about an owner the push never reaches. `scan --format json`'s `owner` and `host` now
  describe that push URL (the same values unless pushes are rewritten).

## [0.5.0] - 2026-10-03

The start screen (bare `repown` outside a clone) now records and removes accounts without
leaving its frame, and warns before you pin a clone to someone else's GitHub account. Every
command repown prints for you to copy now pastes correctly in sh, bash, zsh, fish, PowerShell
and cmd. `status`, `doctor` and the pre-push guard are faster on Windows.

### Added
- **Remove an account** on the start screen: pick a recorded account, read what stays (clones
  pinned to it keep their settings and the push guard), and confirm. It runs
  `repown accounts remove`, and the start screen comes back without it (ADR-028).
- **A warning before you record someone else's GitHub account.** When gh or Git Credential
  Manager is signed in to github.com as other accounts only, the name question in setup and on
  the start screen says so: `signed in as octo-work, not octocat: if octocat isn't your
  account, go back; otherwise the first push asks you to sign in as it`. A login that exists
  can still be a stranger's, and its noreply address would link your commits to them. Nothing
  is refused (ADR-028).
- `repown accounts add <login>`, when it asks, warns when github.com has no account by that
  name (a typo) or the name is an organisation. It still records the account, and says nothing
  when GitHub can't be asked.

### Changed
- **Record an account on the start screen asks everything in its frame**: the login, where it
  is hosted, and the commit name and email, prefilled from GitHub (name, noreply address), with
  Back on each. It then runs `repown accounts add` with every answer as a flag, so the bare
  `Commit name` / `Commit email` prompts are gone. A login already recorded is refused, and in
  setup and on the start screen a login github.com doesn't know, or an organisation, is named
  on the name question, so a typo can be fixed before anything is recorded.
- **The start screen comes back** with a fresh summary after Record an account, Remove an
  account, Check this machine or Stop gh serving credentials. Quit, Esc or Ctrl-C leave it
  (ADR-028).
- **Prefilled answers say where they came from**: `GitHub shows no name for octocat, so this
  is the login`, and `prefilled with the private address GitHub gives octocat` instead of a
  `1234+` example beside the real address. This machine's own identity reads `your default git
  name here is …: use it only if this account does too`.
- **The wizard is easier to read in colour**, with nothing to set: the title is a cyan badge,
  summary values are bold cyan, commands are cyan, and setup's closing line leads with a green
  ✔ (done) or a yellow ▲ (the next push will fail). On a terminal that can't draw Unicode
  (Windows' classic console, the Linux console) the marks are `+` and `!`. Without colour (a
  pipe, a log, `NO_COLOR`) the output is exactly as before. `repown accounts add` prints its
  next command, `repown use <account>`, in cyan the same way (ADR-027).
- A question's note (this clone's current account, what the history holds, what GitHub said
  about a login) is drawn inside that question, under its hint, instead of as a line above it
  that read as part of the previous answer. Plain prompts already did this.
- Commands setup and the start screen show for you to copy start with `$ ` instead of `> `:
  pasted whole, `>` was a redirect in every shell and left an empty file named `repown`
  (ADR-027).
- **Faster on Windows:** `repown status`, `doctor`, `scan`, the pre-push guard, the start
  screen's read of each clone and setup's first read take each git config scope in one read
  instead of one process per key. One `repown status` in a clone went from 68 processes to 38,
  about a third faster (ADR-029).

### Fixed
- **Security: pasting a command repown printed can no longer run part of it as code.** A value
  no quoting keeps literal in every shell (`$`, a backtick, `"`, `%`, `!`, a curly double quote,
  a control character, an escaping backslash) used to get a single-quoted command, and pasted
  into PowerShell or cmd part of it ran. A remote's owner made of such text could do that
  through the allow-owner advice of the guard, `status` or `use`. repown now says to add it by
  hand, shows `[value not safe to paste]` in a command it runs itself, and prints the owner
  with control and bidi characters escaped.
- **Copyable commands paste correctly in cmd and PowerShell as well as POSIX shells**: a value
  with a space or an apostrophe is in double quotes (`--name "Octo Cat"`, on every OS), a
  GitHub noreply address and a URL are no longer quoted, a leading `@` and a dashed word with
  `.` or `:` are quoted (PowerShell read them as a splat, or split them), and the `--` before a
  dashed login is `"--"` (PowerShell dropped a bare one).
- On a terminal that can't draw Unicode (classic Windows cmd), a text question's hint lines
  drew a `│` beside a gutter of `|`. They now use the same bar as the rest of the frame.
- `type < to go back` no longer breaks across two lines; when it doesn't fit after the hint,
  it takes a line of its own.

## [0.4.0] - 2026-09-30

### Added

- `repown reauthor [--yes]`: gives this branch's unpushed commits by another address
  the pinned identity. It fetches the push destination first, rewrites only commits
  no remote has (from the oldest one by another address), refuses on a merge in that
  range, uncommitted changes, identity overrides or a destination it can't fetch,
  runs without hooks, keeps a backup ref, prints the undo, and never pushes (ADR-026).
- `repown setup --repoint` and `--fetch`, which Recommended answers Yes where they
  apply. Repoint: where the branch pushes to a URL naming the same repository as a
  remote, setup points it back at that remote (`git config --local <key> <remote>`);
  the URL, which can carry a token, is never printed. Fetch: where commits by another
  address wait behind a remote never fetched, setup fetches it first (prompts off),
  so the count and the rebase advice are right; a failed fetch is a warning (ADR-026).
- `repown setup --reauthor`: where unpushed commits carry another address, setup
  asks (default No, in Recommended too) whether to re-author them as the account,
  and runs `repown reauthor --yes` as its last step. Like `fix`, Enter at the review
  is Decline and at the step is Skip. An already set-up clone offers **Re-author
  them** on its first screen (ADR-026).

### Fixed

- `repown use` and setup's review no longer advise `git rebase --root` for commits a
  never-fetched remote may already have. Where the branch's push destination has no
  remote-tracking refs, pushes elsewhere than it fetches from, or is a URL or a name with no
  remote, they say so, say how to fetch and count again where there is a remote to fetch,
  and offer the rebase only for when the destination has none of those commits. The URL
  is never printed (ADR-025).
- `repown setup` no longer says `done` when the next push would fail. It names what is in
  the way, first among the review's notes, on the already-set-up screen, and in its closing
  line (`set up for <account>; the next push will fail: …`): commits the guard will refuse,
  a sign-in in the push URL, identity or token variables, `author.email` in config, a
  destination owner, a diverged branch, a missing upstream, a detached HEAD (ADR-026).
- With the guard off, setup and status still name commits by another address, a
  destination owner and `GH_TOKEN`, but as a warning (`the guard is off, so …`): they no
  longer stop `done` or `ready` (ADR-026).
- `repown status` no longer says `ready` when the next push would fail. It prints what is
  in the way first among its warnings (`WARN push`), and ends `the next push will fail: …`;
  the exit code is unchanged (ADR-026).
- The re-author advice says `or pin that address` only when one address made them all.
- The suggested `git rebase` starts at the parent of the oldest commit by another address,
  not the oldest unpushed one, so your own commits before it are never rewritten.

## [0.3.0] - 2026-09-29

### Changed

- In a terminal, bare `repown` outside a clone, or in a bare repository, opens a
  start screen. It shows the accounts on this machine, whether gh serves git's
  credentials, and the clones found up to 2 levels below, then offers the next
  command. Nothing changes until you pick one. Quit exits 0; Esc or Ctrl-C exits
  130. With stdout redirected, a clone still prints status, and outside a clone it
  still prints help (exit 0). Without a terminal on stdin or stderr, it is still
  status.
- The start screen draws its summary inside its frame, and closes that frame with
  the command it is about to run. Show help closes with `> repown --help`, then
  prints the help. Inside a clone, bare `repown` draws its opening sentence inside
  setup's frame. Typing `<` at Record an account's login question returns to the menu.
- The start screen looks inside a directory whose `.git` git refuses, with the levels
  it has left, and does not search a bare repository for clones. Account names, and
  the folder in the title, show control characters as escapes.

## [0.2.0] - 2026-09-28

### Added

- `repown setup`: a guided setup of the clone you're in. It asks which account owns
  it (and records a new one), whether this clone may push to origin's owner, whether
  to turn the guard on, whether to push branches without `-u` (git 2.37+), whether to
  switch gh or sign the account in to gh, and whether to stop gh being git's
  credential helper (`fix`, machine-wide). The review lists only steps that would
  change something, nothing changes until you choose Run, and the run ends by listing
  what changed in the clone and on the machine.
  - **Recommended** (the default) asks only what it must and fills in the rest; the
    steps still show in the review, where you can change any answer. **Step by step**
    (`--step-by-step`) asks every question, then confirms each step (Yes, Skip or
    Stop) before running it.
  - The first question lists the accounts it can already see (origin's owner, gh's,
    Git Credential Manager's) and suggests the one that owns the repository.
  - Every question is also a flag, and `--no-input` runs it from a script. Exit
    codes: 0 done or already set up, 1 declined or can't start, 2 for flags that
    don't fit, 130 on Esc or Ctrl-C, and a failed step's own code.
  - A clone that is already set up opens on **This clone is already set up**, with
    Done, Use another account, and a gh option when gh acts as someone else.
  - In a plain terminal it asks with numbered choices.
- `repown use <account> --gh` signs the account in to gh when gh doesn't list it
  (in a terminal, gh 2.40 or later).
- `repown use` warns about commits on the branch that no remote has yet and that
  another address authored, which the guard would refuse, and prints the rebase that
  re-authors them. Setup's review notes the same.
- `repown guard on` warns when it runs from npx's cache, because the hook would call a
  temporary copy that later disappears.
- One optional runtime dependency, `@clack/prompts` 1.8.1, pinned and locked by the
  `npm-shrinkwrap.json` that now ships. Only `repown setup` loads it, never the
  pre-push hook; where it can't load, setup falls back to plain prompts.

### Changed

- In a terminal, bare `repown` in a clone always opens `repown setup`, set up or not.
  Outside a clone it shows help; without a terminal, or with output redirected, it
  still prints status, so scripts and CI get the report.
- `repown status` says what it shows: a title, the clone's path and branch, "This
  clone" and "This machine" groups, the branch's upstream, whether the account is
  recorded, and a closing count. The verdict comes first. gh acting as another
  account is an optional note, not a warning, and it names a gh fix that works.
- `repown doctor` shows each account's readiness for git and for gh, and ends with
  one verdict line. The SSO reminder is one sentence naming the host.
- On Windows, `status` and `doctor` show paths with backslashes.
- Docs: the README starts with `repown setup` and keeps what a new user needs.
  Configuration moved to docs/CONFIGURATION.md, and the FAQ and the comparison with
  other approaches to docs/FAQ.md. SECURITY.md explains private reporting.

### Fixed

- `repown help scan` said `--emails` dropped the counts; it keeps them and shows
  exact addresses instead of domains.

## [0.1.1] - 2026-09-25

- Fixed: `repown use -` (and `accounts add -`, `accounts remove -`, `scan -`) is a
  usage error again. 0.1.0 read the bare `-` as a name and pinned an account called
  "-".
- Unknown commands and actions now say which `repown help` to run.
- Published from GitHub Actions through npm trusted publishing, with provenance.

## [0.1.0] - 2026-09-25

- First release on npm: `npm install -g repown`.
- `repown use <account>` pins a clone to one account: repo-local `user.name`,
  `user.email`, `repown.account`, `user.useConfigOnly`, and the credential username
  where it was measured (GitHub; not Azure DevOps).
- `repown guard on | off | status` manages a `pre-push` hook that refuses commits
  authored or committed by anyone else, pushes to a foreign destination owner, and
  pushes with identity-overriding environment variables set.
- `repown status`, `repown doctor` and `repown fix` show and repair what serves
  credentials on the machine.
- `repown accounts list | add | remove` keeps the per-machine account registry.
- `repown scan` audits every clone under a directory; `--format json` is a stable
  contract for scripts.
- Runs on Node 20+ on Windows, macOS and Linux, with zero runtime dependencies.

[Unreleased]: https://github.com/makubexD/repown/compare/v0.11.1...HEAD
[0.11.1]: https://github.com/makubexD/repown/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/makubexD/repown/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/makubexD/repown/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/makubexD/repown/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/makubexD/repown/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/makubexD/repown/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/makubexD/repown/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/makubexD/repown/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/makubexD/repown/compare/v0.5.5...v0.6.0
[0.5.5]: https://github.com/makubexD/repown/compare/v0.5.4...v0.5.5
[0.5.4]: https://github.com/makubexD/repown/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/makubexD/repown/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/makubexD/repown/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/makubexD/repown/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/makubexD/repown/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/makubexD/repown/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/makubexD/repown/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/makubexD/repown/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/makubexD/repown/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/makubexD/repown/releases/tag/v0.1.0
