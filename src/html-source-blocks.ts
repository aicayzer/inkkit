import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import { startsHTMLBlock } from './html-syntax'

// An HTML block, such as MDX-style `<Tip>...</Tip>`, is kept as the source it
// was written in and never rendered. It is not something InkKit could not
// format, so it is marked to be shown quietly, without the outline of other
// preserved Markdown.

const known = new WeakMap<ProseNode, boolean>()

function isHTMLBlock(node: ProseNode): boolean {
  if (node.type.name !== 'literal_markdown') return false
  let html = known.get(node)
  if (html === undefined) {
    html = startsHTMLBlock(node.textContent)
    known.set(node, html)
  }
  return html
}

function marked(doc: ProseNode): DecorationSet | null {
  const found: Decoration[] = []
  doc.forEach((node, offset) => {
    if (isHTMLBlock(node))
      found.push(
        Decoration.node(offset, offset + node.nodeSize, {
          class: 'inkkit-html-source',
        }),
      )
  })
  return found.length ? DecorationSet.create(doc, found) : null
}

// The set is built when the document changes, not on every transaction.
export const htmlSourceBlocks = $prose(() => {
  const key = new PluginKey<DecorationSet | null>('inkkit-html-source')
  return new Plugin({
    key,
    state: {
      init: (_, { doc }) => marked(doc),
      apply: (tr, set, _, { doc }) => (tr.docChanged ? marked(doc) : set),
    },
    props: { decorations: (state) => key.getState(state) },
  })
})
