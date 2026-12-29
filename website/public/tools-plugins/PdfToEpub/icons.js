// The pictures on the plugin's buttons, as the app's own: thin round lines on a grid of 24.
const PATHS = {
  book: ['M5 5.5A1.5 1.5 0 0 1 6.5 4H18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 1 5 18.5z', 'M5 17.5A1.5 1.5 0 0 1 6.5 16H19'],
  pdf: ['M6.5 4h7.5l4.5 4.5V19a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 19V5.5A1.5 1.5 0 0 1 6.5 4z', 'M14 4v4.5h4.5', 'M8.5 13h7M8.5 16h5'],
  all: ['M5 4.5h4.5V11H5zM14.5 4.5H19V11h-4.5zM5 14.5h4.5v5H5zM14.5 14.5H19v5h-4.5z'],
  plus: ['M12 5.5v13M5.5 12h13'],
  search: ['M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12z', 'M15 15l5 5'],
  crop: ['M7 3v12a2 2 0 0 0 2 2h12', 'M3 7h12a2 2 0 0 1 2 2v12'],
  turn: ['M19.5 12a7.5 7.5 0 1 1-2.4-5.5', 'M19.8 3.6v4h-4'],
  before: ['M14.5 6l-6 6 6 6'],
  after: ['M9.5 6l6 6-6 6'],
  up: ['M12 19V5.5M6.5 11 12 5.5 17.5 11'],
  down: ['M12 5v13.5M6.5 13l5.5 5.5 5.5-5.5'],
  join: ['M5 6h14M5 18h14', 'M12 8.5v7M9.5 11 12 8.5l2.5 2.5M9.5 13l2.5 2.5 2.5-2.5'],
  trash: ['M5 7h14M10 4h4M7 7l.8 11.2A2 2 0 0 0 9.8 20h4.4a2 2 0 0 0 2-1.8L17 7', 'M10 11v5M14 11v5'],
  undo: ['M8.5 5 4.5 9l4 4', 'M4.5 9H14a5.5 5.5 0 0 1 0 11h-3'],
  again: ['M4.5 12a7.5 7.5 0 1 0 2.4-5.5', 'M4.2 3.6v4h4'],
  words: ['M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16', 'M8 9.5h8M8 12.5h8M8 15.5h5'],
  picture: ['M5.5 4.5h13a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V6a1.5 1.5 0 0 1 1.5-1.5z', 'M4.5 17l4.5-4.5 3.5 3.5 2.5-2.5 4.5 4.5', 'M15 8.7v.1'],
  adjust: ['M8 4v3M8 11v9M16 4v9M16 17v3', 'M5.5 9h5M13.5 15h5'],
  pause: ['M8.5 5.5v13M15.5 5.5v13'],
  play: ['M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5z'],
  closer: ['M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12z', 'M15 15l5 5M8 10.5h5M10.5 8v5'],
  further: ['M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12z', 'M15 15l5 5M8 10.5h5'],
}

const make = (tag, attributes) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  return node
}

export function icon(name, size = 18) {
  const svg = make('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })
  svg.append(...PATHS[name].map((d) => make('path', { d })))
  return svg
}
