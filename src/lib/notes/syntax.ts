// What a note's Markdown and math are, for the three that read them: the editor (livePreview.ts), the renderer
// (render.ts) and the Markdown export. Nothing is imported here, so `npm test` runs it as it is.

/** `$x$`: no space just inside the dollars and no digit after them, so "$5 and $10" stays money. */
export const INLINE_MATH = /^\$(?![\s$])((?:\\.|[^\\$\n])*?(?:\\.|[^\\$\s]))\$(?![\d$])/
/** `$$x$$` in the middle of a line. */
export const DISPLAY_MATH = /^\$\$((?:\\.|[^\\$\n])+?)\$\$/
/** `$$ … $$` on lines of its own. No blank line inside: one left open takes no more than its paragraph. */
export const BLOCK_MATH = /^ {0,3}\$\$((?:(?!\$\$|\n[ \t]*\n)[\s\S])+?)\$\$[ \t]*(?=\n|$)/

/** Whether a note may read differently as Markdown. A plain one is shown as it is, with no renderer loaded. */
export const mayBeMarkdown = (text: string) =>
  /[\\`*_~#>[\]$|<&]|https?:\/\/|www\.|^\s*(?:[-+]|\d+[.)])\s|^(?: {4}|\t)|^\s*(?:-{3,}|=+)\s*$/m.test(text)

/** Code spans and math, which keep what is in them as written. */
const AS_WRITTEN = /(`+)(?:(?!\1)[^])+?\1|\$\$(?:\\.|[^\\$])+?\$\$|\$(?![\s$])(?:\\.|[^\\$])*?(?:\\.|[^\\$\s])\$(?![\d$])/g

/** A line of words with nothing left in it that would run or load on being opened elsewhere. */
function harmless(words: string): string {
  return words
    // A tag or a comment is shown, not obeyed. (`<https://…>` is Markdown's own link.)
    .replace(/(\\*)<(?=[A-Za-z!/?])(?!(?:https?|mailto):)/g, (all, slashes: string) => (slashes.length % 2 ? all : `${slashes}\\<`))
    // Links that run code or reach into the computer go nowhere.
    .replace(/(\]\(\s*<?|^ {0,3}\[[^\]]+\]:\s*<?)\s*(?:javascript|vbscript|data|file):/gi, '$1#')
}

function cleanLine(line: string): string {
  let out = ''
  let at = 0
  for (const m of line.matchAll(AS_WRITTEN)) {
    out += harmless(line.slice(at, m.index)) + m[0]
    at = m.index + m[0].length
  }
  return out + harmless(line.slice(at))
}

/**
 * A note as it goes into an exported Markdown document, under a heading of `level` (3 is `###`): its own headings go
 * below that one, what it leaves open (a code block, math) is closed so the rest of the document is not swallowed, and
 * HTML and script links in it are made harmless.
 */
export function forMarkdownExport(note: string, level: number): string {
  const heading = (n: number) => '#'.repeat(Math.min(6, level + n))
  const out: string[] = []
  let fence = ''
  let math = false
  for (const line of note.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      out.push(line)
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1]
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = ''
      continue
    }
    if (math) {
      out.push(line)
      if (line.includes('$$')) math = false
      continue
    }
    const opened = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1]
    if (opened) {
      fence = opened
      out.push(line)
      continue
    }
    if (/^ {0,3}\$\$/.test(line) && line.split('$$').length === 2) {
      math = true
      out.push(line)
      continue
    }
    // A line of = or - under words makes them a heading: written the other way, so it can be moved down too.
    const under = /^ {0,3}(=+|-+)[ \t]*$/.exec(line)?.[1]
    const above = out.at(-1)
    if (under && above?.trim() && !/^\s*(?:[#>|]|[-*+]\s|\d+[.)]\s|\$\$|```|~~~)/.test(above)) {
      out[out.length - 1] = `${heading(under[0] === '=' ? 1 : 2)} ${above.trim()}`
      continue
    }
    out.push(cleanLine(line.replace(/^ {0,3}(#{1,6})(?=\s|$)/, (_, marks: string) => heading(marks.length))))
  }
  if (fence) out.push(fence)
  if (math) out.push('$$')
  return out.join('\n')
}
