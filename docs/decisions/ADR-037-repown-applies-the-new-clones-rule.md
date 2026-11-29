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
  writing, it says so, removes what it added, and exits 1.
- **It refuses, writing nothing,** when the default address is set for every command (no
  file outranks `-c` or `GIT_CONFIG_*`); when `~/.gitconfig-<login>` exists with other
  content; when a rule for the same URL already includes another file; when git is older
  than 2.36; when the account is not one doctor asks about (ADR-036); and when git could
  not be asked.
- **`off` removes only its own:** the rules whose path is that file, and the file only
  when its content is still exactly what `on` writes for that account.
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

## Consequences

- The fix for the hazard ADR-033 measured is one command, checked by the same question
  doctor asks, and undone by one command.
- repown now writes to the global git config in two cases, both previewed: `repown fix`
  (removing gh's helper entries) and `repown new-clones on` (adding these rules).
- A user who prefers to do it by hand has `--dry-run`, which shows every key and value.
- The limits of the rule itself are ADR-036's and unchanged: it matches a URL as text, and
  a git older than 2.36 ignores it.
