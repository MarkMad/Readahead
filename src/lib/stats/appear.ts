/** Attach to a card: it moves when it is first seen (`data-seen`, stats.css), not while it is still below the screen. */
export function appear(el: HTMLElement) {
  const eye = new IntersectionObserver(([e]) => {
    if (!e!.isIntersecting) return
    el.dataset.seen = ''
    eye.disconnect()
  }, { threshold: 0.05 })
  eye.observe(el)
  return () => eye.disconnect()
}
