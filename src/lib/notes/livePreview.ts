// Live preview for a note, as Obsidian does it: Markdown and math look finished as they are typed, and a piece shows
// how it is written only while the cursor is in it.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import type { MarkdownConfig } from '@lezer/markdown'
import { openLink } from '../platform/links'
import { renderMath, renderNote, safeAddress } from './render'
import { BLOCK_MATH, DISPLAY_MATH, INLINE_MATH } from './syntax'

// ---- Math, for the parser: so that `$a_b_c$` is a formula and not italics ----

export const mathSyntax: MarkdownConfig = {
  defineNodes: [{ name: 'MathInline' }, { name: 'MathBlock', block: true }],
  parseInline: [
    {
      name: 'MathInline',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== 36 /* $ */) return -1
        const rest = cx.slice(pos, cx.end)
        const m = DISPLAY_MATH.exec(rest) ?? INLINE_MATH.exec(rest)
        return m ? cx.addElement(cx.elt('MathInline', pos, pos + m[0].length)) : -1
      },
    },
  ],
  parseBlock: [
    {
      name: 'MathBlock',
      endLeaf: (_, line) => line.text.startsWith('$$', line.pos),
      parse(cx, line) {
        if (!line.text.startsWith('$$', line.pos)) return false
        const rest = line.text.slice(line.pos + 2)
        const closes = rest.indexOf('$$')
        // `$$x$$ and more` is math in a line of words, not a block.
        if (closes >= 0 && rest.slice(closes + 2).trim()) return false
        const from = cx.lineStart + line.pos
        let to = cx.lineStart + line.text.length
        let more = cx.nextLine()
        if (closes < 0) {
          while (more && line.text.slice(line.pos).trim()) {
            const last = line.text.trimEnd().endsWith('$$')
            to = cx.lineStart + line.text.length
            more = cx.nextLine()
            if (last) break
          }
        }
        cx.addElement(cx.elt('MathBlock', from, to))
        return true
      },
    },
  ],
}

// ---- Widgets ----

/** A press on something drawn puts the cursor in what it was drawn from, which shows it. */
function reveal(view: EditorView, el: HTMLElement, into: number) {
  el.addEventListener('mousedown', (e) => {
    e.preventDefault()
    view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, view.posAtDOM(el) + into) } })
    view.focus()
  })
}

class Formula extends WidgetType {
  constructor(readonly tex: string, readonly display: boolean, readonly block: boolean, readonly preview = false) {
    super()
  }
  eq(o: Formula) {
    return o.tex === this.tex && o.display === this.display && o.block === this.block && o.preview === this.preview
  }
  toDOM(view: EditorView) {
    const math = renderMath(this.tex, this.display)
    const el = document.createElement(this.block ? 'div' : 'span')
    el.className = this.block ? 'cm-md-mathblock' : 'cm-md-mathinline'
    if (this.preview) {
      el.classList.add('cm-md-preview')
      el.addEventListener('mousedown', (e) => e.preventDefault()) // the cursor stays in what is being written
    } else reveal(view, el, this.display ? 2 : 1)
    el.append(math)
    return el
  }
  ignoreEvent() {
    return false
  }
}

class Table extends WidgetType {
  constructor(readonly source: string) {
    super()
  }
  eq(o: Table) {
    return o.source === this.source
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'md cm-md-table'
    el.append(renderNote(this.source, false))
    reveal(view, el, 2)
    return el
  }
  ignoreEvent() {
    return false
  }
}

class Bullet extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'cm-md-bullet'
    el.textContent = '•'
    return el
  }
  ignoreEvent() {
    return false
  }
}

class Checkbox extends WidgetType {
  constructor(readonly done: boolean) {
    super()
  }
  eq(o: Checkbox) {
    return o.done === this.done
  }
  toDOM(view: EditorView) {
    const el = document.createElement('input')
    el.type = 'checkbox'
    el.checked = this.done
    el.className = 'cm-md-task'
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const from = view.posAtDOM(el)
      view.dispatch({ changes: { from, to: from + 3, insert: this.done ? '[ ]' : '[x]' } })
    })
    return el
  }
  ignoreEvent() {
    return true
  }
}

class Rule extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'cm-md-hr'
    return el
  }
  ignoreEvent() {
    return false
  }
}

// ---- What is drawn ----

const hidden = Decoration.replace({})
const style = (cls: string) => Decoration.mark({ class: cls })
const STYLES: Record<string, Decoration> = {
  Emphasis: style('cm-md-em'),
  StrongEmphasis: style('cm-md-strong'),
  Strikethrough: style('cm-md-del'),
  InlineCode: style('cm-md-code'),
}

function decorate(state: EditorState, focused: boolean): DecorationSet {
  const out: Range<Decoration>[] = []
  const { doc } = state
  const slice = (from: number, to: number) => state.sliceDoc(from, to)
  // The cursor or the selection is in it: it shows as written.
  const touched = (from: number, to: number) => focused && state.selection.ranges.some((r) => r.from <= to && r.to >= from)
  const lineTouched = (from: number, to: number) => touched(doc.lineAt(from).from, doc.lineAt(to).to)
  const hide = (from: number, to: number) => {
    if (to > from && !slice(from, to).includes('\n')) out.push(hidden.range(from, to))
  }
  const lines = (from: number, to: number, cls: string) => {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
      out.push(Decoration.line({ class: cls }).range(doc.line(n).from))
    }
  }
  const link = (from: number, to: number, url: string, raw: boolean) => {
    if (to <= from) return
    const attributes: Record<string, string> = {}
    if (safeAddress(url)) attributes['data-href'] = url
    if (raw) attributes['data-raw'] = ''
    out.push(Decoration.mark({ class: 'cm-md-link', attributes }).range(from, to))
  }

  const tree = ensureSyntaxTree(state, doc.length, 100) ?? syntaxTree(state)
  tree.iterate({
    enter(ref) {
      const { name, from, to } = ref
      const parent = ref.node.parent
      const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name)
      if (heading) return void lines(from, to, `cm-md-h${heading[1]}`)
      const styled = STYLES[name]
      if (styled) return void out.push(styled.range(from, to))

      switch (name) {
        case 'HeaderMark': {
          if (!parent?.name.startsWith('ATX') || lineTouched(from, to)) return
          // With the space beside it.
          let start = from
          let end = to
          if (from === parent.from) while (slice(end, end + 1) === ' ') end++
          else while (slice(start - 1, start) === ' ') start--
          return void hide(start, end)
        }
        case 'EmphasisMark':
        case 'StrikethroughMark':
          if (parent && !touched(parent.from, parent.to)) hide(from, to)
          return
        case 'CodeMark':
          if (parent?.name === 'InlineCode' && !touched(parent.from, parent.to)) hide(from, to)
          return
        case 'Escape':
          if (!touched(from, to)) hide(from, from + 1)
          return
        case 'Link':
        case 'Image': {
          const [open, close] = ref.node.getChildren('LinkMark')
          const url = ref.node.getChild('URL')
          if (!open || !close || !url) return
          const raw = touched(from, to)
          link(open.to, close.from, slice(url.from, url.to), raw)
          if (!raw && close.from > open.to) {
            hide(from, open.to)
            hide(close.from, to)
          }
          return
        }
        case 'URL':
          // A bare address. One in a link or a picture is dealt with there.
          if (parent?.name !== 'Link' && parent?.name !== 'Image') link(from, to, slice(from, to), touched(from, to))
          return
        case 'Autolink':
          if (!touched(from, to)) for (const mark of ref.node.getChildren('LinkMark')) hide(mark.from, mark.to)
          return
        case 'Blockquote':
          return void lines(from, to, 'cm-md-quote')
        case 'QuoteMark':
          if (!lineTouched(from, to)) hide(from, slice(to, to + 1) === ' ' ? to + 1 : to)
          return
        case 'ListMark': {
          if (parent?.parent?.name !== 'BulletList' || lineTouched(from, to)) return
          if (parent.getChild('Task')) hide(from, slice(to, to + 1) === ' ' ? to + 1 : to)
          else out.push(Decoration.replace({ widget: new Bullet() }).range(from, to))
          return
        }
        case 'TaskMarker':
          if (!lineTouched(from, to)) {
            out.push(Decoration.replace({ widget: new Checkbox(/x/i.test(slice(from, to))) }).range(from, to))
          }
          return
        case 'FencedCode': {
          lines(from, to, 'cm-md-codeblock')
          if (!lineTouched(from, to)) {
            const marks = ref.node.getChildren('CodeMark')
            const first = doc.lineAt(from)
            hide(from, first.to)
            const last = marks.length > 1 ? marks[marks.length - 1]! : null
            if (last) hide(last.from, doc.lineAt(last.from).to)
          }
          return false
        }
        case 'CodeBlock':
          lines(from, to, 'cm-md-codeblock')
          return false
        case 'HorizontalRule':
          if (!lineTouched(from, to)) out.push(Decoration.replace({ widget: new Rule() }).range(from, to))
          return
        case 'Table': {
          if (lineTouched(from, to)) return
          const start = doc.lineAt(from).from
          const end = doc.lineAt(to).to
          out.push(Decoration.replace({ widget: new Table(slice(start, end)), block: true }).range(start, end))
          return false
        }
        case 'MathInline': {
          const source = slice(from, to)
          const display = source.startsWith('$$')
          const n = display ? 2 : 1
          const tex = source.slice(n, -n)
          if (!touched(from, to)) {
            out.push(Decoration.replace({ widget: new Formula(tex, display, false) }).range(from, to))
          } else {
            out.push(style('cm-md-mathsource').range(from, to))
            // The formula stays in sight under its line while it is written.
            out.push(Decoration.widget({ widget: new Formula(tex, display, true, true), block: true, side: 1 }).range(doc.lineAt(to).to))
          }
          return false
        }
        case 'MathBlock': {
          // In a quote, its lines begin with the quote's marks.
          const source = slice(from, to).replace(/\n[ \t]*(?:>[ \t]?)+/g, '\n')
          const m = BLOCK_MATH.exec(source)
          if (!m) return false // not closed yet: shown as typed
          const tex = m[1]!.trim()
          if (lineTouched(from, to)) {
            lines(from, to, 'cm-md-mathsource')
            out.push(Decoration.widget({ widget: new Formula(tex, true, true, true), block: true, side: 1 }).range(doc.lineAt(to).to))
          } else {
            const first = doc.lineAt(from)
            const whole = !slice(first.from, from).trim()
            out.push(
              Decoration.replace({ widget: new Formula(tex, true, whole), block: whole })
                .range(whole ? first.from : from, doc.lineAt(to).to),
            )
          }
          return false
        }
      }
      return
    },
  })
  return Decoration.set(out, true)
}

// ---- Keeping it up to date ----

const setFocus = StateEffect.define<boolean>()
/** While the mouse is down nothing is shown or hidden: the words must not move under a selection being dragged. */
const setHeld = StateEffect.define<boolean>()

interface Preview { focused: boolean; held: boolean; marks: DecorationSet }

const preview = StateField.define<Preview>({
  create: (state) => ({ focused: false, held: false, marks: decorate(state, false) }),
  update(was, tr) {
    let { focused, held } = was
    let again = tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state)
    for (const e of tr.effects) {
      if (e.is(setFocus)) {
        focused = e.value
        again = true
      } else if (e.is(setHeld)) {
        held = e.value
        if (!held) again = true
      }
    }
    if (tr.selection && !held) again = true
    return { focused, held, marks: again ? decorate(tr.state, focused) : was.marks }
  },
  provide: (field) => EditorView.decorations.from(field, (p) => p.marks),
})

const events = EditorView.domEventHandlers({
  mousedown(e, view) {
    const target = e.target as Element
    if (target.closest('.cm-md-preview')) return true
    const link = target.closest<HTMLElement>('.cm-md-link[data-href]')
    // A link that reads as one opens; one being written takes Ctrl.
    if (link && e.button === 0 && (e.ctrlKey || e.metaKey || !('raw' in link.dataset))) {
      e.preventDefault()
      openLink(link.dataset.href!)
      return true
    }
    view.dispatch({ effects: setHeld.of(true) })
    addEventListener('mouseup', () => view.dispatch({ effects: setHeld.of(false) }), { once: true, capture: true })
    return false
  },
})

export const livePreview: Extension = [
  preview,
  EditorView.focusChangeEffect.of((_, focusing) => setFocus.of(focusing)),
  events,
]
