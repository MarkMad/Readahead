/** On the last element of a list that is made as it is scrolled to: calls `more` when it comes near. */
export const nearEnd = (more: () => void) => (node: HTMLElement) => {
  const seen = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && more(), { rootMargin: '400px' })
  seen.observe(node)
  return () => seen.disconnect()
}
