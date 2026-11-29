# ADR-035: The Clones row says whose clones are not set up

**Status:** Accepted. Amends ADR-033's `Clones` row and ADR-024's clone list order.

## Context

ADR-033's start screen put the owned count in brackets inside the count of everything not
set up. On the machine it was measured on, the row read:

    Clones     59 below this folder: 54 not set up (13 owned by your accounts), 5 set up

54 read as work to do. 41 of them were other people's repositories or had no remote, and
nothing there is the user's to pin. The menu hint (`54 not set up`) said the same, and the
list under `Set up a clone found here` showed its first 20 in path order, so most of what
it offered was not the user's either.

## Decision

- **A line per group**, once a recorded account owns a clone that is not set up:

      Clones     59 below this folder: 5 set up
                 13 to set up: owned by your accounts
                 41 others: owned by no recorded account

  The second and third lines sit under the value. A group with nothing in it has no line.
- **"Others" says only what repown knows.** The push URL's owner is no recorded account on
  that host: an account not recorded yet, an organisation, someone else, or no remote at
  all. It is never called "not yours".
- **With nothing owned, the row is as it was** (`3 below this folder: 2 not set up, 1 set
  up`). That includes a registry that could not be read: "owned by no recorded account"
  would then be a claim about accounts repown never saw.
- **The owned count is ADR-033's**, unchanged: it includes a clone the batch leaves out
  because it already carries another identity (ADR-034).
- **`Set up a clone found here`**: its hint is `13 yours, 41 others` (or the plain count
  when nothing is owned). Its list puts the owned clones first, then the others, then
  those set up, each group in path order; an owned clone's hint names the account
  (`not set up · octocat's`). Still 20 at most.
- **No new reads.** Everything comes from the push URL's owner and the registry, which
  ADR-033 already reads; the spawn budgets (ADR-029) do not move.

## Alternatives considered

| Alternative | Why not |
| --- | --- |
| One line: `59 below this folder: 13 yours to set up, 5 set up, 41 others` | No room to say what "others" means, and "yours" beside it reads as "the rest are not yours". The owner chose the three lines. |
| Split the others into "other owners" and "no remote" | Two more numbers nobody acts on. `repown scan` reports each clone. |
| Hide the others from the list | A clone of an organisation's repository is one the user may well set up. They stay, after the owned ones. |
| Count as owned what gh or GCM is signed in to | ADR-033 already declined it: both would be asked on every round. |

## Consequences

- The number beside "to set up" is the number `Set up the clones your accounts own` acts
  on, less any it leaves out for carrying another identity.
- A machine with no account recorded sees the old row until one is, then the split.
- The summary is up to two lines taller.
