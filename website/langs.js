// The language menu at the top of each page. The choice is remembered, so the site's own address (go.js) opens in it
// next time, and the menu closes on a click anywhere else.
for (const a of document.querySelectorAll('.langs a'))
  a.addEventListener('click', () => {
    try {
      localStorage.setItem('lang', a.hreflang)
    } catch {}
  })
document.addEventListener('click', (e) => {
  const open = document.querySelector('.langs[open]')
  if (open && !open.contains(e.target)) open.open = false
})
