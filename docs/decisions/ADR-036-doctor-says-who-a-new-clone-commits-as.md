# ADR-036: Doctor says who a new clone commits as, and prints the rule that fixes it

**Status:** Accepted. Extends ADR-033's machine default. Its "printed, never run" and the
pasted text are superseded by [ADR-037](ADR-037-repown-applies-the-new-clones-rule.md): the
probe and its measurements stand, and `repown new-clones on` now writes the rule.

## Context

ADR-033 measured a two-account machine: 16 of the personal account's 18 clones carried
commits by the work address, because the global identity was the work one and every new
clone used it until repown pinned it. Phases 1 and 2 show that and set the existing clones
up. Nothing stops the next `git clone` from doing the same in the minutes before `repown`
runs in it.

The one fix doctor offered (remove the default `user.email`, turn `user.useConfigOnly` on)
makes every unpinned clone refuse to commit. That costs the default identity.

git 2.36 added `includeIf "hasconfig:remote.*.url:<pattern>"`: a config file included only
in a repository that has a remote whose URL matches. A rule per account makes a clone of
that account's repository commit as that account from the first commit.

## Measurements

git 2.50.1.windows.1, 2026-11-29, in a temporary folder with its own global config and no
system config. "Commits as" is `git config user.email` there, and a real commit's author
and committer where noted.

**What a pattern matches.** The rule's file sets `octocat`'s address; the default is
`octo-work`'s. `Y`: the clone commits as `octocat`.

| Remote URL | `https://github.com/octocat/**` | `git@github.com:octocat/**` | `ssh://git@github.com/octocat/**` |
| --- | --- | --- | --- |
| `https://github.com/octocat/repo.git` | Y | | |
| `https://github.com/octocat/repo` | Y | | |
| `https://github.com/octocat/a/b.git` | Y | | |
| `https://github.com/OctoCat/repo.git` | | | |
| `https://GitHub.com/octocat/repo.git` | | | |
| `https://octocat@github.com/octocat/repo.git` | | | |
| `https://github.com/octocats/repo.git`, `…/octocat-other/…` | | | |
| `https://github.com/octo-org/octocat/x.git` | | | |
| `git@github.com:octocat/repo.git` | | Y | |
| `ssh://git@github.com/octocat/repo.git` | | | Y |
| `ssh://git@github.com:22/octocat/repo.git` | | | |

- The pattern is matched against the URL **as written in the clone's config**, as text: the
  case of the host and of the owner counts, a user part or a port makes it another URL, and
  each URL form needs its own rule.
- No single pattern covers https and ssh: `**github.com[:/]octocat/**` matched only the
  scp-like form. A `**` not beside a `/` is a `*`, which stops at `/`, and a bracket never
  matches `/`.
- `https://github.com/[Oo]cto[Cc]at/**` matches both cases of the owner.
- `https://github.com/octocat/*` misses a deeper path; `…/octocat/` (trailing slash, no
  stars) matches only that exact URL; `/**` is the form that matches everything below.
- **`insteadOf` is not applied.** With `url.https://github.com/.insteadOf = gh:` and a
  remote written `gh:octocat/repo`, a rule on `https://github.com/octocat/**` does not
  match; a rule on `gh:octocat/**` does.
- **Any remote counts, `pushurl` does not.** A second remote that matches applies the rule;
  a matching `pushurl` on a remote whose `url` does not match applies nothing.
- **A clone's own `user.email` wins** over a matching rule (the pin, read last).
- **The last value read wins.** The rule written before the `[user]` section that sets the
  default lost to it; written after, it won. `git config --global <key> <value>` appends a
  new section, so a rule added that way comes last in that file.
- `path = ~/.gitconfig-octocat` is expanded from the home folder.
- A real `git clone` (over `file://`, the rule on that URL), then a first commit: author and
  committer were the rule's address.
- With no default address, `user.useConfigOnly` on and a matching rule: the matching clone
  commits as the rule's address, and a clone no rule matches refuses to commit
  (`Author identity unknown`).

**Asking git without a clone.** From an empty folder outside any repository:

    git -c remote.<name>.url=<url> config --get user.email

answers as a clone with that remote would: the rule's address when a rule matches `<url>`,
the default otherwise. `GIT_CONFIG_COUNT` does the same. Inside a repository the given
remote counts beside the repository's own. So one read-only spawn per URL says who a new
clone commits as, whatever rules are there and however they are written.

**Not measured:** a git older than 2.36 (its documentation says an unknown `includeIf`
condition is ignored, so such a git would use the default as before); Linux and macOS by
hand (the test suite runs the printed rule there in CI); hosts other than github.com.

## Decision

- **`repown doctor` asks git who a new clone commits as**, for each recorded account that
  can be github.com's (no host recorded, or `github`) and whose login is letters, digits,
  `-` and `_`: one probe per URL form (`https://github.com/<login>/…`,
  `git@github.com:<login>/…`, `ssh://git@github.com/<login>/…`), read-only, from the same
  kind of empty folder the machine default is read from. The Machine default section gets
  a `new clones` row per account:

      new clones     of octocat's repositories commit as octo-work@example.invalid, not as octocat@example.invalid

  or `commit as octocat@example.invalid` when every form already does. When the forms
  answer differently, each address is said with the forms that get it (`commit as
  octo-work@example.invalid when cloned over ssh, not as …`): the row never states one
  address for a form that gets another.
- **Where a form is wrong, doctor prints the rule**, optional and never run: the file to
  create (`~/.gitconfig-<login>`, with the recorded name and address) and the `includeIf`
  sections, one per wrong form. Text to paste, not a command: the pattern holds `*`, and
  no quoting of it is safe in every shell (`src/core/shell.ts`).
- **Where the sections go is said only as far as it is known.** The last value read wins.
  When those clones get the default, the sections go at the end of the file the default
  comes from. When another rule already sets the address they get (found in review: the
  default in an included file, a broad `hasconfig` rule after it), that file is the wrong
  place, so the advice says "after the rule that now sets `<address>`" and names no file.
- **No file content for a name that can't be pasted.** A recorded name or address with a
  control or format character (a tab, a newline, a zero-width mark) would be shown escaped,
  and git refuses a config file it can't parse, for every command (measured: exit 128 from
  an empty folder). One line says so instead. A name with quotes, `#`, `;`, a backslash or
  edge spaces is written quoted and reads back whole (measured).
- **No rule is printed** when the default address is set for every command (`-c`,
  `GIT_CONFIG_*`): nothing in a file outranks it. Nor for an account whose probe failed:
  the row says git could not be asked, never that the account is covered.
- **It is a report** (ADR-011): no warning, no change to the tally or the exit code.
  repown writes none of it (ADR-017, ADR-033).
- **The `useConfigOnly` advice stays**, as the stricter choice; with the rules in place it
  makes every other new clone refuse to commit until it is pinned.
- **The start screen points at doctor**, without asking git anything more: under `Default`,
  when the default address belongs to one recorded account, another recorded account owns
  a clone found here that is not set up, and no `hasconfig` rule holds that login as an
  owner (`/login/` or `:login/`). Only for an account doctor asks git about, and never for
  one recorded with the default address itself.

## Alternatives considered

| Alternative | Why not |
| --- | --- |
| Write the rule for the user | Global config is never written (ADR-017): it reaches every repository at once. |
| A new command that clones, then runs setup | Closes the same window with no global config, but only when the user remembers to use it. Its own decision if wanted. |
| Read the `includeIf` rules and work out what they match | That copies git's pattern matching. Asking git costs one spawn per form and can't disagree with it. |
| One rule with both owner cases (`[Oo]cto[Cc]at`) | Measured to work, but unreadable for a long login. The rule is printed as the account is recorded; a URL written in another case shows as the default in the row only if cloned that way. |
| `gitdir:` rules (a folder per account) | Already listed in the section. They depend on where the user clones, which repown can't choose; `hasconfig` follows the repository. |
| Probe from the start screen | A spawn per account and form on every round of a screen ADR-029 keeps lean. Doctor is one keypress away. |

## Consequences

- A first `repown doctor` on a two-account machine says which account's new clones go out
  under the other's address, and how to stop it without giving up the default.
- Doctor starts up to three more short git processes per recorded github.com account.
- The probe runs outside any repository, so a `gitdir:` rule for the folder a clone lands
  in can still change the answer there.
- "Outside any repository" is a fresh folder under the temporary folder (ADR-033). On a
  machine whose home folder is itself a git repository with the temporary folder inside
  it, that repository's remotes count in the answer (found in review, not fixed here).
- A clone made with a URL the rule does not match as text (another case, a user part, a
  port, an `insteadOf` alias) still commits as the default until it is pinned. The guard
  still refuses to push those commits once the clone is pinned.
