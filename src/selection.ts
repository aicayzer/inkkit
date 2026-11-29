import {
  Plugin,
  PluginKey,
  type EditorState,
  type Selection,
} from '@milkdown/kit/prose/state'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import { SelectionLayer } from './drawn-selection'

/** A painted range and where it was, to tell whether the DOM under it has since been replaced. */
interface Bounds {
  range: Range
  start: Node
  startOffset: number
  end: Node
  endOffset: number
}

const bounds = (range: Range): Bounds => ({
  range,
  start: range.startContainer,
  startOffset: range.startOffset,
  end: range.endContainer,
  endOffset: range.endOffset,
})

/**
 * Whether a range still holds the place it was painted at. A DOM range follows its text as
 * ProseMirror edits it, but when a decoration or a view replaces the nodes under it the range
 * moves to their parent, and what it covers is no longer the selected text.
 */
const unmoved = (painted: Bounds): boolean =>
  painted.range.startContainer === painted.start &&
  painted.range.startOffset === painted.startOffset &&
  painted.range.endContainer === painted.end &&
  painted.range.endOffset === painted.endOffset

/** The stylesheet paints the selection under this name. */
const name = 'inkkit-selection'
const activeClass = 'inkkit-selection-active'

interface Span {
  from: number
  to: number
  start: number
  end: number
  index: number
}

/** The selected text within each block. */
function covered(state: EditorState): Span[] {
  const { from, to, empty, visible } = state.selection
  if (empty || !visible) return []
  const text: Span[] = []
  let index = 0
  state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const start = Math.max(from, pos + 1)
    const end = Math.min(to, pos + node.nodeSize - 1)
    if (end > start)
      text.push({
        from: start,
        to: end,
        start: pos + 1,
        end: pos + node.nodeSize - 1,
        index,
      })
    index++
    return false
  })
  return text
}

// These are the content containers of the textblock schemas InkKit installs. Walking
// them once avoids ProseMirror's root-to-position scan for each selected paragraph.
function blockContents(view: EditorView): Element[] {
  return Array.from(
    view.dom.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,.inkkit-comment-block'),
  )
    .filter((element) => {
      const excluded = element.closest(
        '.ProseMirror-widget,[contenteditable="false"]',
      )
      return !excluded || excluded === view.dom
    })
    .map((element) =>
      element.tagName === 'PRE' &&
      !element.classList.contains('inkkit-literal-markdown')
        ? (element.querySelector(':scope > code') ?? element)
        : element,
    )
}

function matchesBlock(node: ProseNode, content: Element | undefined): boolean {
  if (!content) return false
  switch (node.type.name) {
    case 'paragraph':
      return content.tagName === 'P'
    case 'heading':
      return content.tagName === `H${node.attrs.level}`
    case 'code_block':
      return (
        content.tagName === 'CODE' && content.parentElement?.tagName === 'PRE'
      )
    case 'literal_markdown':
      return content.classList.contains('inkkit-literal-markdown')
    case 'comment_block':
      return content.classList.contains('inkkit-comment-block')
    default:
      return false
  }
}

function blockRange(view: EditorView, span: Span, content: Element): Range {
  const range = view.dom.ownerDocument.createRange()
  range.selectNodeContents(content)
  // Code controls and trailing caret aids are decorations, not document content.
  const children = Array.from(content.childNodes)
  const decoration = (node: Node) =>
    node instanceof Element &&
    (node.classList.contains('ProseMirror-widget') ||
      node.classList.contains('ProseMirror-trailingBreak'))
  const first = children.find((node) => !decoration(node))
  const last = [...children].reverse().find((node) => !decoration(node))
  if (first) range.setStartBefore(first)
  if (last) range.setEndAfter(last)
  if (span.from !== span.start) {
    const start = view.domAtPos(span.from)
    range.setStart(start.node, start.offset)
  }
  if (span.to !== span.end) {
    const end = view.domAtPos(span.to)
    range.setEnd(end.node, end.offset)
  }
  return range
}

// Adjacent plain blocks have no controls or decorations between their text. One
// range paints the same text without making WebKit process thousands of ranges.
function addBlockRanges(
  highlight: { add(range: Range): unknown },
  view: EditorView,
  spans: Span[],
  contents: Element[],
): void {
  let first: { span: Span; content: Element } | undefined
  let last: { span: Span; content: Element } | undefined
  const flush = () => {
    if (!first || !last) return
    const range = view.dom.ownerDocument.createRange()
    range.setStart(
      first.content.firstChild!,
      first.span.from - first.span.start,
    )
    range.setEnd(last.content.firstChild!, last.span.to - last.span.start)
    highlight.add(range)
    first = last = undefined
  }
  for (const span of spans) {
    const content = contents[span.index]!
    const plain =
      /^(P|H[1-6])$/.test(content.tagName) &&
      content.childNodes.length === 1 &&
      content.firstChild?.nodeType === Node.TEXT_NODE
    if (!plain) {
      flush()
      highlight.add(blockRange(view, span, content))
      continue
    }
    if (last && last.content.nextSibling !== content) flush()
    first ??= { span, content }
    last = { span, content }
  }
  flush()
}

// The host's choice belongs to the view, which outlives document loads, while a painter
// is dropped with its last plugin view, which ProseMirror recreates on every state replacement.
const hostActivation = new WeakMap<EditorView, boolean>()

export function setSelectionHostActive(
  view: EditorView,
  active: boolean | null,
): void {
  if (active === null) hostActivation.delete(view)
  else hostActivation.set(view, active)
  Painter.existing(view.dom.ownerDocument)?.sync()
}

function domRange(view: EditorView, span: Span): Range {
  const start = view.domAtPos(span.from)
  const end = view.domAtPos(span.to)
  const range = view.dom.ownerDocument.createRange()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  return range
}

const rootOf = (view: EditorView) =>
  view.dom.closest<HTMLElement>('.inkkit-root')!

// Paint only selected text, without WebKit filling the surrounding margins.
// An engine without the Custom Highlight API, or one that cannot style its
// highlights (Firefox before 149), keeps its own selection, so the editor
// still mounts and the selection stays visible.
const paintable = () =>
  typeof Highlight === 'function' &&
  'highlights' in CSS &&
  CSS.supports(`selector(::highlight(${name}))`)

/**
 * Whether the view holds the user's input: its formatted surface, or the source or TXT
 * textarea beside it, has focus, or, in a read-only editor that takes no focus, the
 * document selection is inside it.
 */
function focused(view: EditorView): boolean {
  const doc = view.dom.ownerDocument
  const surface = doc.activeElement
  if (
    surface === view.dom ||
    view.dom.contains(surface) ||
    (surface instanceof HTMLTextAreaElement &&
      surface.classList.contains('inkkit-plain') &&
      rootOf(view).contains(surface))
  )
    return true
  const anchor = doc.getSelection()?.anchorNode
  return !view.editable && !!anchor && view.dom.contains(anchor)
}

/** Whether the focused element takes typing, so a selection kept elsewhere is still what the host is working on. */
function takesText(element: Element | null): boolean {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    (element instanceof HTMLElement && element.isContentEditable)
  )
}

/**
 * One document has one selection, so the editors on it share one painter and one highlight.
 * The owner is the editor that most recently held the selection. Its selection is painted
 * in the active colour while it has focus in a focused window, and in the inactive colour
 * otherwise, so a host that selects a range from its search field, or blurs the editor,
 * still shows what is selected. Anything that takes the selection elsewhere releases it.
 */
class Painter {
  private static readonly all = new WeakMap<Document, Painter>()
  // The root is read once: it is gone from the page by the time the view is destroyed.
  private readonly views = new Map<EditorView, HTMLElement>()
  private readonly win: Window
  private readonly custom = paintable()
  private owner: EditorView | null = null
  private windowFocused: boolean
  private painted?: {
    owner: EditorView
    doc: ProseNode
    selection: Selection
    ranges: Bounds[]
  }
  private readonly layers = new Map<EditorView, SelectionLayer>()

  static existing(doc: Document): Painter | undefined {
    return Painter.all.get(doc)
  }

  static of(doc: Document): Painter {
    let painter = Painter.all.get(doc)
    if (!painter) Painter.all.set(doc, (painter = new Painter(doc)))
    return painter
  }

  private constructor(private readonly doc: Document) {
    this.win = doc.defaultView!
    this.windowFocused = doc.hasFocus()
  }

  add(view: EditorView, drawn: boolean): void {
    if (!this.views.size) this.listen('add')
    this.views.set(view, rootOf(view))
    if (drawn) this.layers.set(view, new SelectionLayer(view))
    this.sync()
  }

  remove(view: EditorView): void {
    this.views.get(view)?.classList.remove(activeClass)
    this.views.delete(view)
    this.layers.get(view)?.destroy()
    this.layers.delete(view)
    if (this.owner === view) this.owner = null
    this.sync()
    if (!this.views.size) {
      this.listen('remove')
      Painter.all.delete(this.doc)
    }
  }

  /** A transaction gave this view a selection. A focused owner is not taken over by an editor that is not. */
  take(view: EditorView): void {
    if (
      !this.owner ||
      this.owner === view ||
      focused(view) ||
      !focused(this.owner)
    )
      this.owner = view
    this.sync()
  }

  /** The owner's document changed, or its selection moved with it. */
  changed(view: EditorView): void {
    if (this.owner === view) this.sync()
  }

  private readonly onFocusIn = () => {
    for (const view of this.views.keys()) if (focused(view)) this.owner = view
    this.sync()
  }

  private readonly onFocusOut = () => this.sync()

  private readonly onWindow = (event: Event) => {
    this.windowFocused = event.type === 'focus'
    this.sync()
  }

  // The owner keeps its highlight while focus is in another field, or after the host
  // blurs it (the engine then drops its own selection). A selection made anywhere else
  // on the page replaces it, as it would a native selection.
  private readonly onSelectionChange = () => {
    const owner = this.owner
    if (!owner || focused(owner)) return
    const selection = this.doc.getSelection()
    if (!selection?.rangeCount || owner.dom.contains(selection.anchorNode))
      return
    if (selection.isCollapsed && takesText(this.doc.activeElement)) return
    this.owner = null
    this.sync()
  }

  private listen(action: 'add' | 'remove'): void {
    const method = `${action}EventListener` as const
    this.doc[method]('focusin', this.onFocusIn)
    this.doc[method]('focusout', this.onFocusOut)
    this.doc[method]('selectionchange', this.onSelectionChange)
    this.win[method]('focus', this.onWindow)
    this.win[method]('blur', this.onWindow)
  }

  sync(): void {
    for (const [view, root] of this.views)
      root.classList.toggle(
        activeClass,
        (hostActivation.get(view) ?? this.windowFocused) && focused(view),
      )
    if (!this.custom && !this.layers.size) return
    const { owner } = this
    if (
      owner &&
      this.painted?.owner === owner &&
      this.painted.doc === owner.state.doc &&
      this.painted.selection.eq(owner.state.selection) &&
      this.painted.ranges.every(unmoved)
    )
      return
    for (const [view, layer] of this.layers) if (view !== owner) layer.clear()
    const spans = owner ? covered(owner.state) : []
    if (!owner || !spans.length) {
      if (this.custom) CSS.highlights.delete(name)
      if (owner) this.layers.get(owner)?.clear()
      this.painted = undefined
      return
    }
    const ranges: Range[] = []
    const highlight = { add: (range: Range) => ranges.push(range) }
    const contents = blockContents(owner)
    let blocks = 0
    let mapped = true
    owner.state.doc.descendants((node) => {
      if (!node.isTextblock) return true
      if (!matchesBlock(node, contents[blocks])) mapped = false
      blocks++
      return false
    })
    // An unexpected node view keeps the existing mapping, never paints the wrong block.
    if (mapped && contents.length === blocks)
      addBlockRanges(highlight, owner, spans, contents)
    else for (const span of spans) highlight.add(domRange(owner, span))
    // A drawn layer paints what it can; the rest, and every range without one, is a highlight.
    const layer = this.layers.get(owner)
    const painted = layer ? layer.draw(ranges) : ranges
    if (this.custom) {
      if (painted.length) {
        const highlight = new Highlight()
        for (const range of painted) highlight.add(range)
        CSS.highlights.set(name, highlight)
      } else CSS.highlights.delete(name)
    }
    this.painted = {
      owner,
      doc: owner.state.doc,
      selection: owner.state.selection,
      ranges: ranges.map(bounds),
    }
  }
}

/**
 * Paints the selection. With `drawn`, a layer draws it centred on each line of text, and only
 * text it can't draw behind falls back to a custom highlight.
 */
export const selectionPlugin = (drawn: boolean) =>
  $prose(() => {
    // Counts the transactions that set a selection, which separates a view that was given
    // one from a view whose document changed.
    const key = new PluginKey<number>('selection')
    return new Plugin<number>({
      key,
      state: {
        init: () => 0,
        apply: (tr, count) => (tr.selectionSet ? count + 1 : count),
      },
      props:
        drawn || paintable()
          ? { attributes: { class: 'inkkit-painted-selection' } }
          : {},
      view(view) {
        const painter = Painter.of(view.dom.ownerDocument)
        painter.add(view, drawn)
        return {
          update(view, previous) {
            if (key.getState(view.state) !== key.getState(previous))
              painter.take(view)
            else painter.changed(view)
          },
          destroy: () => painter.remove(view),
        }
      },
    })
  })
