# Spec: every refusal and verdict names its next step

## Objective
Two places found by the docs audit (2026-11-28) leave the user without a next step:
- The guard's refusal of commits by another address lists the commits and says the
  addresses become permanent, but prints no fix, though `repown reauthor` exists for it.
- `repown doctor` with no credential helper says "can't tell whether nothing honours the
  per-clone pin".

## Behaviour
| Case | Today | After |
| --- | --- | --- |
| guard refuses commits by another address | commits, "These addresses become permanent once pushed." | the same, then `fix: repown reauthor` (this branch's unpushed commits; it asks first and never pushes) |
| doctor, no helper serves github.com | WARN `served by "nothing"`; verdict `unchecked: … whether nothing honours …` | WARN `no credential helper serves github.com`, the GCM fix; verdict `unchecked: no credential helper serves github.com: git credential-manager configure` |

## Boundaries
- Exit codes unchanged (ADR-011: credential problems are reported, never refused).
- The tag refusal keeps its own advice; reauthor rewrites commits, not tags.

## Success criteria
- Each change has a failing test first; build and the full suite pass.
- README, HOW-IT-WORKS, TROUBLESHOOTING and CHANGELOG show the new lines.
