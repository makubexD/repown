# ADR-037: repown applies the new-clones rule, after a preview and a yes

**Status:** Accepted. Supersedes ADR-036's "printed, never run" and its pasted text; amends
ADR-033's "repown never writes global config" for this one rule.

## Context

ADR-036 made `repown doctor` print the `includeIf` rule that lets a new clone commit as its
owner's account: a file to create and up to three sections to paste at the end of another
file. On the first real run after 0.10.0 the owner, who had asked for the feature, read
the output and could not tell what it meant or what to do. The facts were right and the
form failed: a row inside "Machine default", no sentence saying what goes wrong, two
competing `optional:` blocks, twelve lines of config to place by hand, and a closing line
that said only `ready`.

The paste text also had limits a review found: it could not name the right file in every
state, and it could not print a name with a tab or an invisible character safely.

## Measurements

git 2.50.1.windows.1, 2026-11-29, under a temporary home folder with no system config.

- **`git config --global <key> <value>` appends a new section at the end** of the global
  file, and creates `~/.gitconfig` when there is none. A rule added that way won in every
  state tried: after a later `[include]` whose file also sets the address, and after an
  existing broad rule (`hasconfig:remote.*.url:https://github.com/**`). So "where does it
  go" has one answer.
- **Setting the same key again replaces its value**, it does not add a second: an existing
  rule for the same URL would be overwritten, so it has to be looked for first.
- **`git config --global --unset <key>` removes the section with its last key.** The file
  was byte-for-byte as before in an LF file, a CRLF file, and with other sections around
  it. A file that had no final newline gets one.
- **git writes any value safely through `git config --file`.** A name with edge spaces,
  quotes, a tab, `#`, `;` and a backslash was written quoted and escaped, and read back
  whole. No text is pasted, so nothing depends on what a terminal can show.
- **`git -c x.y=~/ config --type=path --get x.y` prints the home folder as git expands
  `~/`**, which is the folder an include path `~/…` is read from.
- **The included file can carry the push username.** With `[credential] username =
  octo-work` in the global config, and `credential.https://github.com.username = octocat`
  in the included file, `git credential fill` for github.com sent `octocat` for a clone the
  rule matches and `octo-work` for any other, and a clone's own pinned username still won.
  The same held when the default username was set on the same URL key.

## Decision

- **A command, `repown new-clones on [<account>]`.** It shows what it will write, asks
  (default No; `--yes` skips, `--dry-run` stops after the preview), writes through git,
  asks git again who a new clone commits as (ADR-036's probe), and prints the undo. With no
  account it covers every account whose answer is wrong. `repown new-clones off <account>`
  removes what `on` wrote. Bare `repown new-clones` shows the rows and changes nothing.
- **What is written, and nothing else:** a new file `~/.gitconfig-<login>` with the
  recorded `user.name`, `user.email` and `credential.https://github.com.username`; and, in
  the global git config, one `includeIf "hasconfig:remote.*.url:<form><login>/**"` rule per
  URL form whose answer is wrong, each with `path = ~/.gitconfig-<login>`. Never a clone's
  config, the system config, an existing rule, or the default identity.
- **It checks its own work.** If a new clone still would not commit as the account after
  writing, it says so, takes back what that run wrote, and exits 1.
- **A run takes back only what that run added** (found in review: the first version removed
  every rule with repown's path, including ones that were there before). The plan sorts
  each rule: *add* when the global file has none; *move* to the end when the global file
  already holds repown's path for it but something read later wins (the preview says so);
  refuse when it includes another file or is set more than once. A failed run removes its
  added rules and the file it created, and puts back a moved rule if the move lost it.
- **The file is whole or absent.** It is written beside its target and renamed into place,
  and a recorded value git can't store is refused before anything is written.
- **Ownership is read from the global file itself**, never through `include.path`: a rule
  kept in an included file is not repown's to move or remove (ADR-030 names the file for
  the same reason). An unset that removed nothing is a failure, not a success.
- **It refuses, writing nothing,** when the default address is set for every command (no
  file outranks `-c` or `GIT_CONFIG_*`); when `~/.gitconfig-<login>` exists with other
  content; when a rule for the same URL already includes another file; when git is older
  than 2.36; when the account is not one doctor asks about (ADR-036); and when git could
  not be asked.
- **`off` removes only its own, and needs no registry:** the rules the global file itself
  holds with that path, and the file only while it is the three keys repown writes with
  that login as the username. The undo has to work after the account is removed or
  re-recorded, so the login as typed is enough (it must have github.com's shape, since it
  names a file; the recorded spelling is tried when nothing is there under the typed one).
- **The sign-in is written, never claimed.** The file carries the username, measured to
  apply, but the command reports only the address it asked git about. A second review
  showed the cheap check (`--get-urlmatch`, most specific wins) is not how git picks a
  credential username (every match in read order, the last wins: ADR-033), so a later
  `[credential] username` could make the claim false.
- **A read that decides a write or a deletion must succeed.** `git config` exits 1 for
  "not set" and also when it can't open a file (measured: `Permission denied` on
  stderr); only a silent 1 is "not set". Anything else refuses: an unreadable config is
  never "no rules".
- **`off` deletes the file only when nothing git reads includes it**, looked for after
  its own rules are gone, across every file and every include key (`include.path`,
  any `includeIf`), with `~/` and absolute spellings compared as paths. Otherwise the
  file stays and the file holding the rule is named. `off` says what it removed, by
  count, and no longer says who new clones commit as afterwards: it did not ask.
- **A run tracks what it writes as it writes it** and takes back exactly that; the plan
  is made again just before each account is written, and a plan that no longer matches
  the preview is not applied. Two recorded accounts that differ only by case share one
  file where the file system folds case: the first is written, the second refused.
- **Doctor says it plainly, in its own section**, `New clones (before you run repown in
  them)`: one row per account with the account as the label, and under a wrong row one
  sentence saying what goes wrong and one `fix:` line with the command. The pasted text is
  gone. A row is judged by the address, which is what a commit can't take back; the
  username is written with it and not asked about, since "no username set" is a normal
  state the credential helper resolves.
- **One piece of advice.** The `useConfigOnly` advice is printed only when no row is wrong.
- **The closing line names it.** `· new <login> clones don't commit as <login>: repown
  new-clones on`, after the verdict (without the command where repown can't change it). Still a report: the exit code and the warning tally do
  not change (ADR-011).
- **The start screen offers it**, as a menu item that runs the command's own `run()`, then
  opens again (ADR-028). The screen itself still asks git nothing more.

## Alternatives considered

| Alternative | Why not |
| --- | --- |
| Keep the text and only reword it | The owner could not act on it. Placing sections in the right file by hand is the step people get wrong, and it is the step git does reliably. |
| A `--new-clones` flag on `repown fix` | Compared side by side. `fix` has one job, undoing `gh auth setup-git`; its `--yes` and `--dry-run` would mean two things, and an undo flag would mean nothing without the other flag. `new-clones on\|off` mirrors `guard on\|off`. |
| Write without asking | A change to machine-wide config is shown first, as `repown fix` shows its own (ADR-030). |
| Judge a row by the username too | With no username set, every account would read as wrong, including the default's own. |
| Show only the wrong rows | The right ones show what was checked, one line each. |
| Remove the rule by deleting its section | `--remove-section` would take keys the user added to it. `--unset` of the one key leaves those. |
| Refuse when a rule of repown's is already there but loses | That state follows from ordinary use (a default set later lands after the rules), and moving the rule is the fix the user would make by hand. |

## Consequences

- The fix for the hazard ADR-033 measured is one command, checked by the same question
  doctor asks, and undone by one command.
- repown now writes to the global git config in two cases, both previewed: `repown fix`
  (removing gh's helper entries) and `repown new-clones on` (adding these rules).
- A user who prefers to do it by hand has `--dry-run`, which shows every key and value.
- The limits of the rule itself are ADR-036's and unchanged: it matches a URL as text, and
  a git older than 2.36 ignores it.
