## Summary

<!-- What changes and why. With "Closes #N" the issue is closed on merge. -->

Closes #

## Type of change

- [ ] `feat`: new feature
- [ ] `fix`: bug fix
- [ ] `refactor`: internal change with no change in behavior
- [ ] `test`: tests only
- [ ] `docs`: documentation only
- [ ] `ci`: workflows or Dependabot
- [ ] `deps`/`chore`: dependencies or maintenance

## Validation

The required checks of the `protect-main` ruleset are `actionlint`,
`Build, test and package`, `Smoke (chrome)` and `Smoke (firefox)`.
Locally:

- [ ] `pnpm compile` and `pnpm test` pass
- [ ] `pnpm smoke:chrome` and `pnpm smoke:firefox` pass (if the extension changes)
- [ ] If it touches how Moodle pages are read: tested against the lab or a real Moodle (say which version)

## Security and privacy

- [ ] It does not include cookies, tokens or personal data (not in fixtures either)
- [ ] The extension still does not submit the attempt (no POST to Moodle)
- [ ] If it adds permissions to the manifest, it explains why
