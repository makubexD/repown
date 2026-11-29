# Spec: four follow-ups to the first meet (ADR-033, ADR-034)

## Objective

Four ideas were left over after phases 1 and 2. Each part below closes on its own, in this order:

| Part | What | Changes behaviour | Needs |
| --- | --- | --- | --- |
| A | Loosen the Windows timing test that failed once under load | no (test only) | a reproduction under load |
| B | The start screen's `Clones` row separates the clones your accounts own from the rest | yes, ADR-035 | |
| C | Phase 3: advice that stops a new clone committing as the machine default | yes, ADR-036 | measurements first |
| D | Measure SAML SSO end to end, and GCM's sign-in on macOS and Linux | only if a measurement contradicts the code | access the owner does not have yet |

## Boundaries

- repown never writes global config (ADR-017, ADR-033). Part C prints commands and file
  contents; it runs none of them.
- Nothing new is refused (ADR-011). Parts B and C report; exit codes stay as they are.
- No new spawns on the start screen: part B uses `HomeClone.owner` and `ownerHost`, already
  read. The spawn budgets (ADR-029) do not move.
- `--format json` is untouched (ADR-014).
- Part D claims nothing it did not measure. A case still unmeasured stays in Residual risks.
- Part A changes no file in `src/`.

## Part A: the timing test

`test/exec-timeout.test.ts` is the likely one. Its first and third tests assert
`elapsed < (LINGER_S - 2) * 1000`, which is 6 s, while the path under test takes 1.5 s
(timeout) + `taskkill` + 3 s (grace): about 4.6 s on an idle machine, so 1.4 s of margin.
The other candidates are the two 5 s bounds in `test/exec.test.ts` (a child Node starting)
and `test/wizard-setup-helpers.ts` ("child did not start").

The assertion means "run() answered before the shell git started would have ended". The
margin is widened by making that shell linger longer (`LINGER_S` 8 to 20, bound 18 s), not
by weakening what is asserted. The first test still waits past `LINGER_S` on Windows to see
the marker was never written, so the file takes about 12 s longer.

## Part B: whose clones are not set up

Today, on the machine ADR-033 measured:

    Clones     59 below this folder: 54 not set up (13 owned by your accounts), 5 set up

54 reads as work to do; 41 of them are other people's repositories or have no remote.

Decided: one line per group, a group with nothing left out:

    Clones     59 below this folder: 5 set up
               13 to set up: your accounts own them
               41 others: no recorded account owns them

- "Others" is said as what repown knows (no recorded account owns the push URL), never as
  "not yours": an unrecorded account or an organisation you push to lands there too.
- With no account recorded, or none that owns a clone here, the row stays as it is today.
- `Set up a clone found here`: its hint becomes `13 yours, 41 others`, and its list puts the
  owned clones first, each with the account that owns it, still 20 at most.
- `Set up the clones your accounts own` (ADR-034) is unchanged.

## Part C: phase 3, a new clone does not commit as the wrong account

Today `repown doctor` prints one optional line: remove the default `user.email`, then turn
`user.useConfigOnly` on, so an unpinned clone refuses to commit. That stops every clone, and
it costs the user their default identity.

Decided:

1. **Measure first** (git on Windows, Linux, macOS in CI where it can run unattended):
   `includeIf "hasconfig:remote.*.url:<pattern>"` (git 2.36+): which URL forms a pattern
   matches (https, ssh, scp-like, case, `.git`, a trailing `/**`), whether `insteadOf` is
   applied before the match, what a git older than 2.36 does with the rule, and that a
   clone's own pin still wins.
2. **`repown doctor` prints the rule** for each recorded account other than the one the
   default address belongs to: the `includeIf` lines and the small file they include
   (`user.name`, `user.email`), ready to paste, only in the forms that were measured. A
   clone of that account's repository then commits as that account from the first commit,
   before repown has pinned it. An existing rule that already covers the account is shown
   as covering it, and no advice is printed for it.
3. **The start screen's `Default` row** says `repown doctor` has the advice, only when the
   default belongs to one recorded account and another recorded account owns a clone here.
4. The `useConfigOnly` line stays, as the stricter alternative.

Not proposed: a `repown clone` command (clone, then setup). It closes the same window
without touching global config, but it is a new command rather than advice, and it only
helps when the user remembers to use it. Worth its own spec if wanted.

## Part D: the unmeasured sign-in cases

Residual risks lists: SAML SSO end to end, a fine-grained token without write access, an
OAuth app not authorised for SSO, and GCM's forced `github login` outside Windows.

- Each case gets a written protocol (the exact commands, what to copy back with the
  credential removed), run by the owner on a machine and organisation that has the case.
- Results are added to ADR-032's measurements with their date, git and GCM versions.
- Where a result matches `classifySignIn` and `repairFor`, a fixture test pins git's exact
  stderr and the Residual risks entry loses that case.
- Where it does not, the fix is its own task, with a new ADR if a decision changes.

## Commands

    npm test
    node --test test/exec-timeout.test.ts
    node --test test/home.test.ts test/home-batch.test.ts test/wizard-screens.test.ts
    node --test test/doctor.test.ts test/docs.test.ts
    npm run build

## Success criteria

- A: the timing tests pass 20 runs in a row on Windows while `npm test` runs beside them.
- B: on a folder with owned, other and set-up clones the row shows the three groups; with
  no owned clone it is byte-for-byte today's row; the spawn budgets are unchanged.
- C: every form doctor prints was measured and is in ADR-036; pasting the printed rule
  into a sandbox's global config makes a fresh clone commit as that account; repown wrote
  nothing outside the clone.
- D: every case is either measured and dated in ADR-032, or still listed in Residual risks.
- All: `npm test` and `npm run build` pass; every doc agrees with the final output.

## Scenarios

| Id | Given | Then |
| --- | --- | --- |
| H26 | 3 clones not set up, 1 owned by a recorded account, 1 set up | `Clones` shows `1 set up`, `1 to set up`, `2 others` on their own lines |
| H27 | clones not set up, no account recorded | today's row, unchanged |
| H28 | every clone not set up is owned | no `others` line |
| H29 | Set up a clone found here, owned and other clones | owned first, hint names the account; the menu hint is `N yours, M others` |
| D30 | default address belongs to `octo-work`, `octocat` recorded | doctor prints the `includeIf` rule and the included file for `octocat` |
| D31 | a rule already covers `octocat` | doctor says so and prints no advice for it |
| D32 | only one account recorded, and the default is its address | no `includeIf` advice |
| D33 | the registry could not be read | no advice, and nothing that reads as "covered" |
| H30 | default is `octo-work`'s, a clone here is owned by `octocat` | the `Default` row points at `repown doctor` |
| M1 | a fresh clone of an `octocat` repository, the printed rule pasted into global config | its first commit is `octocat`'s |
| M2 | the same, in a clone pinned to another account | the pin wins |

## Open questions

None. Answered by the owner on 2026-11-29:

- **Q1.** The failed test's name was not kept. Part A reproduces under load and widens
  `test/exec-timeout.test.ts` only.
- **Q2.** The `Clones` row takes the three lines.
- **Q3.** Part C is the `includeIf` advice only. A `repown clone` command would be its own spec.
- **Q4.** Part D writes the protocols (task 11) and stops there until an organisation with
  SAML SSO enforced, and a macOS and a Linux desktop with GCM, are available. Tasks 12 and
  13 stay open, and the cases stay in Residual risks.
