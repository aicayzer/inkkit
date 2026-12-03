import type { RootContent } from 'hast'
import { common, createLowlight } from 'lowlight'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, type Transaction } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import {
  highlightClass,
  updateCodeBlockDecorations,
} from './code-block-decorations'

const lowlight = createLowlight(common)

// Detection is limited to short blocks and remains presentation only.
export const autoHighlightLimit = 500

// highlight.js is quadratic in the text for some input (one long word in ini or TypeScript, plain-word lines in C), and no line or token limit bounds it, so a longer block stays plain.
export const highlightLimit = 5_000

// Bounds a load or edit that reaches many blocks; unreached blocks stay plain until edited. Measurements are in docs/maintainers/performance.md.
export const highlightBudget = 200

function blockDecorations(
  node: ProseNode,
  pos: number,
  deadline: number,
): Decoration[] {
  const language = String(node.attrs.language ?? '').toLowerCase()
  const found: Decoration[] = []
  if (language && !lowlight.registered(language)) return found
  if (!language && node.content.size > autoHighlightLimit) return found
  if (node.content.size > highlightLimit || performance.now() > deadline)
    return found
  let offset = pos + 1
  const walk = (children: RootContent[], classes: string[]) => {
    for (const child of children) {
      if (child.type === 'text') {
        const end = offset + child.value.length
        if (classes.length > 0)
          found.push(
            Decoration.inline(
              offset,
              end,
              { class: classes.join(' ') },
              { [highlightClass]: classes.join(' ') },
            ),
          )
        offset = end
      } else if (child.type === 'element') {
        // InkKit's own prefix keeps a host's highlight.js theme out of the editor.
        const own = (
          (child.properties?.className as string[] | undefined) ?? []
        ).map((name) => `inkkit-${name}`)
        walk(child.children, [...classes, ...own])
      }
    }
  }
  const highlighted = language
    ? lowlight.highlight(language, node.textContent)
    : lowlight.highlightAuto(node.textContent)
  walk(highlighted.children, [])
  return found
}

function decorations(doc: ProseNode): DecorationSet {
  const deadline = performance.now() + highlightBudget
  const found: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    if (node.type.name === 'code_block')
      for (const decoration of blockDecorations(node, pos, deadline))
        found.push(decoration)
    return false
  })
  return DecorationSet.create(doc, found)
}

function update(mapped: DecorationSet, tr: Transaction): DecorationSet {
  const deadline = performance.now() + highlightBudget
  return updateCodeBlockDecorations(mapped, tr, (node, pos) =>
    blockDecorations(node, pos, deadline),
  )
}

export const highlightPlugin = $prose(
  () =>
    new Plugin<DecorationSet>({
      key: new PluginKey('highlight'),
      state: {
        init: (_, state) => decorations(state.doc),
        apply: (tr, previous) =>
          tr.docChanged
            ? update(previous.map(tr.mapping, tr.doc), tr)
            : previous,
      },
      props: {
        decorations(state) {
          return this.getState(state)
        },
      },
    }),
)
