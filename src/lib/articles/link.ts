// What was typed or pasted for a web page, and what came from there: no page needed here, so npm test can run it.

/** The address in what was typed or pasted: "example.com/post", or a message with a link in it. Null if there is none. */
export function addressIn(typed: string): string | null {
  const said = typed.trim()
  const link = /https?:\/\/[^\s<>"]+/i.exec(said)?.[0].replace(/[.,;:!?'»”]+$/, '')
  const plain = link ?? (/^[^\s/@:]+\.[^\s/@:.]{2,}(:\d+)?([/?#]\S*)?$/.test(said) ? `https://${said}` : null)
  if (!plain) return null
  try {
    // A bracket that closes one before the link is not part of it, one that is in the link is: /wiki/Dune_(novel)
    const whole = plain.endsWith(')') && !plain.includes('(') ? plain.slice(0, -1) : plain
    const url = new URL(whole)
    return /^https?:$/.test(url.protocol) && url.hostname ? url.href : null
  } catch {
    return null
  }
}

const starts = (b: Uint8Array, s: string, from = 0) => [...s].every((c, i) => b[from + i] === c.charCodeAt(0))
const looksLikeHtml = (b: Uint8Array) => /^(\ufeff|ï»¿)?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<(!doctype\s+html|html|head|body)\b/i.test(new TextDecoder('latin1').decode(b.subarray(0, 2048)))

/** The format of a book that an address turned out to be of ("pdf"); 'page' for a web page, null for anything else. */
export function kindOf(bytes: Uint8Array, contentType: string, url: string, formats: string[]): string | null {
  if (starts(bytes, '%PDF')) return 'pdf'
  if (starts(bytes, 'PK') && starts(bytes, 'mimetypeapplication/epub+zip', 30)) return 'epub'
  const type = contentType.split(';')[0]!.trim().toLowerCase()
  if (looksLikeHtml(bytes) || type === 'text/html' || type === 'application/xhtml+xml') return 'page'
  const ending = /\.([a-z0-9]+)$/i.exec(new URL(url).pathname)?.[1]?.toLowerCase() ?? ''
  if (formats.includes(ending)) return ending
  if (type === 'text/markdown') return 'md'
  return type === 'text/plain' ? 'txt' : null
}

/** What a file at an address is called. */
export function fileName(url: string, format: string): string {
  const last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''
  let name = last
  try {
    name = decodeURIComponent(last)
  } catch {
    /* A stray % in it. */
  }
  name = name.replace(new RegExp(`\\.${format}$`, 'i'), '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim()
  return `${name || new URL(url).hostname}.${format}`
}

/** A page's text, in the encoding it says it is in, or else the one it turns out to be in. */
export function decodePage(bytes: Uint8Array, contentType: string): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const said = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1]
  const read = (name: string, fatal: boolean) => {
    try {
      return new TextDecoder(name, { fatal }).decode(bytes)
    } catch {
      return null
    }
  }
  // Right UTF-8 is hardly ever anything else, whatever the page says.
  return read('utf-8', true) ?? (said && !/^utf-?8$/i.test(said) ? read(said, false) : null) ?? read(said ? 'utf-8' : 'windows-1252', false)!
}

/** The name of a website from the end of its page's title: "Heat map - Wikipedia". */
export function siteInTitle(whole: string, title: string): string {
  const rest = whole.trim().startsWith(title.trim()) ? whole.trim().slice(title.trim().length) : ''
  const name = /^\s*(?:[|–—·•»/-]|::)\s*(?:.*\s(?:[|–—·•»/]|-|::)\s)?(.{2,40})$/.exec(rest)?.[1]?.trim() ?? ''
  return name
}

/** The same when only the page's title is known, if its last part is in the website's address: "Heat map - Wikipedia". */
export function siteAtEnd(whole: string, host: string): string {
  const name = /\s(?:[|–—·•»/-]|::)\s+([^|–—·•»]{2,40})$/.exec(whole.trim())?.[1]?.trim() ?? ''
  const plain = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  return plain && host.toLowerCase().split('.').some((part) => part.replace(/-/g, '') === plain) ? name : ''
}

/** A title without its website at the end: "Heat map" of "Heat map - Wikipedia". */
export function withoutSite(title: string, site: string): string {
  if (!site) return title
  // A hyphen or a slash with no space before it is part of a word.
  return title.replace(new RegExp(`(?:\\s*(?:[|–—·•»]|::)|\\s[-/])\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '').trim() || title
}

/** An article's title with its website before it, once: "BBC News: Korean food is having a moment". */
export function titleWithSite(title: string, site: string): string {
  if (!site) return title
  const bare = withoutSite(title, site)
  return bare.toLowerCase().startsWith(site.toLowerCase()) ? bare : `${site}: ${bare}`
}
