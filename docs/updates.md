# Updates and releases

`npm run release` puts out a new version through a pull request, and pushing its `v*.*.*` tag builds a signed Windows
installer and a signed Android APK, publishes them as a GitHub Release and uploads a `latest.json` that the apps read
to learn about new versions.

- `scripts/release.mjs` (`npm run release`) bumps the version, moves the changelog's notes under it, opens the release
  pull request, merges it once CI passes, pulls main, tags it and follows the Release workflow (see below).
- `CHANGELOG.md` is what changed in each version. The app has it built in (`src/lib/changelog.ts`); the Release
  workflow puts the notes on the release page and the newest versions' notes in `latest.json`
  (`scripts/changelog.mjs`).
- `.github/workflows/release.yml` builds and publishes (the Windows job creates a draft release, the Android
  job adds the APK, the Android link and the notes to `latest.json`, the last job un-drafts it).
- `.github/workflows/ci.yml` type-checks, builds the frontend and runs the Rust tests on every push and pull request,
  and approves release pull requests once that passes.
- `.github/workflows/pages.yml` builds the Astro site in `website/` and publishes it to GitHub Pages, also when
  `CHANGELOG.md` changes (the site shows the versions from it).
- `src-tauri/src/updater.rs`, `src/lib/updater.svelte.ts`, `UpdateSection.svelte` (Settings) and
  `UpdateBanner.svelte` (library) are the in-app side.

How an app updates:

- **Windows**: `tauri-plugin-updater` reads `latest.json`, checks the minisign signature against the public key in
  `tauri.conf.json`, downloads the installer, installs and restarts.
- **Android**: the app reads the same `latest.json`, finds the top-level `android.url` and opens the APK download in the
  browser; Android installs it over the old one (same signing key, so the library is kept).
  The link sits beside `platforms`, not inside it, because the desktop updater requires a signature in every entry of
  `platforms` and would reject the manifest.

---

## One-time setup

### 1. Updater signing key (Windows)

Already generated: `C:\Users\<you>\.tauri\readahead.key` (private, never commit) and `readahead.key.pub`.
The public key is in `src-tauri/tauri.conf.json` under `plugins.updater.pubkey`. To make a new pair:

```sh
npx tauri signer generate -w C:/Users/<you>/.tauri/readahead.key
```

then paste the new `.pub` contents into `tauri.conf.json`. Apps already installed keep trusting the old key, so
**do not lose or replace the key** once people have the app.

### 2. Android keystore

Releases must be signed with the same keystore as the APK people already installed, or they cannot update in place.
It is `C:\Users\<you>\.android\readahead-release.jks` (back it up). Its passwords are in the git-ignored
`src-tauri/gen/android/keystore.properties`, which the Gradle project reads when it exists. The workflow writes that
file from the secrets below.

### 3. GitHub secrets (Settings → Secrets and variables → Actions)

| Secret | Value |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | contents of `readahead.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | its password (empty if none) |
| `ANDROID_KEYSTORE_BASE64` | the `.jks` file, base64 (`base64 -w0 readahead-release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | `storePassword` from `keystore.properties` |
| `ANDROID_KEY_ALIAS` | `keyAlias` (`readahead`) |
| `ANDROID_KEY_PASSWORD` | `keyPassword` |
| `READAHEAD_GOOGLE_CLIENT_ID` | line 1 of the git-ignored `.env` |
| `READAHEAD_GOOGLE_CLIENT_SECRET` | line 2 of `.env` |

The Google pair is built into the app (`src-tauri/build.rs`); without it, Google Drive sync in the released app asks
users for their own client.

### 4. GitHub Pages

Settings → Pages → Source → **GitHub Actions**.

### 5. Approving release pull requests

Settings → Actions → General → Workflow permissions → tick **Allow GitHub Actions to create and approve pull
requests**, so CI can approve the release pull request (you cannot approve your own). Or:

```sh
gh api -X PUT repos/TimurCravtov/Readahead/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true
```

Without it CI only warns and the release goes on: main has no rule that needs an approval.

---

## Cutting a release

1. Write what changed under `## Unreleased` in `CHANGELOG.md`, for the people using the app: `### New`,
   `### Improved` and `### Fixed`, each a list. (Left empty, the release writes it from the feat, perf and fix commit
   messages since the last tag.) It can stay uncommitted: it goes into the release commit.
2. On an up-to-date `main`, run:
   ```sh
   npm run release              # minor if there are new features since the last tag, else patch
   npm run release -- 1.2.0     # or patch, minor, major, or the exact version
   npm run release -- --dry-run # only print the version and the notes
   ```
   It writes the version into `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`
   and `src-tauri/tauri.conf.json`, moves the Unreleased notes under it, commits that as `chore(release): vX.Y.Z` on
   `release/vX.Y.Z`, pushes it and opens a pull request into main. CI checks it and approves it; the script merges it
   (a merge commit, so local main fast-forwards to it), pulls main, deletes the branch, tags the merge `vX.Y.Z`, pushes
   the tag and watches the **Release** workflow, then checks the release has the installer, the APK and a
   `latest.json` with the Android link and the notes.
3. If CI fails on the pull request, fix it on `release/vX.Y.Z`, commit, and run `npm run release` again from that
   branch: it carries on. If the Release workflow fails, fix it, `gh run rerun <id> --failed`, then
   `npm run release -- --check vX.Y.Z`.

The Release workflow can also be started by hand (Actions → Release → Run workflow), which uses the version in
`package.json` as the tag; `CHANGELOG.md` must have notes for it.

## Google Play

Pushing a `vX.Y.Z` tag also runs **Play bundle** (`.github/workflows/play.yml`; it can be started by hand too). It
builds a signed `.aab` and leaves it with the run, under **Artifacts**, to upload in the Play Console. Nothing is
sent to Google by itself, and the GitHub release is not changed.

That build differs from the APK on GitHub, as Play's rules ask:

- It never looks for updates (`VITE_READAHEAD_STORE=play`): Play updates it.
- It has no `USE_EXACT_ALARM` permission, which Play keeps for alarm and calendar apps. On Android 13 and later the
  reading reminder may then arrive late, by up to an hour.

It is signed with the same keystore as the APK. When setting up Play App Signing, give Google that key rather than
letting it make a new one, or people with the GitHub APK cannot move to the Play version without uninstalling.

## Microsoft Store

Pushing a `vX.Y.Z` tag also runs **Microsoft Store package** (`.github/workflows/msstore.yml`; it can be started by
hand too). It runs `npm run msix` and leaves the unsigned `.msix` with the run, under **Artifacts**. Upload it in
Partner Center (the app > a new submission > Packages): the Store signs it and updates people's apps. Nothing is sent
to Microsoft by itself.

That build differs from the installer on GitHub:

- It is an MSIX package (`scripts/msix.mjs`, the manifest in `scripts/msix/AppxManifest.xml`), not the NSIS or MSI
  installer, so it needs no code-signing certificate of ours.
- It never looks for updates (`VITE_READAHEAD_STORE=microsoft`): the Store updates it.
- Windows keeps what it writes under `%APPDATA%` and `%LOCALAPPDATA%` in the package's own folder
  (`%LOCALAPPDATA%\Packages\<package>\LocalCache`). It still sees a library the GitHub version left there, and
  uninstalling it removes only what it wrote itself.
- The Store has no WebView2 to install: Windows 11 has it, and so do most Windows 10 computers, through Edge.

`scripts/msix/identity.json` holds the package's identity from Partner Center (the app > Product management >
Product identity): `name` is Package/Identity/Name, `publisher` is Package/Identity/Publisher (`CN=…`) and
`publisherName` is Package/Properties/PublisherDisplayName. The Store refuses a package whose identity differs.

To try the package on this computer: `npm run msix -- --test --install` (needs Developer Mode, the Windows SDK and
Python with Pillow). That builds a separate app, "Readahead Store Test", with its own identity and an empty library
of its own, and installs it from its folder. Remove it in Settings > Apps.

## The changelog in the app

- After an update, the app shows what changed since the version it last ran (once; `readahead:whatsNew:seen` in
  local storage). Not on a first install.
- An available update's banner has **What's new**, and Settings → More → Updates lists the notes: the versions in
  `latest.json`'s notes that are newer than the app.
- Settings → More → About Readahead → **What's new** shows every version.

## Local builds

`createUpdaterArtifacts` is on, so a local `tauri build` needs the signing key in the environment:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $env:USERPROFILE\.tauri\readahead.key -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<password>"
npx tauri build
```

(The dev server and the Android build do not need it.)
