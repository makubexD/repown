# ADR-034: The start screen sets up the clones your accounts own, in one pass

**Status:** Accepted. Extends ADR-024's start screen and ADR-033's owned count.

## Context

ADR-033's start screen counts the clones not set up whose push URL's owner is a recorded
account. On the owner's machine that was 13 personal clones, and each still took a round:
pick it, answer setup, the screen ends, run `repown` again. The count says what to do; the
screen should do it.

## Decision

- **A menu item, `Set up the clones your accounts own`**, after `Set up a clone found here`,
  only while at least one such clone is not set up. Its hint is the count.
- **Only clones that say nothing else.** A clone already pinned to another account
  (`repown.account` or the credential key), or holding another email of its own, is left
  out: guided setup shows "pinned to X" before replacing it, and a batch would replace it
  silently. It is counted in the review, to be set up on its own.
- **A review before anything runs**, in the frame: the clones by account (20 per account,
  then a count), the command each runs, and how many clones not set up are left out, and why
  (another identity in the clone; owned by someone else, on another host, or by no account
  repown can read). Then `Set them up?` with **Back
  first**, so Enter twice runs nothing.
- **Each clone runs setup's own `run()`**, in path order:
  `repown setup --guard --auto-upstream --no-input --cwd=<path> -- <account>`. These are the
  answers Recommended gives for this clone that need nobody: the pin, the push guard, and
  `push.autoSetupRemote` (which setup leaves out, saying so, on git before 2.37). Re-authoring, fetching, re-pointing and gh stay each clone's own
  decision (ADR-026): they rewrite history, use the network, or change another account.
  Setup's online sign-in check is never asked under `--no-input` (ADR-032). Setup prints its
  own report for each clone, under a `── <path>` line.
- **A summary**, then the start screen again, read afresh (as after a machine action,
  ADR-028): `set up S of N clones[; B with something in the way of the next push][, F
  failed][, I interrupted][, R not run]`, then each clone in the way with its first blocker,
  each that failed or was interrupted, each with `run repown in it`, and that the sign-in was
  not checked online. It never says "ready": nothing here asked the remote (ADR-032). "In the
  way" is read after the run, from the same blockers setup reports (ADR-026). One clone's
  failure, even an exception, is that clone's; the batch goes on.
- **Ctrl-C is setup's own.** While a clone's steps run, setup stops them (exit 130) and the
  batch stops there. At any other moment Node's default ends repown, as for a typed setup:
  a batch-wide handler would let a clone carry on from a git read that Ctrl-C had cut short
  (measured in review: a killed child reads as "not set").

## Alternatives considered

| Alternative | Why not |
| --- | --- |
| Pick clones one by one in a multi-select | One more prompt shape for the plain prompter and clack alike; Back plus "set each up on its own" covers the exception. |
| Re-author each clone's unpushed commits by another address in the same pass | It rewrites history; ADR-026 keeps it a per-clone yes after a preview. The summary names each clone where it is in the way. |
| Include clones owned by an organisation, asking which account | An organisation has no login to match; a per-clone setup asks. Kept for a later phase. |
| A new setup flag that sets up every clone below a folder | Scripts already loop `repown setup <account> --guard --no-input` (CONFIGURATION, Scripts and CI); the start screen is where the count is seen. |

## Consequences

- A machine like the owner's goes from 13 rounds to one review and one confirm.
- The run is as slow as setup is per clone, a few seconds each on Windows.
