import { GapCursor } from '@milkdown/kit/prose/gapcursor'
import type { Node, ResolvedPos } from '@milkdown/kit/prose/model'
import {
  Selection,
  TextSelection,
  type Transaction,
} from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { isComment } from './comments'

export function blockDropRange(
  view: EditorView,
  x: number,
  y: number,
): { from: number; to: number } {
  const { doc, selection } = view.state
  const hit = view.posAtCoords({ left: x, top: y })
  const $pos = doc.resolve(hit?.pos ?? selection.from)
  // Only an empty paragraph is a placeholder; an empty heading or code block was written.
  const empty = (node: Node | null | undefined) =>
    node?.type.name === 'paragraph' && node.content.size === 0
  if ($pos.depth === 1 && empty($pos.parent))
    return { from: $pos.before(1), to: $pos.after(1) }
  if ($pos.depth > 0) return { from: $pos.after(1), to: $pos.after(1) }
  if (empty($pos.nodeAfter))
    return { from: $pos.pos, to: $pos.pos + $pos.nodeAfter!.nodeSize }
  if (empty($pos.nodeBefore))
    return { from: $pos.pos - $pos.nodeBefore!.nodeSize, to: $pos.pos }
  const leaf =
    hit && hit.inside >= 0 && doc.resolve(hit.inside).depth === 0
      ? doc.nodeAt(hit.inside)
      : null
  const at = leaf ? hit!.inside + leaf.nodeSize : $pos.pos
  return { from: at, to: at }
}

/** Never selects a node, so typing never replaces one, and never goes inside a comment or folded callout, where typing would change text the reader can't see. */
export function caretAfter(
  doc: Node,
  pos: number,
  folds: ReadonlyMap<Node, boolean> = new Map(),
): Selection {
  const hides = (node: Node) =>
    isComment(node) ||
    (node.type.name === 'inkkit_callout' &&
      (folds.get(node) ?? node.attrs.fold === '-'))
  const concealedDepth = ($pos: ResolvedPos): number => {
    for (let depth = 1; depth <= $pos.depth; depth++)
      if (hides($pos.node(depth))) return depth
    return -1
  }
  const concealed = ($pos: ResolvedPos) => concealedDepth($pos) >= 0

  const $pos = doc.resolve(pos)
  const before = $pos.nodeBefore
  if (before?.isTextblock && !concealed(doc.resolve(pos - 1)))
    return TextSelection.create(doc, pos - 1)
  const gap = GapCursor as unknown as { valid($pos: ResolvedPos): boolean }
  const forward = before && !showsText(before) ? shownText(doc, pos, 1) : null
  if (forward) return forward
  if (gap.valid($pos)) return new GapCursor($pos)
  const [first, second] = before && !showsText(before) ? [1, -1] : [-1, 1]
  return (
    shownText(doc, pos, first) ??
    shownText(doc, pos, second) ??
    Selection.near($pos)
  )

  function showsText(node: Node): boolean {
    if (hides(node)) return false
    if (node.isTextblock) return true
    let found = false
    node.descendants((child) => {
      if (found || hides(child)) return false
      if (child.isTextblock) found = true
      return !found
    })
    return found
  }

  function shownText(doc: Node, pos: number, dir: number): Selection | null {
    let $from = doc.resolve(pos)
    for (;;) {
      const found = TextSelection.findFrom($from, dir, true)
      if (!found) return null
      const depth = concealedDepth(found.$head)
      if (depth < 0) return found
      $from = doc.resolve(
        dir > 0 ? found.$head.after(depth) : found.$head.before(depth),
      )
    }
  }
}

export function calloutFolds(
  view: EditorView,
  tr: Transaction,
): Map<Node, boolean> {
  const folds = new Map<Node, boolean>()
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'inkkit_callout') return
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return
    const mapped = tr.mapping.mapResult(pos, 1)
    if (mapped.deleted) return
    const next = tr.doc.nodeAt(mapped.pos)
    if (next?.type === node.type)
      folds.set(next, dom.getAttribute('data-inkkit-folded') === 'true')
  })
  return folds
}

export function caretAfterInsertion(
  tr: Transaction,
  view?: EditorView,
): Transaction {
  const map = tr.mapping.maps[tr.mapping.maps.length - 1]
  let end: number | undefined
  map?.forEach((_from, _to, _newFrom, newTo) => {
    end ??= newTo
  })
  if (end == null) return tr
  const $end = tr.doc.resolve(end)
  return tr.setSelection(
    $end.parent.inlineContent
      ? TextSelection.create(tr.doc, end)
      : caretAfter(tr.doc, end, view && calloutFolds(view, tr)),
  )
}
