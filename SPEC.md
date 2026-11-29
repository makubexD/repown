# Spec: set up the clones your accounts own, in one pass (phase 2)

## Objective
The start screen now counts the clones not set up that a recorded account owns (ADR-033). On
the owner's machine that was 13 personal clones, set up one at a time today: pick, setup, the
screen ends, run `repown` again. Phase 2 turns the count into one action with one review.

## Behaviour
- **Menu item** `Set up the clones your accounts own`, hint `13 clones, as their owner`, shown
  only when at least one owned clone is not set up; placed after `Set up a clone found here`.
- **Review**, in the frame, before anything runs:
  ```
  These clones will be set up as their owner: the pin, and the push guard on.
    makubexD (13)
      code/alpha
      code/beta
      …
  Each runs: repown setup <account> --guard --auto-upstream --no-input
  Clones owned by someone else, or with no remote: set each up on its own.
  ```
  then `Set them up?` with Back first (Enter twice runs nothing), then `Set up 13 clones`.
- **Run**: for each clone, in path order, setup's own `run()` with
  `setup <account> --guard --auto-upstream --no-input --cwd=<path>` (Recommended's answers that need nobody); its output is its own. Nothing is
  re-authored, fetched or re-pointed (those stay per-clone decisions, ADR-026), and no network
  sign-in check runs (setup's last step is never asked under `--no-input`, ADR-032).
- **Summary** after the last one, then the start screen opens again (ADR-028), read afresh:
  `set up 13 clones: 11 ready, 2 with something in the way of the next push`, then one line per
  blocked clone: `<path>: the next push will fail: <first blocker> (run repown in it)`, and one
  per failed run: `<path>: setup exited <code> (above)`.
- Ctrl-C during the run stops after the current clone; the summary covers what ran.

## Boundaries
- Only clones whose push URL's owner is a recorded account on that host (ADR-033's count).
- Each clone's own setup decides everything else; nothing is copied from setup.
- No JSON, no new command, no change to `repown setup` itself.
- New decision: ADR-034.

## Success criteria
- Pure parts (menu item, review lines, the argv per clone, summary lines) unit-tested first.
- A screens scenario: two owned clones and one foreign one; Back runs nothing; the run pins
  both owned clones (local config and guard), leaves the foreign one, and reopens the screen
  with `0 not set up` for the owned count.
- Docs: card 14, README, FAQ (many clones), CHANGELOG, CONTRIBUTING map, CLAUDE.md, ADR index.
