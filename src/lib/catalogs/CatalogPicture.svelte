<script lang="ts" module>
  // Catalogs list dozens of books on a page: a home server is asked for a few pictures at a time.
  const AT_ONCE = 4
  let asking = 0
  const waiting: (() => void)[] = []

  async function inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (asking >= AT_ONCE) await new Promise<void>((go) => waiting.push(go))
    else asking++
    try {
      return await run()
    } finally {
      // Its place goes to the next in line.
      const next = waiting.shift()
      if (next) next()
      else asking--
    }
  }
</script>

<script lang="ts">
  import { invoke } from '@tauri-apps/api/core'

  // A book's picture in a catalog. One from a catalog with a password (`catalog`) is fetched by the app, which has it.
  let { url, catalog }: { url: string; catalog: string | null } = $props()

  const direct = $derived(!catalog || !/^https?:/i.test(url))
  let fetched = $state('')

  function load(node: HTMLElement) {
    let gone = false
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        seen.disconnect()
        inTurn(async () => (gone ? null : invoke<ArrayBuffer>('opds_picture', { url, catalog }))).then(
          (bytes) => bytes && !gone && (fetched = URL.createObjectURL(new Blob([bytes]))),
          () => {}, // no picture: its place stays empty
        )
      },
      { rootMargin: '200px' },
    )
    seen.observe(node)
    return () => {
      gone = true
      seen.disconnect()
      if (fetched) URL.revokeObjectURL(fetched)
    }
  }
</script>

{#if direct}
  <img src={url} alt="" loading="lazy" referrerpolicy="no-referrer" />
{:else}
  <span {@attach load}>{#if fetched}<img src={fetched} alt="" />{/if}</span>
{/if}

<style>
  span { width: 100%; height: 100%; }
</style>
