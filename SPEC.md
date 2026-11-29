# Spec: the docs say what repown does today, and each fact lives in one place

## Objective
A deep audit (2026-11-28) of every doc against the code found three kinds of problem:
- Claims that 0.7.0 (ADR-032) made wrong or incomplete: exit 3, the guided repair, setup's
  last step, the username-in-the-push-URL blocker, the new verdicts.
- Gaps in the user path: nothing for someone with one account, no single place to look up an
  error, no glossary, no per-clone SSH key recipe, no recipe for many existing clones.
- The same answer kept in two or three docs, already drifting apart.

The audit also found two code bugs, fixed here first so the docs describe fixed behaviour.

## Decided
- One troubleshooting page, `docs/TROUBLESHOOTING.md`, keyed by what the user sees. README
  keeps its most common rows and links there; the FAQ links instead of repeating recipes.
- No card renumbering: anchors like `#13-guided-setup` are linked from code, docs and old
  releases. Long cards get `####` sub-sections with their own anchors instead.
- A glossary, "Words used here", in HOW-IT-WORKS's opening section.
- The ADR index gets a "Changed by" column, and its Residual risks list ADR-032's unmeasured
  cases.

## Code fixes
| Bug | Today | After |
| --- | --- | --- |
| Done on a settled clone offers the online check while something blocks the next push | asks anyway (setup-run.ts `settled`) | asks only with nothing blocking, as after a run (ADR-032); otherwise the blocker line, as a run says it |
| A rejected or missing sign-in where the push URL names the user | prints a GCM login for the URL's user | says the URL names that user and to remove it, no login command (ADR-032: a URL username is never signed in as) |
| `repown use` with no stored credential says "Verify it afterwards: repown doctor" | offline doctor can't verify a sign-in | "check it: repown doctor --online" |

## Docs (by file)
- HOW-IT-WORKS: card 1 (exit codes, probe wording, verdict rows, repair diagram and its
  defaults, a "Check the sign-in online" sub-section), card 5 (URL username fixes and sample),
  card 13 (URL username now checked, last step's real lines and order, the flow diagram,
  sub-sections), Find your case rows, glossary, duplicated passages turned into links.
- README: exit 3's real meaning, doctor's other verdicts, Done offers the check, Quick start
  step 4, a one-account note, Troubleshooting trimmed to the top rows plus the link.
- FAQ: one account, network work repown starts (reauthor, `--fetch`), changes outside the
  clone, reauthor first, per-clone SSH key, many clones; duplicated answers become links.
- CONFIGURATION: exit 3, What repown writes (repoint, reauthor, fetch, GCM store), the SSH
  batch mode and timeout of network calls.
- SECURITY: the probe passes `--no-verify --no-recurse-submodules`, once per check; push-URL
  sign-ins in the "report" column.
- ADR index, CONTRIBUTING (map, demo comment), RELEASING (pack output), CLAUDE.md (blockers.ts,
  reauthor.ts, version-bump wording, Residual risks rule), CHANGELOG Unreleased.

## Boundaries
- No behaviour change beyond the three fixes. No JSON change (ADR-014).
- No names or emails in samples; GCM reads the real credential store even in a sandbox, so
  sample accounts are written by hand as `octocat` / `octo-work`.
- No emoji in `##` headings (docs.test.ts anchors).

## Success criteria
- Fixes 1 and 2 have a failing test first. Fix 3 is one printed line; covering it would mean moving doctor.test.ts's fake-GCM wiring into a shared helper, kept out of scope.
- `npm run build` and `CI=1 npm test` pass, docs.test.ts included.
- Every claim the audits flagged is fixed or recorded as kept, with the reason.
- An independent review of the doc diff finds no wrong claim.
