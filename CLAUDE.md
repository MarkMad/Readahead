## Do not edit without being asked

Change files only when the user asks for a change. Naming a topic ("let's focus on X", "let's look at Y") is not asking:
read, test, say what you found, then ask what to do and wait for the answer. Finding a bug is not permission to fix it.

## Git

Do not commit unless asked. When asked, use conventional commits and do not append "Coauthored-by-Claude" line.


## Releases

"Publish a new release" means:

1. Make sure `## Unreleased` in `CHANGELOG.md` says what changed since the last tag, in plain words for the people using the app (`### New`, `### Improved`, `### Fixed`), and covers every feat, perf and fix commit since then (`git log vLAST..main`), except small look and layout tweaks (see
   Changelog below). The app shows these notes to users. Leaving it uncommitted is fine.
2. Check with `npm run release -- --dry-run`, then run `npm run release` (in the background: it takes about half an hour). It picks the version (minor for features, patch for fixes; pass `patch`, `minor` or `X.Y.Z` to override), writes it into the five version files, commits `chore(release): vX.Y.Z` on `release/vX.Y.Z`, opens a pull request into main, waits for CI (which approves it), merges it, pulls main, tags and pushes `vX.Y.Z`, watches the Release workflow, and checks the release has every platform's files (Windows, Linux, macOS, Android, iOS) and `latest.json` with their updates and the notes.
3. On a CI failure, fix it on the release branch, commit, and run `npm run release` again from that branch. On a Release workflow failure, fix it, re-run it, and finish with `npm run release -- --check vX.Y.Z`.

Setup, secrets and details are in `docs/updates.md`. Report the release link, and say plainly what was not verified.


## Changelog

Write what a person using the app would notice and care about: a new thing it can do, something that was broken and
is fixed, something clearly faster. Do not add entries for small polish: where something sits on a page, spacing, a
label changed, an animation, a control that changed shape (a slider in place of buttons), or how a screen is arranged.
Those commits stay out of `CHANGELOG.md`; when in doubt, leave it out. Keep entries to one or two short lines.

## Running the app

How to run the dev and release versions on this machine, and which must not be touched, is in `CLAUDE.local.md`
(git-ignored, one per machine):

@CLAUDE.local.md
