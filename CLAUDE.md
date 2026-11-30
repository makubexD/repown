# CLAUDE.md

`repown` lets one machine use several git accounts without switching: each clone is pinned
to its own account (repo-local `user.name`, `user.email`, `repown.account`,
`credential.<host>.username` where measured, `user.useConfigOnly`), and a `pre-push` hook
refuses commits authored or committed by anyone else.
Docs, one purpose each:
- README.md: the user view (what, why, install, commands). test/docs.test.ts checks the
  commands, options and links in every doc but CHANGELOG, and the citation form (ADR-0NN), but
  not sample output or behaviour claims: check those against the code yourself.
- docs/HOW-IT-WORKS.md: every scenario with diagrams; update its card when behaviour or
  output changes.
- docs/CONFIGURATION.md: environment variables, the registry, per-clone keys, scripts and
  JSON. docs/FAQ.md: short answers and the comparison with other approaches. The README
  keeps only what a new user needs and links to these.
- CONTRIBUTING.md: the human contributor guide (running from a clone, the demo sandbox).
  SECURITY.md: reporting, and what the guard refuses vs reports.
- docs/RELEASING.md: how a version reaches npm. CHANGELOG.md: what changed, for users.
- **docs/decisions/: one ADR per decision, many measured empirically. Read the relevant
  ADR before changing behaviour.** Cite them as `ADR-0NN`. A new decision is a new ADR;
  a reversed one is superseded, never deleted or rewritten. A case a new ADR leaves
  unmeasured also goes into docs/decisions/README.md's Residual risks.
- docs/TROUBLESHOOTING.md: every message the user sees, with its fix and its card.

## Commands

    npm test                             # node --test "test/*.test.ts" (no framework)
    node --test test/guard.test.ts       # one file
    node --test --test-name-pattern="<regex>" test/guard.test.ts   # one test
    npm run build                        # tsc -> dist/, then type-checks test/ and scripts/ too; the only static check (no lint)
    node src/cli.ts <args>               # run from source, no build needed

Releasing: [docs/RELEASING.md](docs/RELEASING.md). Bump versions only through `npm run release:*`
(or `npm version` for a prerelease, as RELEASING's card 2 says), never by editing package.json: the hooks date CHANGELOG.md and the tag must match (ADR-015).

Developing needs Node 22.18+; the package targets Node 20+ (ADR-010). CI runs Linux,
Windows and macOS, so watch path separators, `.exe`, `process.platform` and line endings.

## Hard rules

- **Strip-only TypeScript:** no enums, namespaces or parameter properties. Relative imports
  end in `.ts`.
- **One runtime dependency, optional:** `@clack/prompts`, imported only by `src/wizard/clack.ts`,
  which `repown setup` and the start screen load through `choosePrompter`, by a dynamic
  `import()` (ADR-016). Nothing else may import the package; `guard check` never does. Add no other. The lockfile is `npm-shrinkwrap.json`,
  and it ships.
- **No names or email addresses in the repo.** Use `octocat`, `octo-org`, `octo-work` and `*.example.invalid`. The
  one exception is the owner's GitHub handle, which a public repo's URL, package.json
  and LICENSE can't avoid.
- **`src/core/exec.ts` is the only place that spawns processes.** It never writes to the
  console, and a non-zero exit resolves rather than rejects (`git config --get` exits 1
  for "not set"). Always `shell: false`. `run` returns the child's output and never shows
  it (credential helpers print live passwords). `inherit` hands the terminal to the child
  (`stdio: 'inherit'`) and is used only for `gh auth login` and GCM's `github login`
  (the guided sign-in repair, ADR-032), only in a terminal: repown
  never sees what the child prints, so no credential passes through repown. A spawn error
  such as ENOENT resolves as not installed, for both. At a timeout `run` ends the child (on
  Windows its whole tree, `taskkill /T /F`) and resolves 3 s later even if something the child
  started still holds the pipes; once the child exits, the same 3 s apply (ADR-026). A remote name in git's argv or in a printed command
  goes through `positional` (`src/core/shell.ts`), which puts `--` before a leading `-`.
- **Every `git log` passes `--no-show-signature`.** `scan` runs it in repositories
  it merely found, and their config can set `gpg.program`.
- **A skipped check must never look like a passed one.** Failures that are answers
  ("gh could not be queried") are a `Result` (`src/core/result.ts`), never null or empty.
- **Severity (ADR-011):** the guard refuses only what's irreversible (a foreign author,
  committer or tagger, a wrong destination owner, no pinned identity, commits it can't
  read, `GH_TOKEN`/`GITHUB_TOKEN`/`GIT_*_EMAIL` set). It ignores credential and gh problems; `repown` and
  `repown doctor` report those.
- **Credential pinning is claimed only where it was measured.** An empty `credentialKeys()`
  means "can't pin", never a guess. Azure DevOps is deliberately unpinned (ADR-009).
- `.claude/rules/code-quality.md` applies: functions ≤20 lines, ≤4 params, no
  commented-out code.

## Non-obvious structure

- `src/program.ts` holds the command table. `src/cli.ts` imports it and starts the program;
  importing `cli.ts` runs repown, so the start screen's Show help loads that same table from
  `program.ts`. `src/ui/dispatch.ts` dispatches it, and the release tool (`scripts/release.ts`)
  reuses it. `chooseDefault` may return a command name, `'help'`, or a runner
  (`() => Promise<number>`), and dispatch uses that exit code. With no arguments,
  `src/commands/start.ts` returns a runner for setup (it passes the lead to `runSetup`
  through `SetupDeps.lead`), a runner for the start screen (`src/wizard/home-run.ts`),
  status, or the top help. Any argument skips that. `--help` is intercepted before a
  command's `run()`, so help never has side effects. A command declares its options in
  `src/commands/<name>.ts`, and `src/ui/help.ts` renders help from that same declaration, so
  help can't drift from the parser.
- Adding a host: one provider file in `src/core/hosts/` plus one line in `providers()`
  (index.ts), `generic` last, plus its label and hint in `HOSTS` (`src/wizard/setup-flow.ts`).
- The hook (`src/core/guard/hook.ts`) is LF-only. It calls the installed CLI's absolute path,
  falls back to PATH, and refuses if neither runs. Its location is where git runs hooks
  (`rev-parse --git-path hooks`, which honours `core.hooksPath`), never a hardcoded `.git/hooks`.
  Don't add `--path-format`: git before 2.31 echoes it back and exits 0.
- `check.ts` inspects the author and committer of every commit in the pushed range read from
  stdin (excluding what the remote already has), and every tagger, not the current config.
- The owner shown anywhere (`inspectRepo`'s `owner` with its `ownerProvider`, push-state's
  destination) comes from `Git.remotePushUrl` (`git remote get-url --push`), the URL the hook
  receives; `provider` and `url` follow the configured fetch URL. `credentialKeys`,
  `credentialUrl`, `credentialHost` and `helper` follow every URL git fetches or pushes origin
  with (`remote get-url --all`, with and without `--push`), and claim nothing when git can't
  list them (ADR-009). push-state's sign-in and later-URL checks share one `remote get-url
  --push --all` read, falling back to the configured values when git can't list them. A push
  straight to a URL goes through `rewrittenUrl` (`ls-remote --get-url`), which applies no
  pushInsteadOf: when a pushInsteadOf value prefixes that URL, push-state says it can't tell
  (`rewritable`) rather than copy git's rules (ADR-026).
- `src/core/blockers.ts` holds what stops the next push, read once and shared by `repown
  status`, setup's review and settled screen, and setup's closing line (ADR-026). Setup's last
  step (the online sign-in check) runs only when nothing there blocks.
- `src/core/machine-default.ts` reads who a clone repown hasn't pinned commits as: git's
  effective config, read from a fresh folder outside any repository, so the XDG file and
  `-c`/`GIT_CONFIG_*` count while no clone's config or `includeIf` folder rule does (a
  `--global` read misses the XDG file when `~/.gitconfig` exists: measured). Also
  `useConfigOnly`, `includeIf` rules, `EMAIL`, and the variables the guard refuses
  (`hostileSet`, names only). doctor and the start screen show it;
  nothing writes it, and global config is never written (ADR-033).
- `src/core/new-clones.ts` asks git who a new clone of each recorded github.com account's
  repository commits as (ADR-036): `Git.emailWithRemote`, one read-only
  `git -c remote.<name>.url=<url> config --get user.email` per URL form, from
  `outsideAnyRepository` (the same fresh folder the machine default is read from). git
  applies its `includeIf "hasconfig:remote.*.url:…"` rules to that remote, so repown never
  copies git's pattern matching. `repown doctor` and `repown new-clones` call it; the start
  screen's pointer under `Default` starts no process.
- `src/core/new-clones-rule.ts` is the only code that writes that rule (ADR-037): a new
  `~/.gitconfig-<login>` file (through `git config --file`) and one `includeIf` rule per
  wrong URL form in the global git config (`git config --global`, which appends, so the
  rule is read last: measured). `planRule` is read-only and names why it can't; `applyRule`
  asks git again afterwards and takes back what THAT RUN wrote when the answer is still
  wrong (a rule that was there before is never removed, only moved to the end);
  `removeRule` takes back only rules the global file itself holds (`Git.globalValues`,
  never through `include.path`), and the file only while it is the three keys repown writes
  and no rule in any file git reads still includes it (`Git.effectiveEntries`). A read that
  fails is an error, never "nothing there": `git config` exits 1 both for "not set" and for
  a file it can't open, and only a silent 1 is "not set". The command claims only the
  address it asked git about, never the sign-in.
  `repown new-clones on|off` previews and asks first,
  as `repown fix` does; nothing else may write global config. `src/commands/new-clones-report.ts`
  prints the New clones section for both doctor and bare `repown new-clones`.
- `src/core/reauthor.ts` is the only code that rewrites history: it fetches the destination
  first, rewrites only what no remote has, writes a `refs/repown/backup/…` ref first, and
  never pushes (ADR-026).
- `unpushed.ts` counts against remote-tracking refs, so its rebase advice depends on
  `push-destination.ts`: a push destination no tracking ref reaches is unknown, and the
  rebase is then conditional. `FETCH_HEAD` is no proof of a fetch; a failed one writes it (ADR-025).
- `src/ui/format.ts`: payload (`pass`/`line`/`field`) goes to stdout; `warn`/`fail`/`detail`
  and prompts go to stderr. `noted` is optional advice on stderr, in the same columns as
  `warn`, dim when that stream has colour. `displayPath` shows Windows separators on Windows
  and leaves any other path unchanged; status uses it for the clone path and doctor for the
  Git Credential Manager path. Colour is decided per stream. Decoration (`marked` for ✔/▲,
  `accent` for cyan) returns the text unchanged where that stream has no colour: never add a
  mark to plain output by hand (ADR-027). `unicodeTerminal` copies clack's
  `isUnicodeSupported`; test/format.test.ts compares the two in every terminal clack tells apart.
- Read-only commands (`status`, `doctor`, `scan`, `guard check`, the start screen's clone read,
  setup's `readContext`) read config through `snapshotOf(git)` (`src/core/config-snapshot.ts`):
  one `git config [--scope] --list -z` per scope answers the plain getters (ADR-029); global and system reads (and lists) pass `--includes`, local ones never do (ADR-030). Never hand a
  snapshot to code that writes config; it throws. Booleans, URL matches, origins and `configValues` (`--get-regexp -z`) still go to git.
- `--format json` (`scan`, `accounts list`) is a stable contract for scripts; the text
  layout isn't. Renaming a JSON field is breaking (ADR-014).
- `src/wizard/` is `repown setup`: `engine.ts` owns Back, the review loop, the opening
  review (a settled clone's first screen, before any question) and resume (Use another
  account, or the gh option, continues from there), and draws nothing. Its `Prompter.show`
  draws lines of information inside the frame (clack: a log line in the gutter; plain:
  indented two spaces). `setup-flow.ts` is pure and turns answers into existing commands'
  argv; `setup-context.ts` reads the clone once, read-only; `setup-run.ts` runs each
  command's own `run()`, never a copy; `review-text.ts` holds the words both prompters
  (`plain.ts`, `clack.ts`) share, and wraps them to the window (within the widths clack
  wraps at itself). The start screen is the same folder: `home-context.ts` reads
  (read-only), `home-flow.ts` is pure, `home-text.ts` holds the words, and `home-run.ts`
  draws through the Prompter (`show`, `choose`) and runs each action's own `run()`.
  The `Clones` row, the setup hint and the clone list split the clones not set up into those
  a recorded account owns and the others (`pendingSplit`, ADR-035); with nothing owned, or a
  registry that could not be read, the row is the old single line.
  Record an account first refuses an account list it couldn't save (`writeProblem`,
  `registry.ts`), then asks setup's own new-account steps (`loginStep`, `profileSteps` in
  `setup-flow.ts`) through the engine's `runFlow`, then runs `accounts add` with every
  answer as a flag; never a second copy of those questions. Set up the clones your accounts
  own (ADR-034) runs setup's own `run()` in each owned clone (`batchArgv` in `home-flow.ts`),
  then reads each one's first blocker through setup-run's `firstBlocking`. Once fix, doctor,
  `accounts add` or `accounts remove` has run, failed or not, the screen opens again and re-reads (ADR-028); setup, help and Quit end it.
- `repown doctor --online` (`src/commands/doctor-online.ts`) is repown's only sign-in check over the network:
  one `git push --dry-run --no-verify` to the remote a plain push uses (`Git.signInProbe`), its
  whole stderr read by `classifySignIn` (`src/core/signin-check.ts`), and described from that
  remote's push URL. A read is no check: a public repository answers `ls-remote` without the
  credential. Never call it from the push path or from status (ADR-031). Setup calls it only as
  its asked last step, in a terminal, never under `--no-input` (`src/wizard/setup-signin.ts`).
  In a terminal a FAIL goes through the guided repair (ADR-032): `repairFor`
  (`src/core/signin-repair.ts`, pure) picks the one offer, `guideSignIn`
  (`src/commands/signin-guide.ts`) loops through a `GuideIo`, and `signin-terminal.ts` runs
  each repair through its own command's `run()` (`repown fix` without `--yes`, so it previews
  and asks), or `gcmGithubLogin`. Every repair but the SSO wait is tried once.

## Tests

- Anything touching git uses `sandbox()` from `test/helpers.ts`. It isolates
  `GIT_CONFIG_GLOBAL`/`GIT_CONFIG_SYSTEM`, the registry (`REPOWN_CONFIG_DIR`) and gh's accounts (`GH_CONFIG_DIR`), and clears `GIT_DIR`, `GIT_*_EMAIL`, `GH_TOKEN`
  and friends, so neither the machine's config nor the shell running `npm test` leaks in.
  It also clears `NO_COLOR`, `FORCE_COLOR`, `CLICOLOR`, `CLICOLOR_FORCE`, `COLORTERM` and `TERM`.
  Its repository is a copy of one initialised once per process (cheaper than a `git init` per test),
  so a test that needs another starting state changes its own copy, never the template.
  It sets all this in `process.env`, so the tests inside one file must not run concurrently.
- `plainTerminal()` clears those same six in a file that does not use `sandbox()`.
  A test that wants colour sets it explicitly.
- `test/fake-exe.ts` compiles the fake `gh.exe` and `git-credential-manager.exe` once
  per process and reuses that build; tests put its folder on `PATH` (`fakeExeDir`), never a copy
  in a sandbox (Windows can keep a new .exe locked, and the sandbox can't be deleted).
- Guard tests build foreign-authored commits with `git commit-tree`, which doesn't move HEAD.
- `test/wizard-screens.test.ts` plays `repown setup`'s real screens with key presses
  (`play()` in `test/setup-fixtures.ts`), including the opening review and resume from it,
  the start screen (the summary in the frame, the hand-over line, Show help, Back from
  the login question, the signed-in note H20, Remove an account H21) and the setup lead inside
  the frame (F5, F6, F8). Add a scenario
  when a screen changes.
- `test/new-clones.test.ts` (the probe) and `test/new-clones-rule.test.ts` (`repown
  new-clones on|off` through the real entry point) give each test its own home folder
  (`ownHome` in `test/new-clones-helpers.ts`), since the rule's path is `~/…`: never let one
  write under the real home. They check what a fresh clone commits and signs in as, and
  that `off` leaves the global config byte for byte as it was, on every OS CI runs.
- `test/home.test.ts` covers the start screen's read, summary lines, menu, and discovery
  (a refused `.git` at any depth, a bare repository that is not walked).
- `test/format.test.ts` checks `displayPath` and which streams are coloured. `noted` is
  what prints the gh NOTE on `repown status`.
- `test/spawn-budget.test.ts` counts the git processes `setup` (in a fresh clone), then `use` and
  `status` start (through `test/fixtures/count-spawns.ts`, loaded with `--import`; GCM's
  `git --exec-path` probe is left out, since it depends on PATH). Each budget is exact, the same
  on every OS CI runs: it fails when a count drops too, so lower the budget; raising one needs
  a reason in ADR-029.
- `test/config-snapshot.test.ts` reads every config key, in every scope, through a plain `Git`
  and a `ConfigSnapshot` and compares (ADR-029); add a case when a getter or git's rules change.
- Split test files share their helpers through `test/<name>-helpers.ts` (moved, not copied).
- `test/paste.test.ts` runs printed commands through every shell present (sh, bash, dash,
  zsh, fish, pwsh, powershell, cmd) against npm-shaped probes. Build any copyable word with
  `shellWord` or `copyableCommand` (`src/core/shell.ts`), never by hand; null means no
  quoting is safe in every shell, so print no command.
- `test/cli.test.ts` (and `cli-*.test.ts`, split off by suite) spawns the real entry point. Keep `guard check --remote "$1" --url "$2"`
  (hooks already on disk) and `--remote="$1" --url="$2"` (new hooks) working.
- `test/docs.test.ts` checks the README against `repown --help` and `repown help <group>`.
  It fails when a command or user-facing action is missing from README.md (as
  `repown <group> <action>` or in a `repown <group> a \| b` list), or when the README shows
  one help doesn't advertise, hidden aliases like `guard enable` included, or passes an
  `--option` that command's help doesn't declare. An action whose help summary says
  "not for direct use" (`guard check`) is exempt. The same command/action/option check
  runs on every other doc, and every relative link and `#anchor` in README.md, CLAUDE.md,
  CONTRIBUTING.md, SECURITY.md and docs/ must resolve. It also fails on any section-sign or `DECISIONS` file citation
  left in docs, src/ or test/.
- Traceability, in the same file: every option help declares must appear in some doc, every
  variable in help's Environment block in docs/CONFIGURATION.md, and every command/action
  in CONTRIBUTING.md's "Where each feature lives" map, whose `src/` paths must exist.
