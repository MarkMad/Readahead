// Interactive 60-second A/B reading benchmark comparing normal serif text against Readahead's FixationReader bolding.
import { renderFixation } from './fixation'

interface Passage {
  id: string
  book: string
  author: string
  slug: string
  paragraphs: string[]
  question: string
  options: string[]
  correct: number
}

interface SpeedTestConfig {
  lang: string
  strings: Record<string, string>
  howLongUrl: string
}

const PASSAGES: Passage[] = [
  {
    id: 'pride',
    book: 'Pride and Prejudice',
    author: 'Jane Austen',
    slug: 'pride-and-prejudice',
    paragraphs: [
      'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife. However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.',
      '“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?” Mr. Bennet replied that he had not. “But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it. Netherfield is taken by a young man of large fortune from the north of England; he came down on Monday in a chaise and four to see the place, and was so much delighted with it that he agreed with Mr. Morris immediately; his name is Bingley.”',
    ],
    question: 'What is the name of the wealthy young man who rented Netherfield Park?',
    options: ['Mr. Bingley', 'Mr. Wickham', 'Mr. Collins'],
    correct: 0,
  },
  {
    id: 'moby',
    book: 'Moby-Dick',
    author: 'Herman Melville',
    slug: 'moby-dick',
    paragraphs: [
      'Call me Ishmael. Some years ago—never mind how long precisely—having little or no money in my purse, and nothing particular to interest me on shore, I thought I would sail about a little and see the watery part of the world. It is a way I have of driving off the spleen and regulating the circulation.',
      'Whenever I find myself growing grim about the mouth; whenever it is a damp, drizzly November in my soul; whenever I find myself involuntarily pausing before quiet shops, and bringing up the rear of every slow procession in town, I account it high time to get to sea as soon as I can. Look at the crowds of water-gazers standing along the docks of Manhattan, all fixed in ocean reveries as if drawn by a magnet toward the harbor.',
    ],
    question: 'Which month does Ishmael mention when describing his urge to go to sea?',
    options: ['March', 'November', 'July'],
    correct: 1,
  },
]

const PREVIEW_TEXT =
  'Readahead bolds the opening letters of every word so your eye has an anchor to land on—locally, offline, and free in every book you own.'

const wordCount = (p: Passage) =>
  p.paragraphs.join(' ').trim().split(/\s+/).filter(Boolean).length

const fmt = (template: string, vars: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))

function formatHours(hours: number): string {
  const totalMin = Math.max(1, Math.round(hours * 60))
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

function renderScoreCardCanvas(opts: {
  normalWpm: number
  bionicWpm: number
  verdict: string
  comprehension: string
  normalLabel: string
  bionicLabel: string
  wpmUnit: string
}): HTMLCanvasElement {
  const w = 1200
  const h = 630
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  // Warm book-paper card background
  ctx.fillStyle = '#faf7f0'
  ctx.fillRect(0, 0, w, h)

  // Subtle editorial border
  ctx.strokeStyle = 'rgba(29, 29, 27, 0.14)'
  ctx.lineWidth = 2
  ctx.strokeRect(36, 36, w - 72, h - 72)

  // Crimson accent top ribbon
  ctx.fillStyle = '#a4202a'
  ctx.fillRect(36, 36, w - 72, 8)

  // Eyebrow
  ctx.fillStyle = '#a4202a'
  ctx.font = '600 22px system-ui, -apple-system, sans-serif'
  ctx.fillText('READAHEAD · 60-SECOND READING BENCHMARK', 84, 114)

  // Big verdict headline
  ctx.fillStyle = '#1d1d1b'
  ctx.font = '700 54px Georgia, "Times New Roman", serif'
  ctx.fillText(opts.verdict, 84, 192)

  // Comprehension pill text
  ctx.fillStyle = '#5c5a54'
  ctx.font = '500 24px system-ui, -apple-system, sans-serif'
  ctx.fillText(opts.comprehension, 84, 244)

  // Bars
  const maxWpm = Math.max(opts.normalWpm, opts.bionicWpm, 100)
  const barMaxW = 680
  const rows = [
    { label: opts.bionicLabel, wpm: opts.bionicWpm, color: '#a4202a', y: 318 },
    { label: opts.normalLabel, wpm: opts.normalWpm, color: '#3b3a36', y: 422 },
  ]
  for (const row of rows) {
    ctx.fillStyle = '#4b4a46'
    ctx.font = '600 24px system-ui, -apple-system, sans-serif'
    ctx.fillText(row.label, 84, row.y)

    // Track
    ctx.fillStyle = 'rgba(29, 29, 27, 0.08)'
    ctx.beginPath()
    ctx.roundRect(84, row.y + 18, barMaxW, 38, 10)
    ctx.fill()

    // Value bar
    const fillW = Math.max(48, Math.round((row.wpm / maxWpm) * barMaxW))
    ctx.fillStyle = row.color
    ctx.beginPath()
    ctx.roundRect(84, row.y + 18, fillW, 38, 10)
    ctx.fill()

    // WPM readout
    ctx.fillStyle = '#1d1d1b'
    ctx.font = '700 36px system-ui, -apple-system, sans-serif'
    ctx.fillText(`${row.wpm} ${opts.wpmUnit}`, 84 + barMaxW + 32, row.y + 50)
  }

  // Footer
  ctx.fillStyle = '#74726b'
  ctx.font = '500 21px system-ui, -apple-system, sans-serif'
  ctx.fillText('readaheadnow.com/speed-test', 84, 554)
  ctx.textAlign = 'right'
  ctx.fillText('Free & open-source ebook reader · FixationReader plugin', w - 84, 554)

  return canvas
}

export function initSpeedTest(root: HTMLElement, config: SpeedTestConfig) {
  const s = config.strings

  const introPanel = root.querySelector<HTMLElement>('[data-stage="intro"]')!
  const readPanel = root.querySelector<HTMLElement>('[data-stage="read"]')!
  const checkPanel = root.querySelector<HTMLElement>('[data-stage="check"]')!
  const resultPanel = root.querySelector<HTMLElement>('[data-stage="result"]')!

  const previewText = root.querySelector<HTMLElement>('[data-preview-text]')!
  const previewToggle = root.querySelector<HTMLInputElement>('[data-preview-toggle]')!
  const startBtn = root.querySelector<HTMLButtonElement>('[data-start]')!

  const roundBadge = root.querySelector<HTMLElement>('[data-round-badge]')!
  const modeBadge = root.querySelector<HTMLElement>('[data-mode-badge]')!
  const bookCredit = root.querySelector<HTMLElement>('[data-book-credit]')!
  const timerEl = root.querySelector<HTMLElement>('[data-timer]')!
  const passageBox = root.querySelector<HTMLElement>('[data-passage]')!
  const doneBtn = root.querySelector<HTMLButtonElement>('[data-done-reading]')!

  const questionEl = root.querySelector<HTMLElement>('[data-question]')!
  const optionsBox = root.querySelector<HTMLElement>('[data-options]')!

  const verdictEl = root.querySelector<HTMLElement>('[data-verdict]')!
  const compEl = root.querySelector<HTMLElement>('[data-comprehension]')!
  const bionicWpmEl = root.querySelector<HTMLElement>('[data-bionic-wpm]')!
  const normalWpmEl = root.querySelector<HTMLElement>('[data-normal-wpm]')!
  const bionicBar = root.querySelector<HTMLElement>('[data-bionic-bar]')!
  const normalBar = root.querySelector<HTMLElement>('[data-normal-bar]')!
  const insightEl = root.querySelector<HTMLElement>('[data-insight]')!
  const calcLink = root.querySelector<HTMLAnchorElement>('[data-calc-link]')!
  const copyBtn = root.querySelector<HTMLButtonElement>('[data-copy]')!
  const downloadBtn = root.querySelector<HTMLButtonElement>('[data-download-card]')!
  const retakeBtn = root.querySelector<HTMLButtonElement>('[data-retake]')!

  function drawPreview() {
    previewText.replaceChildren(renderFixation(PREVIEW_TEXT, previewToggle.checked, 40, false))
  }
  previewToggle.addEventListener('change', drawPreview)
  drawPreview()

  interface RoundPlan {
    passage: Passage
    bionic: boolean
  }
  interface RoundResult {
    bionic: boolean
    wpm: number
    seconds: number
    correct: boolean
  }

  let plan: RoundPlan[] = []
  let roundIdx = 0
  let startedAt = 0
  let tickTimer = 0
  let results: RoundResult[] = []
  let lastSummaryText = ''
  let lastCanvas: HTMLCanvasElement | null = null

  function showStage(stage: 'intro' | 'read' | 'check' | 'result') {
    introPanel.hidden = stage !== 'intro'
    readPanel.hidden = stage !== 'read'
    checkPanel.hidden = stage !== 'check'
    resultPanel.hidden = stage !== 'result'
  }

  function startTest() {
    const swapPassages = Math.random() < 0.5
    const bionicFirst = Math.random() < 0.5
    const order = swapPassages ? [PASSAGES[1]!, PASSAGES[0]!] : [PASSAGES[0]!, PASSAGES[1]!]
    plan = [
      { passage: order[0]!, bionic: bionicFirst },
      { passage: order[1]!, bionic: !bionicFirst },
    ]
    roundIdx = 0
    results = []
    beginRound()
  }

  function beginRound() {
    const current = plan[roundIdx]!
    roundBadge.textContent = fmt(s.roundLabel, { n: roundIdx + 1 })
    modeBadge.textContent = current.bionic ? s.modeBionic : s.modeNormal
    modeBadge.dataset.mode = current.bionic ? 'bionic' : 'normal'
    bookCredit.textContent = `${current.passage.book} — ${current.passage.author}`

    passageBox.replaceChildren(
      ...current.passage.paragraphs.map((para) => {
        const p = document.createElement('p')
        p.append(renderFixation(para, current.bionic, 40, false))
        return p
      }),
    )

    showStage('read')
    startedAt = performance.now()
    timerEl.textContent = '0s'
    clearInterval(tickTimer)
    tickTimer = window.setInterval(() => {
      const secs = Math.floor((performance.now() - startedAt) / 1000)
      timerEl.textContent = `${secs}s`
    }, 250)
    readPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  doneBtn.addEventListener('click', () => {
    clearInterval(tickTimer)
    const elapsedSec = Math.max(3, (performance.now() - startedAt) / 1000)
    const current = plan[roundIdx]!
    const wpm = Math.min(950, Math.max(40, Math.round((wordCount(current.passage) / elapsedSec) * 60)))

    questionEl.textContent = current.passage.question
    optionsBox.replaceChildren(
      ...current.passage.options.map((opt, idx) => {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'st-option'
        btn.textContent = opt
        btn.addEventListener('click', () => {
          results.push({ bionic: current.bionic, wpm, seconds: elapsedSec, correct: idx === current.passage.correct })
          roundIdx++
          if (roundIdx < plan.length) beginRound()
          else showResults()
        })
        return btn
      }),
    )
    showStage('check')
  })

  function showResults() {
    const bionic = results.find((r) => r.bionic)!
    const normal = results.find((r) => !r.bionic)!
    const diffPct = Math.round(((bionic.wpm - normal.wpm) / Math.max(1, normal.wpm)) * 100)
    const absPct = Math.abs(diffPct)
    const score = results.filter((r) => r.correct).length

    let verdict: string
    if (diffPct >= 3) verdict = fmt(s.verdictFaster, { pct: absPct })
    else if (diffPct <= -3) verdict = fmt(s.verdictSlower, { pct: absPct })
    else verdict = fmt(s.verdictTie, { pct: `${diffPct >= 0 ? '+' : ''}${diffPct}` })

    verdictEl.textContent = verdict
    compEl.textContent = fmt(s.comprehension, { score })
    bionicWpmEl.textContent = `${bionic.wpm} ${s.wpmUnit}`
    normalWpmEl.textContent = `${normal.wpm} ${s.wpmUnit}`

    const maxWpm = Math.max(bionic.wpm, normal.wpm, 100)
    bionicBar.style.width = `${Math.max(12, Math.round((bionic.wpm / maxWpm) * 100))}%`
    normalBar.style.width = `${Math.max(12, Math.round((normal.wpm / maxWpm) * 100))}%`

    const bestWpm = Math.max(bionic.wpm, normal.wpm)
    // Pride and Prejudice: 122,189 words
    const prideHours = 122189 / (bestWpm * 60)
    insightEl.textContent = fmt(s.bookInsight, { wpm: bestWpm, time: formatHours(prideHours) })
    calcLink.href = `${config.howLongUrl}?wpm=${bestWpm}`

    lastSummaryText = `${verdict} — ${bionic.wpm} ${s.wpmUnit} (FixationReader) vs ${normal.wpm} ${s.wpmUnit} (${s.normalLabel}), ${score}/2 comprehension. Test yours: https://readaheadnow.com/speed-test`
    lastCanvas = renderScoreCardCanvas({
      normalWpm: normal.wpm,
      bionicWpm: bionic.wpm,
      verdict,
      comprehension: fmt(s.comprehension, { score }),
      normalLabel: s.normalLabel,
      bionicLabel: s.bionicLabel,
      wpmUnit: s.wpmUnit,
    })

    showStage('result')
    resultPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lastSummaryText)
      const prev = copyBtn.textContent
      copyBtn.textContent = s.copiedBtn
      setTimeout(() => (copyBtn.textContent = prev), 2000)
    } catch {}
  })

  downloadBtn.addEventListener('click', () => {
    if (!lastCanvas) return
    const link = document.createElement('a')
    link.download = 'readahead-speed-test.png'
    link.href = lastCanvas.toDataURL('image/png')
    link.click()
  })

  startBtn.addEventListener('click', startTest)
  retakeBtn.addEventListener('click', startTest)
}
