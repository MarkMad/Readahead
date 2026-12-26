// The few pictures the plugin draws itself, as the app's: thin round lines on a grid of 24.
const PATHS = {
  left: ['M14.5 6 8.5 12l6 6'],
  right: ['M9.5 6l6 6-6 6'],
  whole: ['M4 11.2 12 4.5l8 6.7', 'M6 10v9.5h12V10', 'M10 19.5v-5h4v5'],
  chair: ['M7 11V7.5A2.5 2.5 0 0 1 9.5 5h5A2.5 2.5 0 0 1 17 7.5V11', 'M4.5 12.5a1.7 1.7 0 0 1 3.4 0V14h8.2v-1.5a1.7 1.7 0 0 1 3.4 0V17h-15z', 'M7 17v2M17 17v2'],
  lamp: ['M8.5 4h7l2.5 7H6z', 'M12 11v8.5M8.5 19.5h7', 'M15.5 11v3'],
  sound: ['M4.5 9.5v5h3L12 18V6L7.5 9.5z', 'M15 9.5a3.5 3.5 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10'],
  silent: ['M4.5 9.5v5h3L12 18V6L7.5 9.5z', 'M15.5 9.8l4.4 4.4M19.9 9.8l-4.4 4.4'],
  fire: ['M12 3.5c1.2 2.4 4.8 4.4 4.8 9.2a4.8 4.8 0 0 1-9.6 0c0-2.1 1-3.8 2.1-5.1.1 1.3.8 2.2 1.7 2.5-.3-2.5.4-4.7 1-6.6z'],
  room: ['M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9', 'M15 5.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM9 14.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z'],
}

const make = (tag, attributes) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  return node
}
export function icon(name, size = 19) {
  const svg = make('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })
  svg.append(...PATHS[name].map((d) => make('path', { d })))
  return svg
}
