/**
 * What plugins showed last, by `plugin/id`, so that it is there at once at the next start, and for a plugin that rests.
 */
export function keeper<T>(name: string) {
  function read(): Record<string, T> {
    try {
      return JSON.parse(localStorage.getItem(name) ?? '{}') as Record<string, T>
    } catch {
      return {}
    }
  }
  function change(f: (kept: Record<string, T>) => void) {
    const kept = read()
    f(kept)
    try {
      localStorage.setItem(name, JSON.stringify(kept))
    } catch {
      // No room: it comes a moment later at the next start.
    }
  }
  /** Let go of what plugins showed that are no longer here. */
  function onlyOf(plugins: Set<string>) {
    const gone = Object.keys(read()).filter((key) => !plugins.has(key.split('/')[0]!))
    if (gone.length) change((kept) => gone.forEach((key) => delete kept[key]))
  }
  return { read, change, onlyOf }
}
