# Contributing to Readahead

Thanks for helping. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## A problem or an idea

Open an [issue](https://github.com/TimurCravtov/Readahead/issues/new/choose) and pick a template, after a look at the open
ones. For a larger change, open an issue before writing code, so we can agree on the approach.

## Setting up

You need Node.js 22, a stable Rust toolchain and [Tauri's prerequisites](https://tauri.app/start/prerequisites/).

```
npm install
npm run tauri dev
```

To run it on an Android phone, see [Developing](README.md#developing).

## Before a pull request

Run what CI runs:

```
npm run check
npm run build
cd src-tauri && cargo test
```

- Keep a pull request to one change.
- Write commits as [Conventional Commits](https://www.conventionalcommits.org): `feat(reader): …`, `fix(android): …`.
- If users will notice the change, add a line in plain words under `## Unreleased` in `CHANGELOG.md`, in `### New`,
  `### Improved` or `### Fixed`. The app shows these notes.
- Leave version numbers alone: releasing sets them.
- Follow the style of the code around you, and don't reformat what you aren't changing.
- `vendor/foliate-js` is a copy of another project: mark changes there with a `Readahead patch` comment.

## License and contributor terms

Readahead is under the [GPL, version 3 or later](LICENSE). Some places it could be offered, such as Apple's App Store, have
terms that do not fit the GPL, so the project needs your permission to offer your work there too. By contributing, you
agree that:

1. **You keep the copyright** to your contribution, and can use it anywhere else as you like.
2. **It is under the project's license**, the GPL, version 3 or later, for everyone.
3. **You also give Timur Cravtov**, the author of Readahead, a perpetual, worldwide, non-exclusive, royalty-free and
   irrevocable license to use, copy, change, publish, distribute and sublicense your contribution, and to license it under
   other terms, as part of Readahead or of works based on it. That includes paid versions and app stores. It covers
   any patents of yours that your contribution would otherwise infringe.
4. **It is yours to give:** you wrote it, or have the right to contribute it on these terms. If your employer has rights
   to what you write, you have their permission. If part of it is someone else's, say so in the pull request, with its
   license.
5. It comes as it is, without any warranty.

To agree, write this in your first pull request:

> I have read the contributor terms in CONTRIBUTING.md and I agree to them, for this and my later contributions.

A pull request can only be merged once that is there.
