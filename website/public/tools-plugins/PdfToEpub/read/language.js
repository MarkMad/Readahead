// Which language a text is in, by its most common small words.

const COMMON = {
  en: 'the of and to in is that it was for with as his on be at by this had not are but from or have an they which one you were her all she there would their',
  fr: 'le la les de des et est un une que qui dans pour pas sur ce il elle au aux du ne se plus par avec son sa ses nous vous mais ou cette été',
  de: 'der die das und ist in den von zu mit sich des auf für nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie',
  es: 'el la los las de y en que es un una por con para no se del al lo como más pero sus le ya o este sí porque esta entre cuando muy sin sobre',
  it: 'il la le di e che è un una in per con non si del della dei gli da al sono come più ma anche nel alla questo ha i lo se suo sua',
  pt: 'o a os as de e que do da em um para é com não uma no na se por mais dos como mas foi ao ele das tem à seu sua ou ser quando muito',
  nl: 'de het een en van in is dat op te zijn met voor niet aan er om ook als dan maar bij uit nog wordt door naar heeft hij ze was',
  pl: 'i w na z do nie się że to jest o a jak po co ale za od przez przy dla są tym był tak już tylko oraz może jego',
  ro: 'și şi în a de la un o cu pe că nu din care mai este pentru sau au fost să se ce al ale lui ei prin dar era după',
  ru: 'и в не на я что он с как это по но она из у за от так его к все было бы о же ты мы их был только мне для',
  uk: 'і в не на я що він з як це по але вона із у за від так його до все було б о же ти ми їх був тільки мені для та є',
}
const LISTS = Object.entries(COMMON).map(([language, words]) => [language, new Set(words.split(' '))])

/** The words of a text, counted. */
export function counted(text) {
  const words = new Map()
  for (const w of text.toLowerCase().match(/\p{L}+/gu) ?? []) words.set(w, (words.get(w) ?? 0) + 1)
  return words
}

/**
 * `words` is a Map of how often each is there. Gives back 'en' and so on, or null when it is none of these for sure.
 * `least`: with fewer words than this it is not.
 */
export function languageOf(words, least = 40) {
  let all = 0
  const scores = new Map(LISTS.map(([l]) => [l, 0]))
  for (const [word, n] of words) {
    all += n
    for (const [l, list] of LISTS) if (list.has(word)) scores.set(l, scores.get(l) + n)
  }
  const [first, second] = [...scores].sort((a, b) => b[1] - a[1])
  return all > least && first[1] > all * 0.12 && first[1] > second[1] * 1.1 ? first[0] : null
}
