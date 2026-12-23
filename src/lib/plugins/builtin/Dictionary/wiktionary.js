// What en.wiktionary.org knows about a word: its definitions are in English, the words in almost any language. The text
// is free to use under CC BY-SA, naming where it came from.

const SITE = 'https://en.wiktionary.org'
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

const plain = (text) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) =>
    name ? (NAMED[name] ?? all) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(number)),
  )

/** The HTML of a definition as pieces of text: which are bold or italic, and the word a link leads to. */
export function pieces(html) {
  const out = []
  let link = null
  const on = { b: 0, i: 0 }
  for (const [, tag, text] of html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '').matchAll(/<([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) {
      out.push({ text: plain(text), link, bold: on.b > 0, italic: on.i > 0 })
      continue
    }
    const [, end, name] = /^(\/?)(\w+)/.exec(tag) ?? []
    if (name === 'a') link = end ? null : word(/href="\/wiki\/([^":#]+)["#]/.exec(tag)?.[1])
    else if (name === 'b' || name === 'i') on[name] += end ? -1 : 1
    else if (name === 'li' && !end) out.push({ text: '\n• ', link: null })
  }
  return out
}
function word(path) {
  try {
    return path ? decodeURIComponent(path).replace(/_/g, ' ') : null
  } catch {
    return null
  }
}

export const textOf = (parts) => parts.map((p) => p.text).join('').replace(/\s+/g, ' ').trim()

/** A selection as it would be looked up: without the marks around it and the hyphens a line break left in. */
export const clean = (words) => words.replace(/\u00ad/g, '').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

export const pageOf = (word) => `${SITE}/wiki/${encodeURIComponent(word.replace(/ /g, '_'))}`

/** The languages a word is found in: `[{ code, language, senses: [{ part, definitions: [{ text, examples }] }] }]`. */
function read(answer) {
  const found = new Map()
  for (const [code, parts] of Object.entries(answer)) {
    for (const { language, partOfSpeech, definitions } of parts) {
      const list = definitions
        .map((d) => ({
          text: pieces(d.definition),
          form: d.definition.includes('form-of-definition'),
          examples: (d.parsedExamples ?? []).map((x) => ({ text: pieces(x.example), translation: pieces(x.translation ?? '') })),
        }))
        .filter((d) => textOf(d.text))
      if (!list.length) continue
      const known = found.get(language) ?? { code: language === 'Translingual' || code === 'other' ? '' : code, language, senses: [] }
      const same = known.senses.find((s) => s.part === partOfSpeech)
      if (same) same.definitions.push(...list)
      else known.senses.push({ part: partOfSpeech, definitions: list })
      found.set(language, known)
    }
  }
  return [...found.values()]
}

async function ask(api, word) {
  const r = await api.fetch(`${SITE}/api/rest_v1/page/definition/${encodeURIComponent(word.replace(/ /g, '_'))}?redirect=false`)
  if (r.status === 404) return []
  if (!r.ok) throw new Error(`Wiktionary answered ${r.status}`)
  return read(r.json())
}

const asked = new Map()

/**
 * Look a word up. `languages`: the ones it is probably in, the likeliest first. Gives back `{ word, groups, also }`, or
 * null when there is nothing. A capital may be there only because a sentence starts with the word, so that is looked up
 * both ways: `also` is the one not shown.
 */
export async function lookUp(api, words, languages) {
  const given = clean(words)
  const lower = given.toLowerCase()
  const both = [...new Set([given, lower])].map((word) => {
    if (!asked.has(word)) {
      const answer = ask(api, word)
      asked.set(word, answer)
      answer.catch(() => asked.delete(word))
    }
    return asked.get(word).then((groups) => ({ word, groups: inOrder(groups, languages) }))
  })
  const answers = await Promise.allSettled(both)
  const found = answers.filter((a) => a.status === 'fulfilled' && a.value.groups.length).map((a) => a.value)
  const failed = answers.find((a) => a.status === 'rejected')
  if (!found.length && failed) throw failed.reason
  if (!found.length) return null
  const real = (f) => f.groups[0].senses.some((s) => s.definitions.some((d) => !d.form))
  // "Paris" is not the plural of "pari", but "House" at the start of a sentence is a house.
  if (found.length > 1 && real(found[1]) && rank(found[1].groups[0], languages) <= rank(found[0].groups[0], languages)) found.reverse()
  return { ...found[0], also: found[1]?.word ?? null }
}

const rank = (group, languages) => {
  const at = languages.indexOf(group.code)
  return at < 0 ? languages.length : at
}
const inOrder = (groups, languages) => [...groups].sort((a, b) => rank(a, languages) - rank(b, languages))
