import { cubicOut } from 'svelte/easing'
import { slide } from 'svelte/transition'
import { settings } from '../settings/settings.svelte'

/** Animation duration, or 0 when "Animations" is turned off in settings. */
export const animDuration = (ms: number) => (settings.animations ? ms : 0)

/** Portal an element to `document.body` so ancestor stacking/overflow never clips it. */
export function toBody(node: HTMLElement) {
  document.body.appendChild(node)
  return () => node.remove()
}

/** A menu or popover scaling smoothly into place. */
export function pop(from = 0.85, ms = 150) {
  return (_node: Element) => ({
    duration: animDuration(ms),
    easing: cubicOut,
    css: (t: number) => `opacity: ${t}; transform: scale(${from + (1 - from) * t})`,
  })
}

/** A list hanging under a field: it drops a little into place as it fades in, and lifts away as it goes. */
export function dropDown(_node: Element) {
  return {
    duration: animDuration(170),
    easing: cubicOut,
    css: (t: number, u: number) => `opacity: ${t}; translate: 0 ${-8 * u}px`,
  }
}

/** Something put away: it fades and folds shut, and what is below moves up into its place (and back, as it returns). */
export function fold(node: Element) {
  const fold = slide(node, { duration: animDuration(260), easing: cubicOut })
  return { ...fold, css: (t: number, u: number) => `${fold.css!(t, u)}; opacity: ${t * t};` }
}
