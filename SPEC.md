# Spec: the first meet says where you are

## Objective
On first use, repown should show what a mixed machine looks like before anything is set up:
who a clone commits as when repown hasn't pinned it, and which of the clones nearby are yours.
Measured on a real machine (2026-11-28, `repown scan`): 59 clones, 18 owned by the personal
account, only 5 pinned, and 16 of those 18 already carry commits by the work address. The start
screen saw only clones 2 levels down (19 of the 59 sit 3 down), and neither it nor doctor
showed the machine's default identity.

Phase 1 of three (phase 2: triage and batch setup; phase 3: prevention advice). Read-only:
nothing here writes config, global or local, or uses the network.

## Behaviour

### A. The machine default (shared, `src/core/machine-default.ts`)
One read, used by doctor and the start screen:
- `user.name` and `user.email` as a clone with no pin of its own would get them (global,
  then system, includes followed), and the file the email comes from.
- `user.useConfigOnly` (when it is on, a clone with no email of its own can't commit).
- `includeIf.<condition>.path` rules in global and system config: each condition and file.
- Which of `GH_TOKEN`, `GITHUB_TOKEN`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_EMAIL` are set in
  this shell (names only, never values); the guard refuses a push while any is (ADR-011).
- Whether the default email belongs to a recorded account (registry), and whose.

### B. `repown doctor`: a "Machine default" section
After "This machine", before "Accounts":
```
Machine default (what a clone repown hasn't pinned commits as)
  user.name      Octo Cat
  user.email     octocat@example.invalid   (~/.gitconfig)
  belongs to     no recorded account
  useConfigOnly  off: a clone without its own email commits as the address above
  includeIf      gitdir:~/work/ -> ~/.gitconfig-work
```
- An environment variable that is set: `WARN  shell      GH_TOKEN is set: the guard refuses every push while it is`, counted in the closing line's warning tally.
- No default email: `user.email  none (a clone repown hasn't pinned can't commit)`.
- `useConfigOnly` off is information, not a warning: the advice line under it is
  `to make an unpinned clone refuse to commit: git config --global user.useConfigOnly true`,
  printed, never run.
- Exit codes and the verdict are unchanged.

### C. The start screen
- A `Default` row: `commits as <email> · not a recorded account` (or `· octocat's`), and
  `· useConfigOnly off` when it is; `none set` when there is no email.
- A `Shell` row only when a variable is set: `GH_TOKEN set: the guard refuses pushes while it is`.
- The `Clones` row counts the clones not set up that a recorded account owns:
  `59 below this folder: 41 not set up (13 owned by your accounts), 18 set up`.
- Discovery looks 3 levels down, as `repown scan` does by default (amends ADR-024's 2).

## Boundaries
- Read-only, offline. No change to status, setup, the guard, JSON (ADR-014), exit codes.
- Addresses: the default email is shown in doctor and on the start screen, both in your own
  terminal, as status already shows a clone's; never in `scan` (domains only).
- Spawn budgets for setup, use and status unchanged.
- New decision: ADR-033 (amends ADR-024's discovery depth).

## Success criteria
- Tests first for A (sandboxed global config: name, email, include, useConfigOnly, includeIf,
  env), B (doctor's section, the WARN and tally, unchanged exit code) and C (summary rows,
  owned count, depth 3 discovery, a wizard-screens scenario).
- The start screen's read time at depth 3 is measured on a real tree and recorded in ADR-033.
- Docs: HOW-IT-WORKS cards 1 and 14, README, TROUBLESHOOTING, CHANGELOG, CLAUDE.md, ADR index.
