// Points the download buttons straight at the files of the latest release, whose names carry the version. Without
// this (scripts off, or GitHub refuses) they open the latest release's page instead.
if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add('on-android')

// Megabytes, as the page's language writes them.
const MB = { ru: 'МБ', fr: 'Mo' }[document.documentElement.lang] ?? 'MB'

const FILES = { windows: /-setup\.exe$/, android: /\.apk$/ }

fetch('https://api.github.com/repos/TimurCravtov/Readahead/releases/latest')
  .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
  .then(({ tag_name, assets }) => {
    for (const button of document.querySelectorAll('[data-download]')) {
      const file = assets.find((a) => FILES[button.dataset.download].test(a.name))
      if (!file) continue
      button.href = file.browser_download_url
      const note = button.querySelector('small')
      note.textContent += ` · ${tag_name} · ${Math.round(file.size / 1048576)} ${MB}`
    }
  })
  .catch(() => {})
