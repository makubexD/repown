# Spec: the new-clones fix is one step a newcomer can follow

## Objective

0.10.0 made `repown doctor` say who a new clone commits as, and print an `includeIf` rule
to paste (ADR-036). On its first real run, the owner read this and could not tell what it
meant or what to do:

      new clones     of octo-work's repositories commit as octo-work@example.invalid
                     of octocat's repositories commit as octo-work@example.invalid, not as octocat@example.invalid
           optional: to make them commit as octocat from the first commit (git 2.36 or later):
             1. create ~/.gitconfig-octocat with:
                  [user]
                    name = Octo Cat
             …eight more lines of git config…

The facts are right. The form fails: a row buried in "Machine default", a sentence that
never says what goes wrong, two competing `optional:` blocks, twelve lines of config to
edit by hand in the right place, and a closing line that says `ready` as if nothing above
needed doing.

After this change a user reads one plain sentence, runs one command, and sees it confirmed.

## What changes

**A. Doctor says it plainly, in its own section.**

    New clones (before you run repown in them)
      octo-work      commit and push as octo-work
      octocat        commit as octo-work@example.invalid, not as octocat@example.invalid
                     a commit made there before repown runs goes out under the wrong account
                     fix: repown new-clones on octocat

- One row per account, the account in the label column like the Accounts section.
- The consequence in words, under each wrong row. One `fix:` line, a command.
- The config block is gone from doctor. `repown new-clones on octocat --dry-run` shows
  exactly what would be written.
- Where the command can't act, the row says why instead of the `fix:` line.

**B. A command applies it: `repown new-clones on [<account>]`, and `off` undoes it.**

1. Shows the file it will create (`~/.gitconfig-<login>`: the recorded name and address,
   and the github.com username) and the rules it will add to the global git config.
2. Asks, default No. `--yes` skips the question; `--dry-run` stops after the preview.
3. Writes through git itself: `git config --file` for the new file, `git config --global`
   for each rule, which appends a section at the end (measured: it wins over a later
   include and over an existing broad rule). Never by editing text, so any recorded name
   is written safely.
4. Asks git again (the ADR-036 probe) and reports what a new clone now commits as. If the
   answer is still wrong, it says so, removes what it added, and exits 1.
5. Prints the undo: `repown new-clones off octocat`.

With no account, `on` covers every account whose row is wrong. `off` removes only what
`on` wrote: the rules whose path is that file, and the file when its content is still
what repown wrote.

It refuses, writing nothing, when: the default is set for every command (`-c`,
`GIT_CONFIG_*`: no file outranks it); `~/.gitconfig-<login>` exists with other content; a
rule for the same URL already includes another file; git is older than 2.36 (the rule
would be ignored); the account is not one doctor asks about; or git could not be asked.

**C. The fix covers the push too.** Measured: `credential.https://github.com.username`
in the included file makes a new clone of that account's repository sign in as it, and a
clone's own pin still wins. The file carries it. Doctor's probe asks for the username as
well, so a row is right only when both the address and the username are.

**D. One piece of advice, not two.** The `optional: … refuse to commit instead …
useConfigOnly` line is printed only when no row is wrong.

**E. The closing line stops saying only `ready`.** When a row is wrong it adds
`· new octocat clones start as another account: repown new-clones on`. A note, not a
warning: the exit code and the warning tally do not change (ADR-011).

**F. The start screen offers it.** A menu item, `Make new clones commit as their owner`,
runs the command's own `run()` (preview, then ask), then the screen opens again (ADR-028).

## Boundaries

- Nothing is written without a preview and a yes (or `--yes`). `--dry-run` writes nothing.
- Only two places are written: the new `~/.gitconfig-<login>` file, and the global git
  config (where `git config --global` writes). Never a clone's config, never system config,
  never an existing identity or rule.
- The start screen still starts no probe on its own; the menu item's command does.
- github.com only, the three URL forms ADR-036 measured.
- Exit codes: `repown doctor`'s do not change. `repown new-clones on|off`: 0 done or nothing
  to do, 1 refused, declined or still wrong.
- `--format json` is untouched (ADR-014).

## Commands

    npm test
    node --test test/new-clones.test.ts test/new-clones-rule.test.ts test/doctor.test.ts
    node --test test/home.test.ts test/home-batch.test.ts test/wizard-screens.test.ts
    node --test test/docs.test.ts
    npm run build

## Success criteria

- On a two-account sandbox, `repown doctor` shows the section above; `repown new-clones on
  octocat --yes` exits 0; a fresh clone of an `octocat` URL then commits as `octocat` in
  all three URL forms and sends `octocat` as the username; `repown doctor` shows both rows
  right and no `fix:` line.
- `off` leaves the global config and the home folder as they were (byte for byte, but for
  a final newline git adds to a file that had none: measured).
- `--dry-run` and a No leave them byte-for-byte as they were. Every refusal writes nothing.
- The same on Linux, macOS and Windows in CI. `npm test` and `npm run build` pass.
- Every doc agrees with the final output; ADR-037 records the decision and marks what it
  changes in ADR-036 and ADR-033.

## Scenarios

| Id | Given | Then |
| --- | --- | --- |
| N1 | default `octo-work`, `octocat` recorded | doctor's New clones section: both rows, the consequence, one `fix:` line |
| N2 | every row right | the rows and nothing else; the `useConfigOnly` line is printed |
| N3 | N1, `repown new-clones on octocat`, Yes | file created, rules added, probe confirms, undo printed, exit 0 |
| N4 | N1, `--dry-run`; N1, No | preview only; nothing written |
| N5 | N3, then `off octocat` | both files as before; doctor is back to N1 |
| N6 | no account given, two wrong | both in one preview, one question |
| N7 | default set for every command | refused: why, and nothing written |
| N8 | another rule already sets the wrong address | `on` still works: its rule is read last |
| N9 | `~/.gitconfig-octocat` exists with other content, or a rule for the URL includes another file | refused, nothing touched |
| N10 | the probe is still wrong after writing | says so, removes what it added, exit 1 |
| N11 | git older than 2.36 | refused: the rule would be ignored |
| N12 | N1 | doctor's closing line carries the note; exit 0, no warning |
| N13 | start screen, N1's state, a clone owned by `octocat` | the menu item; picking it previews and asks; the screen reopens |
| P1 | N3 | a fresh clone signs in as `octocat`; a pinned clone still sends its pin |

## Decided (by measurement and comparison, 2026-11-29)

- **repown writes this, after a preview and a yes.** ADR-033 and ADR-036 said printed,
  never run. `repown fix` already edits global config on the same terms. The owner asked
  for doubts to be settled by testing; writing through git measured safe and reversible.
- **The name is `repown new-clones on|off`,** not `repown fix --new-clones`: it mirrors
  `repown guard on|off`, and `fix` keeps one job (its `--yes` and `--dry-run` would
  otherwise mean two things, and a `--remove` would mean nothing without the other flag).
- **The push username is included** (part C): measured to hold.
- **Rows that are right are kept,** one line each, so the section shows what was checked.
- **"Where to paste" is no longer a question:** a rule appended to the global config is
  read after every other value, so the state ADR-036 could only describe now just works.
