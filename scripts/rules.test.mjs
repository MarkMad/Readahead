// npm test: automatic library organization rules (src/lib/rules/rules.ts).
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const {
  emptyActions,
  evaluateCondition,
  matchesRule,
  parseRules,
  planBook,
  planLibrary,
  resolveFolderPath,
  ruleFromBook,
} = await import('../src/lib/rules/rules.ts')

const makeBook = (overrides = {}) => ({
  id: 'b1',
  title: 'Guards! Guards!',
  author: 'Terry Pratchett',
  format: 'epub',
  lastReadAt: null,
  progress: 0,
  syncEnabled: true,
  folderId: null,
  tags: [],
  read: null,
  details: {
    series: 'Discworld',
    seriesIndex: '8',
    publisher: 'Gollancz',
    language: 'en-GB',
    published: '1989-11-01',
    isbn: '',
    description: '',
    genres: ['Fantasy', 'Humor'],
  },
  ...overrides,
})

const folders = [
  { id: 'f1', name: 'Fantasy', parentId: null },
  { id: 'f2', name: 'Discworld', parentId: 'f1' },
  { id: 'f3', name: 'Inbox', parentId: null },
]

test('conditions evaluate every field and operator accurately', () => {
  const b = makeBook({ folderId: 'f2', tags: ['Classic', 'Re-read'], progress: 0.4, lastReadAt: 100 })
  assert.equal(evaluateCondition({ field: 'title', op: 'contains', value: 'guards' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'author', op: 'startsWith', value: 'terry' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'series', op: 'equals', value: 'discworld' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'publisher', op: 'notContains', value: 'penguin' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'language', op: 'equals', value: 'en' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'language', op: 'equals', value: 'English' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'year', op: 'equals', value: '1989' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'year', op: 'before', value: '1990' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'year', op: 'after', value: '1990' }, b, folders), false)
  assert.equal(evaluateCondition({ field: 'format', op: 'in', value: 'epub, fb2' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'format', op: 'in', value: 'cbz, cbr, cb7' }, b, folders), false)
  assert.equal(evaluateCondition({ field: 'genre', op: 'contains', value: 'fant' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'tag', op: 'contains', value: 'classic' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'folder', op: 'equals', value: 'Fantasy / Discworld' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'folder', op: 'equals', value: 'Discworld' }, b, folders), true)
  assert.equal(evaluateCondition({ field: 'status', op: 'equals', value: 'reading' }, b, folders), true)
})

test('resolveFolderPath expands book tokens, drops empty segments, and caps at 3 levels', () => {
  const b = makeBook()
  assert.deepEqual(resolveFolderPath('{author} / {series}', b), ['Terry Pratchett', 'Discworld'])
  assert.deepEqual(resolveFolderPath('Library / {genre} / {author} / {series}', b), ['Library', 'Fantasy', 'Terry Pratchett'])

  const standalone = makeBook({ details: { ...makeBook().details, series: '' } })
  assert.deepEqual(resolveFolderPath('{author}/{series}', standalone), ['Terry Pratchett'])
  assert.deepEqual(resolveFolderPath('{series}', standalone), [])
})

test('multiple matching rules combine tags while first move wins', () => {
  const b = makeBook()
  const rules = [
    {
      id: 'r1',
      name: 'Discworld',
      enabled: true,
      match: 'all',
      conditions: [{ field: 'series', op: 'equals', value: 'Discworld' }],
      actions: { ...emptyActions(), folder: 'Fantasy / Discworld', addTags: ['pratchett'], pin: true },
    },
    {
      id: 'r2',
      name: 'Fantasy',
      enabled: true,
      match: 'any',
      conditions: [{ field: 'genre', op: 'contains', value: 'fantasy' }],
      actions: { ...emptyActions(), folder: 'Other', addTags: ['fantasy', 'pratchett'], sync: false },
    },
  ]
  const plan = planBook(b, rules, folders, [], 'manual')
  assert.ok(plan)
  assert.deepEqual(plan.moveTo, ['Fantasy', 'Discworld'])
  assert.deepEqual(plan.addTags, ['pratchett', 'fantasy'])
  assert.equal(plan.pin, true)
  assert.equal(plan.sync, false)
})

test('automatic runs protect books placed in a folder by hand unless rule checks folder or finished status', () => {
  const inInbox = makeBook({ folderId: 'f3', read: true })
  const authorRule = {
    id: 'r1',
    name: 'By author',
    enabled: true,
    match: 'all',
    conditions: [{ field: 'author', op: 'isNotEmpty', value: '' }],
    actions: { ...emptyActions(), folder: '{author}', addTags: ['sorted'] },
  }
  const finishedRule = {
    id: 'r2',
    name: 'Finished',
    enabled: true,
    match: 'all',
    conditions: [{ field: 'status', op: 'equals', value: 'finished' }],
    actions: { ...emptyActions(), folder: 'Read' },
  }

  // On auto-added, book already in Inbox is NOT moved by authorRule, though its tag is still added.
  const addedPlan = planBook(inInbox, [authorRule], folders, [], 'auto-added')
  assert.ok(addedPlan)
  assert.equal(addedPlan.moveTo, null)
  assert.deepEqual(addedPlan.addTags, ['sorted'])

  // On auto-finished, a rule matching status DOES move it to Read.
  const finPlan = planBook(inInbox, [finishedRule], folders, [], 'auto-finished')
  assert.ok(finPlan)
  assert.deepEqual(finPlan.moveTo, ['Read'])

  // Manual run with onlyUnfiled=false moves it; with onlyUnfiled=true protects it.
  assert.deepEqual(planBook(inInbox, [authorRule], folders, [], 'manual', { onlyUnfiled: false })?.moveTo, ['Terry Pratchett'])
  assert.equal(planBook(inInbox, [authorRule], folders, [], 'manual', { onlyUnfiled: true })?.moveTo, null)
})

test('no-op plans return null and ruleFromBook pre-fills sensibly', () => {
  const already = makeBook({ folderId: 'f2', tags: ['pratchett'] })
  const rule = {
    id: 'r1',
    name: 'Discworld',
    enabled: true,
    match: 'all',
    conditions: [{ field: 'series', op: 'equals', value: 'Discworld' }],
    actions: { ...emptyActions(), folder: 'Fantasy / Discworld', addTags: ['Pratchett'] },
  }
  assert.equal(planLibrary([already], [rule], folders, [], 'manual').length, 0)

  const fromSeries = ruleFromBook(makeBook())
  assert.equal(fromSeries.conditions[0].field, 'series')
  assert.equal(fromSeries.actions.folder, 'Terry Pratchett / Discworld')

  const fromAuthor = ruleFromBook(makeBook({ details: { ...makeBook().details, series: '' } }))
  assert.equal(fromAuthor.conditions[0].field, 'author')

  const parsed = parseRules(JSON.stringify([fromSeries, { bad: true }]))
  assert.equal(parsed.length, 2)
  assert.equal(matchesRule({ ...fromSeries, enabled: false }, makeBook(), folders), false)
})
