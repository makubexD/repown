# FAQ

Short answers, each with where to read more. Every scenario, with diagrams, is in
[HOW-IT-WORKS.md](HOW-IT-WORKS.md).

**Contents:** [Compared with the alternatives](#compared-with-the-alternatives) ·
[Questions](#questions)

## Compared with the alternatives

| Approach | Right commit identity | Right push credential | Checked before push | Downside |
| --- | --- | --- | --- | --- |
| `git config user.email` by hand in each repo | yes, if you never forget | no | no | Forgetting once publishes the wrong address permanently |
| `includeIf "gitdir:~/work/"` in global config | yes, by folder | only if each folder's config also sets `credential.https://github.com.username` | no | Depends on where a repo happens to be cloned; a clone anywhere else inherits the default |
| `includeIf "hasconfig:remote.*.url:…"` in global config (git 2.36+) | yes, by the remote's URL as written | only if the included file also sets `credential.https://github.com.username` | no | Matches the URL as text: another case, a `user@` part or an alias is missed. It complements repown rather than replaces it: `repown new-clones on` writes this rule for you, so a new clone is right before it is pinned |
| SSH host aliases (`git@github-work:...`) | no | yes | no | Every remote URL has to be rewritten, and keys managed per account |
| `gh auth switch` | no | only gh's *active* account, while gh is git's credential helper | no | Machine-wide: it breaks the other account's repos |
| **repown** | yes, per clone | yes, per clone (GitHub over https; on SSH, your key decides) | yes, once `repown guard on`: every commit and tag the push would publish, and where it goes | one `repown setup` per clone |

repown doesn't replace these tools. It writes plain repo-local git config, uses the
credential manager you already have, and leaves `gh` in charge of the GitHub CLI.

## Questions

**Does it change anything outside the clone?** Only its account registry, plus, when you
ask: `repown fix` (your global or system config, or a file your config includes, which its
preview names: [ADR-030](decisions/ADR-030-config-reads-follow-include-path.md)),
`repown new-clones on` (a new `~/.gitconfig-<account>` file and the rules for it in your
global config, which it shows first and `repown new-clones off` removes),
`repown use --gh` (gh's active account, or a gh sign-in), and Git Credential Manager's store, only through a
guided sign-in repair you accept ([full list](CONFIGURATION.md#what-repown-writes)).

**Only one account?** repown still helps: see the
[note in the README's Quick start](../README.md#quick-start).

**Azure DevOps, GitLab, SSH?** Commit identity and the guard work on any host. The
credential pin is measured only for GitHub over https, so elsewhere repown says the
credential isn't pinned rather than guessing
([card 3](HOW-IT-WORKS.md#3-pin-a-clone)). On Azure DevOps the owner is the organisation, so
allow it once per clone with `repown.allowOwner`. GitHub means github.com: GitHub Enterprise
Server hosts count as another host.

**Worktrees?** They share the clone's config and hooks, so one pin and one guard cover
every worktree.

**My teammates don't use it.** Nothing changes for them: repown writes nothing that gets
committed ([card 9](HOW-IT-WORKS.md#9-a-teammate-without-repown)).

**Can I skip the guard for one push?** `git push --no-verify`. That is also why the guard
is a safety net, not a lock
([SECURITY.md](../SECURITY.md#what-repown-protects-and-what-it-doesnt)).

**The guard refuses commits I made before pinning.** They still carry the address they
were made with; `repown use` warns, and setup's review notes it. Run `repown reauthor`: it
fetches the push destination first, rewrites only the commits no remote has, keeps the
original at `refs/repown/backup/<branch>/<time>`, prints the undo, and never pushes. It
refuses rather than guesses (a merge in the range, uncommitted changes, a destination it
can't fetch). The by-hand recipe, and what to do when no remote-tracking ref reaches the
destination: [card 8](HOW-IT-WORKS.md#8-push-refused-and-the-fix),
[ADR-025](decisions/ADR-025-unpushed-advice-behind-an-unknown-destination.md).

**New clones still commit as my work address until I run repown.** `repown doctor` shows it
under New clones, with the command that fixes it: `repown new-clones on <account>`. It
shows what it will add to your global git config, asks, and checks that a fresh clone of
that account's repositories now commits as it. The same file sets the username it signs in
with over https. `repown new-clones off <account>` undoes it ([card 1](HOW-IT-WORKS.md#1-set-up-the-machine),
[ADR-037](decisions/ADR-037-repown-applies-the-new-clones-rule.md)).

**I ran `repown setup` again and it said "already set up". Is that right?** Yes: the clone
already uses that account as recorded, so it opens on that screen and Done changes nothing
([what each option does](../README.md#quick-start), [card 13](HOW-IT-WORKS.md#13-guided-setup)).

**I ran `repown` outside a clone. What happens?** In a terminal, a start screen: the
accounts here, the clones found below, and the next command to run
([bare repown](../README.md#commands), [card 14](HOW-IT-WORKS.md#14-outside-a-clone)).

**Many existing clones?** `repown scan <dir>` lists every clone below it with its owner,
identity and guard. Then, in each: `repown setup <account> --guard --no-input`
([scripts and CI](CONFIGURATION.md#scripts-and-ci)). Or run `repown` outside a clone: the
start screen lists the clones up to 3 levels below, and **Set up the clones your accounts
own** sets up every one whose owner is a recorded account, after one review
([card 14](HOW-IT-WORKS.md#14-outside-a-clone)). Others you set up one at a time.

**Choosing an SSH key per clone?** Set it in the clone:
`git config --local core.sshCommand "ssh -i ~/.ssh/id_work"`. git then signs in with that
key, and repown keeps it: its own network calls (setup's fetch, `repown reauthor`,
`repown doctor --online`) turn off ssh's prompts only when neither `core.sshCommand` nor
`GIT_SSH_COMMAND`/`GIT_SSH` names an ssh command
([CONFIGURATION.md](CONFIGURATION.md#environment-variables)). Over SSH the key, not repown,
decides which account pushes.

**SSO approval takes a while.** In a terminal, setup's last step and `repown doctor --online`
print the link and wait: press Enter once you've approved it, as often as you need, or `q` to
stop. Come back later with `repown doctor --online`.

**Something failed and I have the message.** Look it up in
[TROUBLESHOOTING.md](TROUBLESHOOTING.md): every doctor, status, setup and guard line, with
its fix.

**In Git Bash, `repown` only shows status, never the start screen or setup.** Git Bash's
mintty without ConPTY hands programs pipes instead of a console, so nothing can ask there.
repown says so on stderr (`mintty gives repown no console here, so it shows status: run
winpty repown to be asked (setup in a clone, the start screen outside one)`); run `winpty repown` (Git for Windows ships winpty), or use
Windows Terminal. Commands with flags work either way.

**Can I run it in CI or a script?** Yes, with flags instead of questions:
[Scripts and CI](CONFIGURATION.md#scripts-and-ci).

**Where are my accounts stored? Can I edit or delete them?** In one `accounts.json`
([where](CONFIGURATION.md#the-account-registry)); `repown accounts remove` forgets one.

**I use husky (or `core.hooksPath`).** `repown guard on` refuses there; call the check
from that tool's hook instead ([card 10](HOW-IT-WORKS.md#10-other-hook-tools)).

**What does it send over the network?** Nothing of its own, and no telemetry. It runs
`git` and `gh`: gh may contact GitHub when `repown`, `repown doctor`, `repown setup`,
`repown use` or `repown fix` asks for its accounts, and `use --gh` switches its account.
`repown use --gh` may run `gh auth login`, in a terminal only. For an account that isn't
recorded yet, on a terminal, `repown setup`, the start screen's Record an account,
`repown use` or `repown accounts add` (without both `--name` and `--email`) asks gh for
its public profile to suggest a name and noreply address, for a GitHub-shaped login only
(letters, digits, `-`, `_`). Setup, the start screen and
`accounts add` also ask whether that login exists and is a user, to warn about a typo or
an organisation. Setup and the start screen read which accounts gh and Git Credential Manager are signed in as
(gh's own account list, and GCM's store on this machine) to say when the login isn't one
of them. `repown setup` may also ask GitHub whether origin's owner is a user or an
organisation. `repown doctor --online`, and setup's last step when you answer Yes, run one
`git push --dry-run` to the remote a push uses, which signs in as a push would and sends
nothing ([ADR-031](decisions/ADR-031-doctor-online-asks-origin-with-a-dry-run-push.md),
[ADR-032](decisions/ADR-032-repown-guides-the-sign-in-until-origin-accepts.md)): once per
check, and once more after each repair it runs. `repown reauthor` and setup's fetch step
(`--fetch`) fetch the push destination, with prompts off, and `reauthor` lists that
destination's branches and tags (`git ls-remote`). A repair
you accept may open your browser through Git Credential Manager; repown never sees the
sign-in.
