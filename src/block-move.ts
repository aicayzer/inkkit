import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model'
import {
  NodeSelection,
  PluginKey,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@milkdown/kit/prose/state'
import { commentsVisible } from './comments'
import type { BlockMoveDirection } from './types'

// A move inside a list item moves the item, with its sublist.
const containers = new Set([
  'doc',
  'blockquote',
  'inkkit_callout',
  'bullet_list',
  'ordered_list',
  'footnote_definition',
])

const tableParts = new Set([
  'table',
  'table_row',
  'table_header_row',
  'table_cell',
  'table_header',
])

export const carriedBlocks = new PluginKey<readonly ProseNode[]>(
  'carriedBlocks',
)

interface Move {
  depth: number
  start: number
  end: number
  past: [number, number]
}

const frontMatter = (node: ProseNode) =>
  node.type.name === 'literal_markdown' &&
  /^(?:---|\+\+\+)[ \t]*\r?\n/.test(node.textContent)

function plan(
  state: EditorState,
  direction: BlockMoveDirection,
): Move | 'boundary' | undefined {
  const { $from, $to } = state.selection
  for (const $pos of [$from, $to])
    for (let depth = $pos.depth; depth > 0; depth--)
      if (tableParts.has($pos.node(depth).type.name)) return undefined
  const range = $from.blockRange($to, (node) => containers.has(node.type.name))
  if (!range) return undefined
  const container = range.parent
  // Front matter is read only at the start of the note, so it stays first.
  const first = range.depth === 0 && frontMatter(container.child(0)) ? 1 : 0
  if (range.startIndex < first) return undefined
  // A comment the person can't see is not a place to move to.
  const hidden = (index: number) =>
    !commentsVisible(state) &&
    container.child(index).type.name === 'comment_block'
  const up = direction === 'up'
  let index = up ? range.startIndex - 1 : range.endIndex
  const step = up ? -1 : 1
  const inside = (index: number) =>
    up ? index >= first : index < container.childCount
  while (inside(index) && hidden(index)) index += step
  if (!inside(index)) return 'boundary'
  const past: [number, number] = up
    ? [index, range.startIndex]
    : [range.endIndex, index + 1]
  return {
    depth: range.depth,
    start: range.startIndex,
    end: range.endIndex,
    past,
  }
}

export function canMoveBlock(
  state: EditorState,
  direction: BlockMoveDirection,
): boolean {
  return typeof plan(state, direction) === 'object'
}

export function blockMove(
  state: EditorState,
  direction: BlockMoveDirection,
): 'move' | 'boundary' | undefined {
  const move = plan(state, direction)
  return typeof move === 'object' ? 'move' : move
}

export function moveBlockTransaction(
  state: EditorState,
  direction: BlockMoveDirection,
): Transaction | undefined {
  const move = plan(state, direction)
  if (typeof move !== 'object') return undefined
  const { depth, start, end, past } = move
  const $at = state.selection.$from
  const container = $at.node(depth)
  const offset = (index: number) => $at.posAtIndex(index, depth)
  const children = (from: number, to: number) => {
    const nodes: ProseNode[] = []
    for (let index = from; index < to; index++)
      nodes.push(container.child(index))
    return nodes
  }
  const moved = children(start, end)
  const passed = children(past[0], past[1])
  const up = direction === 'up'
  const from = offset(up ? past[0] : start)
  const to = offset(up ? end : past[1])
  const reordered = up ? [...moved, ...passed] : [...passed, ...moved]
  const tr = state.tr
    .replaceWith(from, to, Fragment.fromArray(reordered))
    .setMeta(carriedBlocks, reordered)
  const shift = up
    ? -passed.reduce((size, node) => size + node.nodeSize, 0)
    : passed.reduce((size, node) => size + node.nodeSize, 0)
  tr.setSelection(shifted(state.selection, tr.doc, shift))
  return tr.scrollIntoView()
}

function shifted(
  selection: Selection,
  doc: ProseNode,
  shift: number,
): Selection {
  if (selection instanceof NodeSelection)
    return NodeSelection.create(doc, selection.from + shift)
  if (selection instanceof TextSelection)
    return TextSelection.create(
      doc,
      selection.anchor + shift,
      selection.head + shift,
    )
  return Selection.near(doc.resolve(selection.head + shift))
}
