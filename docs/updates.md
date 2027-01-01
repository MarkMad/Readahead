# Updates and releases

`npm run release` puts out a new version through a pull request, and pushing its `v*.*.*` tag builds the signed apps for
Windows, Linux, macOS and Android, publishes them as a GitHub Release and uploads a `latest.json` that the apps read
to learn about new versions. It also has an iPhone and iPad app to sideload (see below); the App Store's version goes to
TestFlight instead (see App Store).

- `scripts/release.mjs` (`npm run release`) bumps the version, moves the changelog's notes under it, opens the release
  pull request, merges it once CI passes, pulls main, tags it and follows the Release workflow (see below).
- `CHANGELOG.md` is what changed in each version. The app has it built in (`src/lib/changelog.ts`); the Release
  workflow puts the notes on the release page and the newest versions' notes in `latest.json`
  (`scripts/changelog.mjs`).
- `.github/workflows/release.yml` builds and publishes. Every app is built by a job that can only read the repository;
  the last job gathers the files, writes `latest.json` with `scripts/manifest.mjs` (which stops if a platform's file or
  signature is missing) and publishes. If a build fails, nothing is published.
- `.github/workflows/build.yml` builds the Windows, Linux and macOS packages and the `.ipa` to sideload, for `release.yml` and `packages.yml`.
- `scripts/portable.mjs` packs the portable Windows app, a ZIP with the same program under a name that makes it keep
  everything in the folder `Data` beside it (`src-tauri/src/portable.rs`). With `--check` it also unpacks and starts it,
  and fails if anything ends up outside that folder; the Windows build does so every time.
- `.github/workflows/packages.yml` builds the same packages without the real keys, and the iPhone app for the simulator,
  when a pull request changes something they depend on, or on a `ci/...` branch. It also checks that the apps start.
- `.github/workflows/ci.yml` type-checks, builds the frontend and runs the Rust tests on Windows, Linux and macOS on every
  push to main and pull request, and approves release pull requests once that passes.
- `.github/workflows/pages.yml` builds the Astro site in `website/` and publishes it to GitHub Pages, also when
  `CHANGELOG.md` changes (the site shows the versions from it).
- `src-tauri/src/updater.rs`, `src/lib/updates/updater.svelte.ts`, `UpdateSection.svelte` (Settings) and
  `UpdateBanner.svelte` (library) are the in-app side.

How an app updates:

- **Windows, macOS and Linux**: `tauri-plugin-updater` reads `latest.json`, checks the minisign signature against the
  public key in `tauri.conf.json`, downloads the package, installs and restarts. On Linux it takes the kind the app came
  as: an AppImage replaces itself, a `.deb` or `.rpm` is installed over the old one after asking for the password. A copy
  packaged another way (by a distribution, say) opens the release page instead.
- **The portable Windows app** finds out the same way, and opens the download of the new `-portable.zip` in the browser: the
  reader unpacks it over the old folder. The installer would put another app on the computer.
- **Android**: the app reads the same `latest.json`, finds the top-level `android.url` and opens the APK download in the
  browser; Android installs it over the old one (same signing key, so the library is kept).
  The link sits beside `platforms`, not inside it, because the desktop updater requires a signature in every entry of
  `platforms` and would reject the manifest.
- **iPhone and iPad, sideloaded**: AltStore or SideStore finds the update through `altstore.json`. The app itself also
  looks in `latest.json` and opens the `.ipa` in its top-level `ios.url`.
- **The App Store's version**, and the Google Play and Microsoft Store versions: the store updates them, and they never look for
  updates themselves.

---

## One-time setup

### 1. Updater signing key (Windows, macOS and Linux)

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
| `READAHEAD_DISCORD_APP_ID` | the same name in `.env`; the application's ID at discord.com/developers, not a secret |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | JSON key of the Google Cloud service account allowed to publish releases in Play Console (see Google Play below) |

For macOS (see section 4) and iOS (see App Store below):

| Secret | Value |
|---|---|
| `APPLE_CERTIFICATE` | the **Developer ID Application** certificate with its key, `.p12`, base64 |
| `APPLE_CERTIFICATE_PASSWORD` | the password given when exporting it |
| `APPLE_API_ISSUER` | the Issuer ID above the list of App Store Connect API keys |
| `APPLE_API_KEY` | the key's ID |
| `APPLE_API_KEY_P8` | the text of the key's file, `AuthKey_….p8` |
| `APPLE_TEAM_ID` | the Team ID, on the account's membership page (iOS) |
| `IOS_CERTIFICATE` | the **Apple Distribution** certificate with its key, `.p12`, base64 (iOS) |
| `IOS_CERTIFICATE_PASSWORD` | the password given when exporting it (iOS) |
| `IOS_MOBILE_PROVISION` | the App Store provisioning profile, base64 (iOS) |

The Google pair is built into the app (`src-tauri/build.rs`); without it, Google Drive sync in the released app asks
users for their own client.

### 4. Apple Developer account (macOS)

Without the Apple secrets the Mac app is still built and released, but Apple has not checked it ("notarized"), so macOS
blocks it the first time until **Open Anyway** is pressed in System Settings → Privacy & Security; the release page says
so. To notarize it, with a paid [Apple Developer](https://developer.apple.com) account:

1. In [Certificates](https://developer.apple.com/account/resources/certificates/list), make a **Developer ID
   Application** certificate and export it with its private key as a `.p12`.
2. In App Store Connect → Users and Access → Integrations, make an API key with the **App Manager** role. Its file can be
   downloaded only once.
3. Add the first five Apple secrets above. `APPLE_CERTIFICATE` without the others stops the build rather than releasing a
   half-signed app.

### 5. GitHub Pages

Settings → Pages → Source → **GitHub Actions**.

### 6. Approving release pull requests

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
   the tag and watches the **Release** workflow, then checks the release has every platform's files and a
   `latest.json` with their updates and the notes.
3. If CI fails on the pull request, fix it on `release/vX.Y.Z`, commit, and run `npm run release` again from that
   branch: it carries on. If the Release workflow fails, fix it, `gh run rerun <id> --failed`, then
   `npm run release -- --check vX.Y.Z`.

The Release workflow can also be started by hand (Actions → Release → Run workflow), which uses the version in
`package.json` as the tag; `CHANGELOG.md` must have notes for it, and it must not be published already. With **Publish**
off, or from a branch other than main, it only builds with the real keys and leaves the files with the run: a rehearsal.

Every file carries a record of the run that built it. To check one:
`gh attestation verify <file> --repo TimurCravtov/Readahead`.

## Linux

The packages are built on the oldest Ubuntu GitHub has a runner for (22.04), because a Linux app only runs on systems as new as
the one it was built on, or newer. When GitHub retires it, move both Linux rows in `build.yml` to the next one.

## iPhone and iPad without the App Store

Every release has an unsigned `.ipa` (`Readahead-vX.Y.Z-ios-unsigned.ipa`), which needs no Apple Developer account. iOS runs
only signed apps, so people install it with a tool that signs it with their own Apple ID: AltStore, SideStore or
Sideloadly. With a free Apple ID, iOS stops the app after 7 days unless the tool refreshes it, and allows three such apps.

`altstore.json`, written by `scripts/manifest.mjs`, is a source for AltStore and SideStore. Added once, it offers the newest
version: `https://github.com/TimurCravtov/Readahead/releases/latest/download/altstore.json`. AltStore refuses
an app that asks for more than its source says. What it uses (the microphone) is taken from `Info.ios.plist`; if the app
ever needs an entitlement, add it to `appPermissions` there.

## App Store

Pushing a `vX.Y.Z` tag also runs **App Store build** (`.github/workflows/ios.yml`; it can be started by hand too). It
builds the signed app, leaves the `.ipa` with the run and sends it to TestFlight, where only testers get it. Releasing it
in the App Store is done by hand in App Store Connect. Until its secrets are set, it does nothing but name the missing ones.

The Xcode project is not in the repository: `scripts/ios-project.mjs` makes it (on a Mac) from `tauri.conf.json`,
`tauri.ios.conf.json` and `Info.ios.plist`.

To set it up, with the API key from section 4:

1. In [Identifiers](https://developer.apple.com/account/resources/identifiers/list), register `dev.readahead.app`, and add
   the app with that bundle ID in App Store Connect.
2. Make an **Apple Distribution** certificate and export it with its key as a `.p12`.
3. In [Profiles](https://developer.apple.com/account/resources/profiles/list), make an **App Store Connect** profile for
   that identifier and certificate.
4. Add the three `APPLE_API_…` secrets, `APPLE_TEAM_ID` and the three `IOS_…` secrets.

The certificate and the profile last a year; make new ones and replace the secrets when they run out.

## Google Play

Pushing a `vX.Y.Z` tag also runs **Play bundle** (`.github/workflows/play.yml`; it can be started by hand too, with
choices for the track and whether to publish or save as a draft). It builds a signed `.aab`, leaves it with the run
under **Artifacts**, and publishes it to Google Play's `production` track with that version's `en-US` notes taken from
`CHANGELOG.md` (trimmed to Play's 500-character limit by `scripts/changelog.mjs play`). The GitHub release is not
changed.

Without `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` nothing is sent: upload the `.aab` from Artifacts in the Play Console by
hand. To set up automatic publishing, once:

1. In [Google Cloud Console](https://console.cloud.google.com/), pick or create a project and enable the **Google Play
   Android Developer API**.
2. Under **IAM & Admin → Service Accounts**, create a service account, open its **Keys** tab and add a JSON key.
3. In **Play Console → Users and permissions → Invite new users**, add that service account's email address and give it
   access to **Readahead** with **Releases** permissions (at least *View app information*, *Release to production*, and
   *Release apps to testing tracks*).
4. Add the JSON key's contents as the repository secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`.

That build differs from the APK on GitHub, as Play's rules ask:

- It never looks for updates (`VITE_READAHEAD_STORE=play`): Play updates it.
- It has no `USE_EXACT_ALARM` permission, which Play keeps for alarm and calendar apps. On Android 13 and later the
  reading reminder may then arrive late, by up to an hour.
- Like the APK, its library is laid out for phones with memory pages of 16 KB (`src-tauri/build.rs`), without which Play
  takes no updates from February 2027. `scripts/check-16kb.mjs` looks at every build, and stops one that is not.
- It carries the native debug symbols, so crashes in the Play Console show function names. People don't download them.

Reading aloud with the screen off uses a foreground service of the type **media playback** (`Player.kt`), which Play
wants declared once, before the first release that has it: Play Console → Monitor and improve → App content → Foreground
service permissions. It asks for what the service does, what happens to the reader when Android puts it off or stops it,
the use case (**Media Playback**), and a link to a video of a person starting to read a book aloud, then turning the
screen off ([Google's rules](https://support.google.com/googleplay/android-developer/answer/13392821)).

Reaching a catalog or a WebDAV server on the home network needs `ACCESS_LOCAL_NETWORK` on Android 17 (`HomeNetwork.kt`). From
25 August 2027 Play wants it [declared](https://support.google.com/googleplay/android-developer/answer/16909972): why the app
needs it, and why Android's device picker is not enough (the reader types the address of their own server).

It is signed with the same keystore as the APK. When setting up Play App Signing, give Google that key rather than
letting it make a new one, or people with the GitHub APK cannot move to the Play version without uninstalling.

## Microsoft Store

Pushing a `vX.Y.Z` tag also runs **Microsoft Store package** (`.github/workflows/msstore.yml`; it can be started by
hand too, and then takes the newest release, whatever branch it is started from). It runs `npm run msix`, leaves the
unsigned `.msix` with the run, under **Artifacts**, and then submits the package to the Store, which certifies it,
signs it and updates people's apps. The listing, its "What's new" included, stays as in the last published submission.
A draft submission left open in Partner Center is deleted.

Without the secrets nothing is sent: upload the package in Partner Center (the app > a new submission > Packages).
To set it up, once:

1. In Partner Center, under Account settings, associate a Microsoft Entra tenant with the account.
2. In [Entra](https://entra.microsoft.com), register an app (App registrations) and make a client secret for it.
3. In Partner Center, Account settings > User management > Microsoft Entra applications, add that app as **Manager**.
4. Add the repository secrets `AZURE_AD_TENANT_ID`, `SELLER_ID` (Account settings > Identifiers),
   `AZURE_AD_APPLICATION_CLIENT_ID` and `AZURE_AD_APPLICATION_SECRET`.

The client secret expires; replace it when it does.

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
