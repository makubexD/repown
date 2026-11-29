# Decisions

Why repown is shaped the way it is, one decision per file. Much of it was measured:
against `cli/cli` source, git's own documentation, and live probes on a machine with two
GitHub accounts and five Azure Repos clones. Where something wasn't measured, the ADR
says so.

**The name:** repo + own. Each repository owns its identity, so any clone, on any
account, host or sign-in method, can be returned to without switching anything. The
name was free on npm, and is now this package.

Each title below summarises its ADR and may say more than the ADR's own heading. **Changed
by** lists the later ADRs that supersede or amend part of it, as its Status line says; dated
notes an ADR adds to itself are listed only there.

| ADR | Decision | Changed by |
| --- | --- | --- |
| [001](ADR-001-credential-manager-not-gh.md) | Git credentials come from the credential manager; gh is for the CLI | |
| [002](ADR-002-guard-checks-commits.md) | The guard checks commits, not configuration | |
| [003](ADR-003-hook-calls-installed-cli.md) | The hook calls the installed CLI, and refuses when it cannot | |
| [004](ADR-004-destination-owner.md) | The destination owner is checked, and organisations are listed explicitly | |
| [005](ADR-005-guard-opt-in-per-clone.md) | The guard is opt-in per clone, and suits single-author repositories | |
| [006](ADR-006-mirror-exemption.md) | The mirror exemption is opt-in, and narrower than skipping the branch | |
| [007](ADR-007-no-profile-store.md) | No profile store; a per-machine account registry instead | |
| [008](ADR-008-no-identifiers-in-repos.md) | No names or addresses live in any repository | |
| [009](ADR-009-hosts-claim-only-measured.md) | Hosts are a strategy, and claim only what was measured | |
| [010](ADR-010-typescript-on-node.md) | Strip-only TypeScript on Node, with zero runtime dependencies | [016](ADR-016-clack-for-the-setup-wizard.md) |
| [011](ADR-011-refuse-vs-warn.md) | The guard refuses only what's irreversible; the rest is a warning | [023](ADR-023-status-and-doctor-say-what-matters-first.md), [026](ADR-026-setup-says-what-blocks-the-next-push.md) |
| [012](ADR-012-hook-ownership.md) | Which pre-push hooks count as repown's, and where they are | |
| [013](ADR-013-deliberately-not-done.md) | Deliberately not done | [026](ADR-026-setup-says-what-blocks-the-next-push.md), [031](ADR-031-doctor-online-asks-origin-with-a-dry-run-push.md) |
| [014](ADR-014-json-for-scripts.md) | `--format json` is the contract for scripts; text is for people | |
| [015](ADR-015-releases-from-tags.md) | Releases are tag-driven and published from CI by trusted publishing | |
| [016](ADR-016-clack-for-the-setup-wizard.md) | One optional runtime dependency, @clack/prompts, for the setup wizard | |
| [017](ADR-017-setup-suggests-detected-accounts.md) | Setup suggests the accounts it can see, never the machine default | |
| [018](ADR-018-bare-repown-guides-new-clones.md) | Bare repown guides a clone that isn't set up; scripts still get status | [021](ADR-021-bare-repown-always-opens-setup.md), [024](ADR-024-bare-repown-outside-a-clone-opens-a-start-screen.md) |
| [019](ADR-019-repown-signs-accounts-in-to-gh.md) | repown can sign an account in to gh; the terminal is handed over, never read | |
| [020](ADR-020-setup-leaves-clone-ready.md) | Setup leaves the clone ready to work, in one of two modes | [022](ADR-022-set-up-clone-opens-on-settled-screen.md), [025](ADR-025-unpushed-advice-behind-an-unknown-destination.md), [026](ADR-026-setup-says-what-blocks-the-next-push.md) |
| [021](ADR-021-bare-repown-always-opens-setup.md) | Bare repown always opens setup in a terminal; scripts still get status | [023](ADR-023-status-and-doctor-say-what-matters-first.md), [024](ADR-024-bare-repown-outside-a-clone-opens-a-start-screen.md) |
| [022](ADR-022-set-up-clone-opens-on-settled-screen.md) | A settled clone opens on the already-set-up screen; a no-op pin is left out | [026](ADR-026-setup-says-what-blocks-the-next-push.md) |
| [023](ADR-023-status-and-doctor-say-what-matters-first.md) | Status and doctor say what matters first | [026](ADR-026-setup-says-what-blocks-the-next-push.md) |
| [024](ADR-024-bare-repown-outside-a-clone-opens-a-start-screen.md) | Bare repown outside a clone opens a start screen; help only when output is redirected | [028](ADR-028-the-start-screen-returns-after-a-machine-action.md), [033](ADR-033-the-first-meet-says-where-you-are.md), [035](ADR-035-the-clones-row-says-whose-are-not-set-up.md) |
| [025](ADR-025-unpushed-advice-behind-an-unknown-destination.md) | Unpushed-commit advice is conditional where no tracking ref reaches | |
| [026](ADR-026-setup-says-what-blocks-the-next-push.md) | Setup says what blocks the next push, and says done only without it; `repown reauthor` rewrites unpushed commits by another address, when asked | |
| [027](ADR-027-the-wizard-decorates-only-where-it-draws-colour.md) | The wizard decorates only where it draws colour; output without colour is unchanged | |
| [028](ADR-028-the-start-screen-returns-after-a-machine-action.md) | The start screen returns to its menu after a machine-level action, and asks a new account in its frame; an unknown login is named, never refused | |
| [029](ADR-029-read-only-commands-read-config-once-per-scope.md) | Read-only commands read git config once per scope | [030](ADR-030-config-reads-follow-include-path.md) |
| [030](ADR-030-config-reads-follow-include-path.md) | Config reads follow include.path, and `repown fix` edits the file that holds gh's entries | |
| [031](ADR-031-doctor-online-asks-origin-with-a-dry-run-push.md) | `repown doctor --online` asks origin with a dry-run push, and prints the fix for what it answers | [032](ADR-032-repown-guides-the-sign-in-until-origin-accepts.md) |
| [032](ADR-032-repown-guides-the-sign-in-until-origin-accepts.md) | repown guides the sign-in until origin accepts it: doctor --online offers each repair and checks again, and setup ends with the check | |
| [033](ADR-033-the-first-meet-says-where-you-are.md) | The first meet says where you are: doctor and the start screen show the machine default, the start screen which clones are yours, 3 levels down | [035](ADR-035-the-clones-row-says-whose-are-not-set-up.md), [036](ADR-036-doctor-says-who-a-new-clone-commits-as.md), [037](ADR-037-repown-applies-the-new-clones-rule.md) |
| [034](ADR-034-the-start-screen-sets-up-owned-clones-in-one-pass.md) | The start screen sets up the clones your accounts own in one pass, after one review | |
| [035](ADR-035-the-clones-row-says-whose-are-not-set-up.md) | The Clones row says whose clones are not set up: a line per group, and the owned ones listed first | |
| [036](ADR-036-doctor-says-who-a-new-clone-commits-as.md) | Doctor asks git who a new clone of each account commits as, and prints the includeIf rule that fixes it | [037](ADR-037-repown-applies-the-new-clones-rule.md) |
| [037](ADR-037-repown-applies-the-new-clones-rule.md) | repown applies the new-clones rule itself, after a preview and a yes: `repown new-clones on \| off` | |

**Adding one:** create the next number, using the same sections: Status, Context,
Decision, Alternatives considered, Consequences. Cite it as `ADR-0NN`. Never delete or
rewrite an accepted ADR. To reverse one, write a new ADR and mark the old one
`Superseded by ADR-0NN`, and add the new number to its **Changed by** cell. A case the
new ADR leaves unmeasured also goes into [Residual risks](#residual-risks).

## Residual risks

- **Hooks are advisory.** `git push --no-verify` skips the guard, and so does any tool
  that pushes through libgit2 rather than the `git` binary.
- **Environment variables outrank config.** The guard refuses when it can **see** them
  set. That's a check, not a guarantee.
- **A fresh clone has no hook** until `repown guard on` runs.
- **A hook turned on through `npx` calls a temporary copy.** `guard on` warns when that
  copy is in npm's `_npx` cache (not pnpm's, yarn's or bun's), but `repown` and `repown
  doctor` don't recheck a hook already installed that way
  ([ADR-003](ADR-003-hook-calls-installed-cli.md)).
- **`gh pr create` and `gh api` act as gh's active account,** and no git config affects
  them. `repown status` notes when that account is different; a query it could not
  run stays a warning. Nothing can enforce it
  ([ADR-023](ADR-023-status-and-doctor-say-what-matters-first.md)).
- **Commits already made with the wrong author** can't be fixed once pushed. Unpushed ones
  can be rewritten with `repown reauthor`, which rewrites only what no remote has
  ([ADR-026](ADR-026-setup-says-what-blocks-the-next-push.md)).
- **Hosts with no provider don't get credential pinning,** and `repown` says so.
- **SSO authorization isn't seen in advance.** A credential that's valid but not
  SSO-authorized for an organisation looks fine to `repown` and `repown doctor`. `repown
  doctor --online`, and setup's last step, check it when asked
  ([ADR-013](ADR-013-deliberately-not-done.md),
  [ADR-031](ADR-031-doctor-online-asks-origin-with-a-dry-run-push.md),
  [ADR-032](ADR-032-repown-guides-the-sign-in-until-origin-accepts.md)).
- **The online check has cases nobody measured**
  ([ADR-032](ADR-032-repown-guides-the-sign-in-until-origin-accepts.md)): SAML SSO end to
  end; a fine-grained token without write access and an OAuth app not authorised for SSO
  (each reported as a WARN with git's reason and exit `3`, never a pass); opening a URL
  without a shell, so the SSO link is printed, never opened; and GCM's forced
  `github login`, measured only on Windows (GCM 2.6.1). How to measure one:
  [CONTRIBUTING](../../CONTRIBUTING.md#measuring-a-sign-in-case-nobody-has-measured).
- **The new-clones rule matches a remote URL as text** ([ADR-036](ADR-036-doctor-says-who-a-new-clone-commits-as.md),
  [ADR-037](ADR-037-repown-applies-the-new-clones-rule.md)).
  A clone made with the owner in another case, a `user@` part, a port or an `insteadOf`
  alias is not matched, and commits as the machine default until it is pinned. The
  `new clones` row asks about github.com's three plain URL forms only; other hosts are
  not asked about. A git older than 2.36 was not measured: its documentation says it
  ignores the rule, so `repown new-clones on` refuses there by version. The row is
  read outside any repository, so a `gitdir:` folder rule can change the answer for a
  clone placed under that folder.
- **`repown new-clones` has edges it does not smooth**
  ([ADR-037](ADR-037-repown-applies-the-new-clones-rule.md)). `repown doctor` prints the
  `fix:` line on a git older than 2.36 too, where the command then refuses by version.
  `repown accounts remove` does not mention a rule written for that account; `repown
  new-clones off <account>` still removes it. When `on` created the global config file,
  `off` leaves it behind, empty. A rule of repown's that has to move to the end stays
  where it is when its section holds anything else (a comment, another key): git writes
  the key back into that section, so `on` keeps failing its own check, and says so. Rules
  written while the global config was another file (the XDG file before `~/.gitconfig`
  existed, or another `GIT_CONFIG_GLOBAL`) are not removed by `off`: it names the file
  that holds them and keeps the file they include. Only github.com is covered.
- **The machine default is read from a fresh folder under the temporary folder**
  ([ADR-033](ADR-033-the-first-meet-says-where-you-are.md)). When the home folder is itself
  a git repository and the temporary folder is inside it, that repository's config and
  remotes take part, so the default and the `new clones` rows can name the wrong address.
- **Submodules are separate clones.** Unless each one is pinned and guarded,
  `git push --recurse-submodules` (or `push.recurseSubmodules`) publishes its commits unchecked while the
  superproject's guard reads `on`. `repown` warns when a clone has submodules.
- **"Already on the remote" is read from remote-tracking refs.** With a `pushurl`
  pointing somewhere other than `url`, those refs describe the fetch side. A commit
  fetched from a private `url` is then treated as already public when pushing to a
  public `pushurl`. The same applies to stale refs ([ADR-002](ADR-002-guard-checks-commits.md))
  and to a mirror branch ([ADR-006](ADR-006-mirror-exemption.md)).
- **A clone with nothing to compare the destination against** (no `repown.account`, no
  legacy credential key, no `repown.allowOwner`) prints `destination not checked` until
  `repown use` runs again there ([ADR-004](ADR-004-destination-owner.md)).
- **Only email addresses are compared, never names.** A commit carrying the right address
  under another name passes.
- **Pushing to a URL instead of a remote name** (`git push https://… main`) matches no
  remote-tracking refs, so a new branch has its whole history checked and any foreign
  ancestor is refused.
- **The destination check compares the owner, not the host.**
- **What git's parser shows is what gets checked.**
  - An object crafted with `hash-object --literally` can carry a second
    `author`/`committer`/`tagger` line that git ignores. Hosts that fsck incoming pushes
    reject these.
  - Merging a signed tag embeds that tag's tagger in a `mergetag` header, which isn't
    checked. That tagger is usually upstream's, and already public.
- **Git versions.** CI tests the runners' current git; no minimum is claimed. The test
  suite itself needs git 2.32 (`GIT_CONFIG_GLOBAL`).
