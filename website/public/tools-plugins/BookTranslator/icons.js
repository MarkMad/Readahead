// Minimal 24x24 line icons matching Readahead's visual style.

const PATHS = {
  translate: ['M4 6h9M8.5 4v2M11 6c-.8 3.5-3.4 6.4-6.5 8M6.5 9.5c1.2 2 3 3.4 5 4.3', 'M12.5 20l4-9 4 9M14 17h5'],
  back: ['M15 6l-6 6 6 6'],
  search: ['M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12z', 'M15 15l5 5'],
  swap: ['M7 5L4 8l3 3', 'M4 8h13', 'M17 13l3 3-3 3', 'M20 16H7'],
  download: ['M12 4v11', 'M7.5 10.5L12 15l4.5-4.5', 'M5 19h14'],
  upload: ['M12 15V4', 'M7.5 8.5L12 4l4.5 4.5', 'M5 15v2.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V15'],
  trash: ['M5 7h14M10 4h4M7 7l.8 11.2A2 2 0 0 0 9.8 20h4.4a2 2 0 0 0 2-1.8L17 7', 'M10 11v5M14 11v5'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  pause: ['M8.5 5.5v13M15.5 5.5v13'],
  play: ['M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5z'],
  save: ['M5 4.5h11l3.5 3.5v11.5a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 19.5z', 'M8.5 4.5v5h7v-5', 'M8.5 21v-6.5h7V21'],
  globe: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 1 0 0-17z', 'M3.5 12h17', 'M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5S14.4 18.1 12 20.5C9.6 18.1 8.4 15.3 8.4 12S9.6 5.9 12 3.5z'],
  book: ['M5 5.5A1.5 1.5 0 0 1 6.5 4H18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 1 5 18.5z', 'M5 17.5A1.5 1.5 0 0 1 6.5 16H19'],
}

const svgEl = (tag, attrs) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}

export function icon(name, size = 18) {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  })
  for (const d of PATHS[name] ?? PATHS.translate) svg.append(svgEl('path', { d }))
  return svg
}
