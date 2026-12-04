# Disabled workflows

GitHub only runs files in `.github/workflows/`. Everything here is switched off on purpose.
`ci.yml` (it provides the required checks "PR summary review" and "Summary") and the release workflows (`release-candidate.yml`, `release-binaries.yml`, `sign-release.yml` and the two they call) are active.

To turn one back on, `git mv` it into `.github/workflows/`.
`dependabot.yml.disabled` goes back to `.github/dependabot.yml`.
