# ADR-033: The first meet says where you are

**Status:** Accepted. Amends ADR-024's discovery depth (2 levels, now 3), and reverses the
start screen's choice to read the global identity only for Record an account (#18).

## Context

repown's first contact is `repown doctor` (from any folder) or bare `repown` outside a clone
(the start screen, ADR-024). Neither said who a clone repown hasn't pinned commits as, and
the start screen counted clones without saying which were yours.

Measured on a real two-account machine (2026-11-28, `repown scan` of one workspace folder):

- 59 clones. 18 owned by the personal account, 26 by other people, 15 with no remote.
- Of the personal account's 18, only 5 were pinned and 4 had the guard on.
- 16 of those 18 already carried commits by the work address in their history; 13 of those
  16 were still unpinned. The global identity was the work identity, and
  `user.useConfigOnly` was not set, so every new clone kept doing the same.
- 19 of the 59 clones sat 3 levels down (`<group>/<subgroup>/<repo>`), 5 of them personal.
  The start screen, at 2 levels, never listed them.

## Decision

- **The machine default is git's own answer, read once, read-only**
  (`src/core/machine-default.ts`): `user.name`, `user.email` and the file it comes from,
  `user.useConfigOnly`, every `includeIf.<condition>.path` rule, whether `EMAIL` is set, and
  which of the variables the guard refuses are (`hostileSet`, names only). It is read without
  a scope from a fresh, empty folder outside any repository: no clone's own config and no
  `includeIf` folder rule applies, so doctor in a clone and the start screen outside one agree,
  and the XDG file and values set for every command count as git counts them.
- **`repown doctor` shows it** in a "Machine default" section, with the recorded account the
  address belongs to, and what git does with no address. How to make such a clone refuse to
  commit is printed, never run, and repown never writes global config. A variable the guard refuses is a WARN by name and
  counts in the tally. Exit codes and the verdict are unchanged (ADR-011: report, not refuse).
- **The start screen shows it** in a `Default` row (and a `Shell` row when a variable is set),
  and its `Clones` row counts the clones not set up whose push URL's owner is a recorded
  account. That read happens on every round, like the rest of the summary; it is four config
  reads, which outweighs the saving #18 made by deferring the identity to Record an account.
- **Discovery looks 3 levels down**, as `repown scan` does by default.
- **The address is shown** on both: they print to the user's own terminal, as `repown
  status` already prints a clone's. `repown scan` keeps to domains and counts.

## Measurements

What git does with a clone that has no email of its own (git 2.50.1.windows.1, 2026-11-28):

- A default `user.email` (global, system, XDG or included) is used, whatever
  `user.useConfigOnly` says: `useConfigOnly` only stops git guessing.
- No default address and `useConfigOnly` off: git commits as `EMAIL` when that is set,
  otherwise as an address made up from the user and host name ("configured automatically").
- No default address and `useConfigOnly` on: git refuses the commit.
- `git config --global` reads only `~/.gitconfig` when it exists, so an email kept in
  `~/.config/git/config` beside it is missed, while git's own read, and commits, use it.
- (2026-11-29) Which `credential.<url>.username` git sends, measured with `git credential fill`
  and a real push to a local server answering 401: every entry whose URL matches applies, the
  path included (an organisation's `https://github.com/<org>`), in the order git reads config,
  and the last wins: not the most specific, as `git config --get-urlmatch` would pick.
  `credential.useHttpPath` decides only whether the path reaches the helper. A clone's own
  pin is local config, read after global and system, so it wins over every global entry.
  (A first probe here read the path-scoped entry as unused: its clone had a local pin, read
  last, which hid the ordering.) Doctor shows the last path-free entry as who such a clone
  pushes as, and each organisation's entry as who clones under it push as instead, or as
  overridden when a path-free entry is read after it.
- Inside a clone, a `--global --includes` read applies `includeIf "gitdir:…"` rules for that
  clone; from a folder outside any repository none applies.

The start screen's read of that folder, warm, alternating builds (Windows, 2026-11-28):
depth 2 found 40 clones in 4.3-4.5 s; depth 3 found 59 in 6.1-6.5 s. That is about 0.11 s per
clone either way, so the cost follows the clones found, not the depth. The first, cold run
was slower for both (10 s and up). `Reading this folder` shows while it reads.

## Alternatives considered

| Alternative | Why not |
| --- | --- |
| Set `user.useConfigOnly` or change the global identity for the user | repown pins per clone and never writes global config (ADR-017): a global change reaches every repository at once. The command is printed. |
| Show the history (commits by other addresses) on the start screen | One `git log` per clone; `repown scan` already reports it. Phase 2 (triage) can read it for the clones it offers to set up. |
| Search the home folder's usual places (`~/code`, `~/source/repos`) | Changes the start screen's "below this folder" meaning. Kept for a later phase, with `maintenance.repo` and other lists git keeps. |
| Count clones owned by any account GCM or gh is signed in to | Needs gh and GCM on every round (slow). The registry is already read. |

## Consequences

- A first `repown doctor` names the root of mixed-identity commits, the default address, and
  whose it is.
- The start screen is about 0.1 s slower per clone it newly finds; a folder with hundreds of
  clones below it takes correspondingly longer, as `repown scan` does.
- Phase 2 (triage and setting up the owned clones in one pass) builds on the owned count.
