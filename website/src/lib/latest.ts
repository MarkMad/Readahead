// In the browser: points the download links (data-file: how the file's name ends) straight at the latest release's files,
// and says how large each is. When GitHub does not answer, they lead to the release's page.
const MB = ({ ru: 'МБ', fr: 'Mo' } as Record<string, string>)[document.documentElement.lang] ?? 'MB'
const api = document.querySelector<HTMLElement>('[data-releases]')?.dataset.releases
if (api)
  fetch(api)
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(({ assets }: { assets: { name: string; size: number; browser_download_url: string }[] }) => {
      for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-file]')) {
        const asset = assets.find((a) => a.name.endsWith(link.dataset.file!))
        if (!asset) continue
        link.href = asset.browser_download_url
        link.hidden = false
        link.querySelector('small')!.append(` · ${Math.round(asset.size / 1048576)} ${MB}`)
      }
    })
    .catch(() => {})
