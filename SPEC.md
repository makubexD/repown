# Spec: the machine default says who you push as, and its advice is optional

## Objective
Seen on the owner's machine with 0.8.0's `repown doctor`:
1. The advice line prints the email file with forward slashes on Windows, unlike the line above.
2. The advice reads as a must ("remove user.email from …") although pinning each clone is the
   normal fix, and the default belonged to one of the user's own recorded accounts.
3. The section says who an unpinned clone commits as, not who it pushes as: the global config
   also set `credential.username` (and a `credential.https://github.com/<org>.username`).

## Measured (git 2.50.1.windows.1, 2026-11-29)
- `git config --get-urlmatch credential.username https://github.com/<org>/<repo>` picks the
  path-specific entry, but `git credential fill` for that URL sends the clone's own pinned
  username: with `credential.useHttpPath` off (git's default for github.com) the path is
  dropped before matching, so a path-specific `credential.<url>.username` applies to no push.

## Behaviour
- `pushes as  <user>  (<file>)` under the email lines: the username git sends to github.com
  from a clone repown hasn't pinned (`credential.username` for `https://github.com`, path-free),
  or `none: the credential helper picks (GCM asks, or uses its only account)` when unset.
- Each `credential.<url>.username` whose URL has a path, where useHttpPath is off for that host:
  a line `<url> -> <user>: never used (git drops the path unless credential.useHttpPath is on)`.
- The advice starts `optional:` and shows the file through `displayPath`.
- The start screen is unchanged (one row; doctor carries the detail).

## Boundaries
Read-only; exit codes unchanged; ADR-033 amended by a note (no new ADR: same decision, one
more fact). GCM's own reading of path-scoped keys is not measured, so nothing is claimed for it.

## Success criteria
Tests first (machine-default reads, doctor lines); build and full suite pass; docs (card 1,
TROUBLESHOOTING, CHANGELOG, ADR-033 note); release 0.8.1.
