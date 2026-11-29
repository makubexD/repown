# Tasks: the new-clones fix is one step

Each task is one commit: failing test first, then the code, then this file ticked.
See [SPEC.md](../SPEC.md).

- [x] 0. Commit SPEC.md and this file on a branch.

## Measure first

- [x] 1. ADR-037 with its Measurements: `git config --global <key>` appends and wins,
      `--unset` restores the file, git writes any name safely, the push username from the
      included file, and where git says home is.
      Docs: ADR-037.

## The command

- [x] 2. The probe also asks for the username a new clone sends, and a row is right only
      when both are (`src/core/new-clones.ts`). The paste-text advice goes.
      Docs: none yet.
- [x] 3. `src/core/new-clones-rule.ts`: plan (or the reason it can't be applied), apply
      through git with the probe after, and remove. Tests N3, N5, N7-N11, P1, in a sandbox
      with its own `HOME`.
      Docs: none yet.
- [x] 4. `repown new-clones on|off [<account>]`, `--dry-run`, `--yes`: preview, question,
      run, undo line (N3-N6), through the real CLI.
      Docs: README (commands table), HOW-IT-WORKS (a card), CONFIGURATION (What repown
      writes), TROUBLESHOOTING (each refusal), CONTRIBUTING (feature map).

## Doctor and the start screen

- [x] 5. Doctor's `New clones` section: rows by account, the consequence, the `fix:` line
      or why not (N1, N2); the `useConfigOnly` line only when no row is wrong; the closing
      line's note (N12).
      Docs: HOW-IT-WORKS card 1 (sample and table), TROUBLESHOOTING, FAQ, README.
- [x] 6. The start screen's menu item, running the command's own `run()`, then the screen
      again (N13), played in `test/wizard-screens.test.ts`.
      Docs: HOW-IT-WORKS start screen card and diagram.

## Close-out

- [x] 7. ADR-037 finished; ADR-036 and ADR-033 marked as changed by it; the index;
      Residual risks; CHANGELOG; CLAUDE.md.
- [ ] 8. Review: an independent pass on the whole range; fix what it finds.
- [ ] 9. Documentation sweep: reconcile README, HOW-IT-WORKS, CONFIGURATION, FAQ,
      CONTRIBUTING, SECURITY, TROUBLESHOOTING, the ADR index, CHANGELOG and CLAUDE.md with
      the final code, sample output included.
- [ ] 10. Remove SPEC.md and tasks/todo.md, naming in the commit where each fact now lives.
