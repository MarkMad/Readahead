// What lies over the room: the search, the buttons, the panel with everything that can be changed, and a stick for a thumb.
import { icon } from './icons.js'

/** A button with only a picture. */
export function tool(api, name, label, onclick, more = {}) {
  return api.el('button', { class: 'tool', 'aria-label': label, title: label, onclick, ...more }, icon(name))
}

/**
 * The panel. `state`: what is lit, how bright, and the sound; `change()` after something in it changed. The rest are the
 * plugin's settings.
 */
export function createPanel(api, words, state, change, onClose) {
  const { el, settings } = api
  const line = (name, control) => el('label', { class: 'line' }, el('span', {}, name), control)
  const toggle = (on, set) => el('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e) => set(e.target.checked) })
  const range = (value, least, set) => el('input', { type: 'range', min: least, max: 1, step: 0.01, value, oninput: (e) => set(Number(e.target.value)) })
  const pick = (key, names) =>
    el('select', { onchange: (e) => settings.set(key, e.target.value) }, ...Object.entries(names).map(([value, name]) => el('option', { value, selected: settings.get(key) === value }, name)))
  const put = (key) => (value) => {
    state[key] = value
    change()
  }
  const panel = el('div', { class: 'panel glass', role: 'dialog', 'aria-label': words.room, onkeydown: (e) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    onClose()
  } },
    el('h2', {}, words.lights),
    ...Object.entries(words.things).map(([key, name]) => line(name, toggle(state[key], put(key)))),
    line(words.bright, range(state.bright, 0.15, put('bright'))),
    el('h2', {}, words.sound),
    line(words.sound, toggle(state.sound, put('sound'))),
    line(words.loud, range(state.loud, 0, put('loud'))),
    el('h2', {}, words.room),
    line(words.hour, pick('light', words.hours)),
    line(words.weather, pick('weather', words.weathers)),
    line(words.wood, pick('wood', words.woods)),
    line(words.wall, pick('wall', words.walls)),
    line(words.hands, pick('hands', words.skins)),
    line(words.alive, toggle(settings.get('alive'), (on) => settings.set('alive', on))),
    el('h2', {}, words.all),
    line(words.group, pick('group', words.by)))
  return panel
}

/** A stick to walk with. `move(x, y)`: from -1 to 1 each way. */
export function createStick(api, move) {
  const knob = api.el('i')
  const stick = api.el('div', { class: 'stick glass' }, knob)
  let finger = null
  const go = (x, y) => {
    knob.style.transform = `translate(${x * 30}px, ${y * 30}px)`
    move(x, -y)
  }
  const at = (e) => {
    const box = stick.getBoundingClientRect()
    const [x, y] = [(e.clientX - box.left) / box.width - 0.5, (e.clientY - box.top) / box.height - 0.5]
    const far = Math.max(1, Math.hypot(x, y) / 0.36)
    go(x / 0.36 / far, y / 0.36 / far)
  }
  stick.addEventListener('pointerdown', (e) => {
    finger = e.pointerId
    stick.setPointerCapture(finger)
    at(e)
  })
  stick.addEventListener('pointermove', (e) => e.pointerId === finger && at(e))
  for (const end of ['pointerup', 'pointercancel'])
    stick.addEventListener(end, (e) => {
      if (e.pointerId !== finger) return
      finger = null
      go(0, 0)
    })
  return stick
}
