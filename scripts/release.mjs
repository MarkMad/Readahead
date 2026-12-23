// Publishes a release from main through a pull request:
//
//   npm run release                    the next version: minor if there are new features since the last tag, else patch
//   npm run release -- minor           or patch, major, or an exact X.Y.Z
//   npm run release -- --dry-run       print the version and the notes, change nothing
//   npm run release -- --no-push       stop after the release commit (to try it out)
//   npm run release -- --check v0.3.0  only check that a published release has everything
//
// 1. Checks that main is clean (CHANGELOG.md may have changes: they go into the release), has everything from
//    origin/main, and that the tag is free.
// 2. Writes the version into package.json, package-lock.json, Cargo.toml, Cargo.lock and tauri.conf.json, and moves
//    CHANGELOG.md's Unreleased notes under it (written from the feat/fix/perf commits if Unreleased is empty).
// 3. Commits that on release/vX.Y.Z, pushes it and opens a pull request into main. CI checks it and, when the checks
//    pass, approves it (the approve-release job in .github/workflows/ci.yml).
// 4. Merges the pull request (a merge commit, so main here just moves forward to it), pulls main, tags the merge
//    vX.Y.Z and pushes the tag, which starts the Release workflow.
// 5. Waits for the Release workflow and checks the release has every platform's files and latest.json.
//
// Run again from the release branch to carry on after fixing a failed check there (commit the fix first).
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FILE as CHANGELOG, sections } from './changelog.mjs'
import { manifestProblems, missing } from './manifest.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const FILES = {
  pkg: 'package.json',
  lock: 'package-lock.json',
  cargo: 'src-tauri/Cargo.toml',
  cargoLock: 'src-tauri/Cargo.lock',
  tauri: 'src-tauri/tauri.conf.json',
  changelog: 'CHANGELOG.md',
}

// ---------------------------------------------------------------------------------------------------------------- tools

function fail(message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

function step(message) {
  console.log(`\n▸ ${message}`)
}

/** Runs a command and returns its output; fails the release if it fails, unless `soft` (then returns null). */
function run(cmd, args, { soft = false, input } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 })
  if (r.error) fail(`${cmd} could not run: ${r.error.message}`)
  if (r.status !== 0) {
    if (soft) return null
    fail(`${cmd} ${args.join(' ')} failed:\n${(r.stderr || r.stdout).trim()}`)
  }
  return r.stdout.trim()
}

/** Runs a command with its output on the screen; true if it succeeded. */
function live(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit' })
  if (r.error) fail(`${cmd} could not run: ${r.error.message}`)
  return r.status === 0
}

const git = (...args) => run('git', args)
const gh = (...args) => run('gh', args)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Asks until `get` returns something, every `every` ms, for at most `within` ms. */
async function waitFor(get, what, { every = 5000, within = 5 * 60_000 } = {}) {
  const until = Date.now() + within
  for (;;) {
    const found = get()
    if (found) return found
    if (Date.now() > until) fail(`Gave up waiting for ${what}.`)
    await sleep(every)
  }
}

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const parseVersion = (v) => v.replace(/^v/, '').split('.').map(Number)
const newer = (a, b) => {
  const [x, y] = [parseVersion(a), parseVersion(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

// ------------------------------------------------------------------------------------------------------ what to release

/** Conventional commits since the last tag: { type, breaking, text }. */
function commitsSince(tag) {
  const log = git('log', '--no-merges', '--format=%s%x1f%b%x1e', tag ? `${tag}..HEAD` : 'HEAD')
  return log
    .split('\x1e')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [subject, body = ''] = c.split('\x1f')
      const m = /^(\w+)(?:\([^)]*\))?(!)?:\s*(.+)$/.exec(subject)
      if (!m) return null
      return { type: m[1], breaking: Boolean(m[2]) || /^BREAKING CHANGE:/m.test(body), text: m[3] }
    })
    .filter((c) => c && !(c.type === 'chore' && /^release/.test(c.text)))
}

function nextVersion(current, wanted, commits) {
  if (/^\d+\.\d+\.\d+$/.test(wanted ?? '')) return wanted
  const [major, minor, patch] = parseVersion(current)
  const kind =
    wanted ??
    (commits.some((c) => c.breaking) && major > 0
      ? 'major'
      : commits.some((c) => c.type === 'feat' || c.breaking)
        ? 'minor'
        : 'patch')
  if (kind === 'major') return `${major + 1}.0.0`
  if (kind === 'minor') return `${major}.${minor + 1}.0`
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`
  fail(`Unknown version "${wanted}": give patch, minor, major or X.Y.Z.`)
}

/** Notes written from the commit messages, for when Unreleased is empty. */
function notesFromCommits(commits) {
  const groups = [
    ['New', 'feat'],
    ['Improved', 'perf'],
    ['Fixed', 'fix'],
  ]
  return groups
    .map(([title, type]) => {
      const items = commits.filter((c) => c.type === type).map((c) => `- ${c.text[0].toUpperCase()}${c.text.slice(1)}`)
      return items.length ? `### ${title}\n\n${items.join('\n')}` : ''
    })
    .filter(Boolean)
    .join('\n\n')
}

/** CHANGELOG.md with the Unreleased notes moved under the new version, and those notes. */
function changelogFor(version, commits) {
  const raw = readFileSync(CHANGELOG, 'utf8')
  const crlf = raw.includes('\r\n')
  const md = raw.replace(/\r\n/g, '\n')
  const all = sections(md)
  if (all.some((s) => s.version === version)) fail(`CHANGELOG.md already has a section for ${version}.`)
  const unreleased = all.find((s) => /^unreleased$/i.test(s.title))
  if (!unreleased) fail('CHANGELOG.md needs a "## Unreleased" section.')
  const notes = /^\s*[-*] /m.test(unreleased.body) ? unreleased.body : notesFromCommits(commits)
  if (!notes) fail('Nothing to release: Unreleased is empty and there are no feat, fix or perf commits since the last tag.')

  const start = md.search(/^## +unreleased\s*$/im)
  const headingEnd = md.indexOf('\n', start) === -1 ? md.length : md.indexOf('\n', start)
  const nextHeading = md.slice(headingEnd).search(/^## /m)
  const rest = nextHeading === -1 ? '' : md.slice(headingEnd + nextHeading)
  const updated =
    `${md.slice(0, headingEnd)}\n\n## ${version} — ${today()}\n\n${notes}\n` + (rest ? `\n${rest}` : '')
  return { text: crlf ? updated.replace(/\n/g, '\r\n') : updated, notes }
}

/** Writes the version into one file and checks nothing else changed. */
function setVersion(path, version, replace, check) {
  const before = readFileSync(path, 'utf8')
  const after = replace(before)
  if (after === before) fail(`Could not find the version in ${path}.`)
  if (check) check(before, after)
  return [path, after]
}

/** For JSON files: the same document apart from the version fields. */
function sameJsonBut(fields, version) {
  return (before, after) => {
    const a = JSON.parse(before)
    const b = JSON.parse(after)
    for (const f of fields) {
      if (f(b) !== version) fail(`The version was not written where expected (${JSON.stringify(f(b))}).`)
    }
    for (const f of fields) f(a, version)
    for (const f of fields) f(b, version)
    if (JSON.stringify(a) !== JSON.stringify(b)) fail('Writing the version changed more than the version.')
  }
}

function versionEdits(version) {
  const firstVersion = (n) => (text) => {
    let seen = 0
    return text.replace(/("version"\s*:\s*)"[^"]*"/g, (m, key) => (seen++ < n ? `${key}"${version}"` : m))
  }
  const field = (...path) => (obj, set) => {
    let o = obj
    for (const k of path.slice(0, -1)) o = o[k]
    if (set !== undefined) o[path.at(-1)] = set
    return o[path.at(-1)]
  }
  // Cargo.toml: only inside its [package] table.
  const inPackage = (text, edit) => {
    const start = text.search(/^\[package\]\s*$/m)
    if (start < 0) fail(`No [package] in ${FILES.cargo}.`)
    const next = text.slice(start + 1).search(/^\[/m)
    const end = next < 0 ? text.length : start + 1 + next
    return text.slice(0, start) + edit(text.slice(start, end)) + text.slice(end)
  }
  let crate = null
  inPackage(readFileSync(FILES.cargo, 'utf8'), (table) => ((crate = /^name\s*=\s*"([^"]+)"/m.exec(table)?.[1]), table))
  if (!crate) fail(`No [package] name in ${FILES.cargo}.`)
  return [
    setVersion(FILES.pkg, version, firstVersion(1), sameJsonBut([field('version')], version)),
    setVersion(FILES.lock, version, firstVersion(2), sameJsonBut([field('version'), field('packages', '', 'version')], version)),
    setVersion(FILES.tauri, version, firstVersion(1), sameJsonBut([field('version')], version)),
    setVersion(FILES.cargo, version, (t) =>
      inPackage(t, (table) => table.replace(/^(version\s*=\s*)"[^"]*"/m, `$1"${version}"`)),
    ),
    setVersion(FILES.cargoLock, version, (t) =>
      t.replace(new RegExp(`(\\[\\[package\\]\\]\\r?\\nname = "${crate}"\\r?\\nversion = )"[^"]*"`), `$1"${version}"`),
    ),
  ]
}

// ------------------------------------------------------------------------------------------------------------- GitHub

/** The workflow run for a commit, once GitHub has started it. */
function findRun(workflow, sha, event) {
  const runs = JSON.parse(
    gh('run', 'list', '--workflow', workflow, '--commit', sha, '--event', event, '--limit', '5', '--json', 'databaseId,url'),
  )
  return runs[0] ?? null
}

/** Checks a published release has every platform's files and latest.json (with their updates and the notes). */
function checkRelease(tag) {
  step(`Checking release ${tag}`)
  const release = JSON.parse(gh('release', 'view', tag, '--json', 'url,isDraft,assets'))
  const names = release.assets.map((a) => a.name)
  const problems = missing(names)
  if (release.isDraft) problems.push('it is still a draft')
  if (!names.includes('altstore.json')) problems.push('no altstore.json')
  if (!names.includes('latest.json')) problems.push('no latest.json')
  else {
    const manifest = JSON.parse(gh('release', 'download', tag, '-p', 'latest.json', '-O', '-'))
    const version = tag.replace(/^v/, '')
    problems.push(...manifestProblems(manifest, version))
    if (!sections(manifest.notes ?? '').some((s) => s.version === version)) problems.push(`latest.json has no notes for ${version}`)
  }
  for (const n of names) console.log(`  ${n}`)
  if (problems.length) fail(`Release ${tag} is not complete: ${problems.join('; ')}.\n  ${release.url}`)
  console.log(`\n✓ Released: ${release.url}`)
}

// ---------------------------------------------------------------------------------------------------------------- main

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--')))
const positional = args.filter((a) => !a.startsWith('--'))
for (const f of flags) if (!['--dry-run', '--no-push', '--check'].includes(f)) fail(`Unknown option ${f}.`)
const DRY = flags.has('--dry-run')
const LOCAL = flags.has('--no-push')

if (flags.has('--check')) {
  if (!positional[0]) fail('Give the tag to check, like --check v0.3.0.')
  checkRelease(`v${positional[0].replace(/^v/, '')}`)
  process.exit(0)
}

const branchNow = git('rev-parse', '--abbrev-ref', 'HEAD')
const resuming = /^release\/v\d+\.\d+\.\d+$/.test(branchNow)
if (!resuming && branchNow !== 'main') fail(`Run this on main (or on a release/vX.Y.Z branch to carry on); this is ${branchNow}.`)
if (!DRY && !LOCAL && run('gh', ['auth', 'status'], { soft: true }) === null) fail('gh is not signed in: run gh auth login.')

let version, tag, branch, releaseSha
if (resuming) {
  version = branchNow.slice('release/v'.length)
  tag = `v${version}`
  branch = branchNow
  step(`Carrying on with ${tag} from ${branch}`)
  if (run('git', ['status', '--porcelain', '--untracked-files=no']) !== '') fail('Commit or stash your changes first.')
  if (!git('log', '--format=%s', 'main..HEAD').split('\n').includes(`chore(release): ${tag}`)) {
    fail(`${branch} has no "chore(release): ${tag}" commit.`)
  }
  if (DRY || LOCAL) {
    console.log('  (Would push it, open or reuse its pull request, and go on from there.)')
    process.exit(0)
  }
} else {
  step('Checking main')
  const dirty = git('diff', '--name-only', 'HEAD')
    .split('\n')
    .filter((path) => path && path !== FILES.changelog)
  if (dirty.length) fail(`Commit or stash these first (only CHANGELOG.md may have changes):\n${dirty.join('\n')}`)
  git('fetch', 'origin', '--tags', '--quiet')
  if (run('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD'], { soft: true }) === null) {
    fail('main is missing commits from origin/main: pull first.')
  }

  const current = JSON.parse(readFileSync(FILES.pkg, 'utf8')).version
  const lastTag = run('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*.*.*'], { soft: true })
  const commits = commitsSince(lastTag)
  version = nextVersion(current, positional[0], commits)
  tag = `v${version}`
  branch = `release/${tag}`
  if (!newer(version, current)) fail(`${version} is not newer than ${current}.`)
  if (run('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { soft: true })) fail(`Tag ${tag} exists already.`)
  if (git('ls-remote', '--tags', 'origin', tag)) fail(`Tag ${tag} exists on origin already.`)
  if (git('ls-remote', '--heads', 'origin', branch)) fail(`Branch ${branch} exists on origin already.`)

  const { text: changelog, notes } = changelogFor(version, commits)
  console.log(`  ${current} → ${version} (${commits.length} commits since ${lastTag ?? 'the start'})`)
  console.log(`\n## ${version} — ${today()}\n\n${notes}\n`)
  const edits = [...versionEdits(version), [FILES.changelog, changelog]]
  if (DRY) {
    console.log(`Would write ${edits.map(([p]) => p).join(', ')}, commit them on ${branch} and open a pull request.`)
    process.exit(0)
  }

  step(`Committing ${tag} on ${branch}`)
  git('switch', '-c', branch)
  for (const [path, text] of edits) writeFileSync(path, text)
  git('add', ...edits.map(([p]) => p))
  git('commit', '-q', '-m', `chore(release): ${tag}`)
  if (LOCAL) {
    console.log(`\n✓ Committed on ${branch}; nothing pushed. To undo: git switch main && git branch -D ${branch}`)
    process.exit(0)
  }
}
releaseSha = git('rev-parse', 'HEAD')

step(`Pushing ${branch}`)
if (!live('git', ['push', '-u', 'origin', branch])) fail(`Could not push ${branch}.`)

step('Opening the pull request')
let pr = JSON.parse(run('gh', ['pr', 'view', branch, '--json', 'number,url,state'], { soft: true }) ?? 'null')
if (pr?.state !== 'OPEN') {
  const notes = sections(readFileSync(CHANGELOG, 'utf8')).find((s) => s.version === version)?.body ?? ''
  const dir = mkdtempSync(join(tmpdir(), 'readahead-release-'))
  const bodyFile = join(dir, 'body.md')
  writeFileSync(
    bodyFile,
    `${notes}\n\n---\nOpened by \`npm run release\`. CI approves it once the checks pass; the script then merges it, ` +
      `tags the merge ${tag} and the Release workflow builds it.\n`,
  )
  gh('pr', 'create', '--base', 'main', '--head', branch, '--title', `chore(release): ${tag}`, '--body-file', bodyFile)
  pr = JSON.parse(gh('pr', 'view', branch, '--json', 'number,url,state'))
}
console.log(`  ${pr.url}`)

step('Waiting for CI on the pull request')
const ci = await waitFor(() => findRun('ci.yml', releaseSha, 'pull_request'), 'CI to start')
console.log(`  ${ci.url}`)
if (!live('gh', ['run', 'watch', String(ci.databaseId), '--exit-status', '--interval', '15'])) {
  fail(`CI failed: ${ci.url}\n  Fix it on ${branch}, commit, and run npm run release again from that branch.`)
}
const review = JSON.parse(gh('pr', 'view', String(pr.number), '--json', 'reviewDecision')).reviewDecision
if (review === 'APPROVED') console.log('  Approved by CI.')
else {
  console.log(
    '  ! CI did not approve it: turn on Settings → Actions → General → "Allow GitHub Actions to create and approve pull ' +
      'requests". Merging anyway: main has no rule that needs an approval.',
  )
}

step('Merging')
if (!live('gh', ['pr', 'merge', String(pr.number), '--merge', '--subject', `chore(release): merge ${tag} (#${pr.number})`])) {
  fail(`Could not merge ${pr.url}.`)
}

step('Pulling main')
git('switch', 'main')
if (!live('git', ['pull', '--ff-only', 'origin', 'main'])) fail('Could not fast-forward main: pull it by hand, then tag.')
if (run('git', ['merge-base', '--is-ancestor', releaseSha, 'HEAD'], { soft: true }) === null) {
  fail('main does not have the release commit after pulling.')
}
run('git', ['branch', '-d', branch], { soft: true })
run('git', ['push', 'origin', '--delete', branch], { soft: true })

step(`Tagging ${tag}`)
git('tag', '-a', tag, '-m', `Readahead ${tag}`)
if (!live('git', ['push', 'origin', tag])) fail(`Could not push ${tag}.`)
const tagged = git('rev-parse', 'HEAD')

step('Waiting for the Release workflow')
const release = await waitFor(() => findRun('release.yml', tagged, 'push'), 'the Release workflow to start')
console.log(`  ${release.url}`)
if (!live('gh', ['run', 'watch', String(release.databaseId), '--exit-status', '--interval', '30'])) {
  fail(
    `The Release workflow failed: ${release.url}\n  Fix it, then gh run rerun ${release.databaseId} --failed, ` +
      `and npm run release -- --check ${tag}.`,
  )
}

checkRelease(tag)
