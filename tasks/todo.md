# Tasks: four follow-ups to the first meet

Each task is one commit: failing test first, then the code, then this file ticked.
See [SPEC.md](../SPEC.md).

- [x] 0. Commit SPEC.md and this file.

## Part A: the timing test

- [x] 1. Reproduce: run `test/exec-timeout.test.ts` 20 times beside a running `npm test` on
      Windows and record the slowest `elapsed`. Raise `LINGER_S` so the bound has room.
      Docs: none (a comment in the test says where the margin comes from).

## Part B: whose clones are not set up (ADR-035)

- [x] 2. `home-flow.ts`: split the clones not set up into owned and others (pure, from
      `HomeClone.owner`/`ownerHost` and the registry). Tests in `test/home.test.ts` (H26-H28).
      Docs: none yet.
- [x] 3. `home-text.ts`: the `Clones` lines and the menu hint; today's row when nothing is
      owned. Update H24 and the H25 assertion in `test/wizard-screens.test.ts`.
      Docs: HOW-IT-WORKS start screen card (both sample screens and the row table).
- [x] 4. Set up a clone found here lists owned clones first, with the owning account (H29),
      played in `test/wizard-screens.test.ts`.
      Docs: HOW-IT-WORKS (the list card and its diagram).
- [x] 5. ADR-035, amending ADR-033's `Clones` row; the ADR index; CHANGELOG.
      Docs: docs/decisions/README.md, CHANGELOG.md, CLAUDE.md if the structure notes change.

## Part C: phase 3 (ADR-036)

- [x] 6. Measure `includeIf "hasconfig:remote.*.url:…"` in a sandbox: URL forms, `insteadOf`,
      case, a git before 2.36, and the pin winning (M1, M2). Write the results down as
      ADR-036's Measurements before any code.
      Docs: ADR-036 (draft).
- [x] 7. `machine-default.ts`: which recorded accounts an existing `includeIf` rule covers,
      and the rule and file to print for the rest (pure; built with `copyableCommand` where
      a command is shown). Tests D30-D33.
      Docs: none yet.
- [x] 8. `repown doctor` prints it in the Machine default section.
      Docs: HOW-IT-WORKS doctor card, TROUBLESHOOTING (the new lines), FAQ ("new clones
      still commit as my work address").
- [x] 9. The start screen's `Default` row points at `repown doctor` (H30).
      Docs: HOW-IT-WORKS start screen card.
- [x] 10. ADR-036 finished; the ADR index; Residual risks for any form left unmeasured;
      CHANGELOG.

## Part D: the unmeasured sign-in cases

- [ ] 11. Write the protocol for each case (SAML SSO end to end, fine-grained token without
      write access, OAuth app not authorised for SSO, GCM `github login` on macOS and Linux).
      Docs: CONTRIBUTING.md (how a measurement is taken and reported).
- [ ] 12. Run them (the owner, on machines and an organisation that have the case); add the
      dated results to ADR-032.
- [ ] 13. For each result that matches the code: a fixture test with git's exact stderr in
      `test/signin-check.test.ts`, and that case leaves Residual risks. For each that does
      not: a task of its own.
      Docs: docs/decisions/README.md, TROUBLESHOOTING, HOW-IT-WORKS card 6.

## Close-out

- [ ] 14. Review: `/agent-skills:review` on the whole range; fix what it finds.
- [ ] 15. Documentation sweep: reconcile README, HOW-IT-WORKS, CONFIGURATION, FAQ,
      CONTRIBUTING, SECURITY, TROUBLESHOOTING, the ADR index, CHANGELOG and CLAUDE.md with
      the final code, sample output included.
- [ ] 16. Remove SPEC.md and tasks/todo.md, naming in the commit where each fact now lives.
