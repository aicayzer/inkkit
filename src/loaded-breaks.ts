import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'
import { lineEndBreaks, sourceAttribute } from './source'

interface Tracked {
  readonly positions: readonly number[]
  // Positions held when the document left each source, for a history step that returns to it.
  readonly left: WeakMap<object, readonly number[]>
  readonly leftUnsourced?: readonly number[]
}

// Mark steps make new nodes and undo restores copies, so a loaded break is followed by its position, not its node.
const positionsOf = new WeakMap<ProseNode, readonly number[]>()

export const loadedBreakPositions = (doc: ProseNode): readonly number[] =>
  positionsOf.get(doc) ?? []

const record = (doc: ProseNode, tracked: Tracked): Tracked => {
  positionsOf.set(doc, tracked.positions)
  return tracked
}

export const loadedBreaks = $prose(
  () =>
    new Plugin<Tracked>({
      key: new PluginKey('inkkit-loaded-breaks'),
      state: {
        init: (_, state) =>
          record(state.doc, {
            positions: lineEndBreaks(state.doc),
            left: new WeakMap(),
          }),
        apply(tr, tracked, before, after) {
          if (!tr.docChanged) return tracked
          const was = before.doc.attrs[sourceAttribute] as object | null
          const now = after.doc.attrs[sourceAttribute] as object | null
          if (was === now)
            return record(after.doc, {
              ...tracked,
              positions: tracked.positions.flatMap((pos) => {
                const mapped = tr.mapping.mapResult(pos, 1)
                return mapped.deletedAfter ? [] : [mapped.pos]
              }),
            })
          let { leftUnsourced } = tracked
          if (was) tracked.left.set(was, tracked.positions)
          else leftUnsourced = tracked.positions
          const returned = now ? tracked.left.get(now) : leftUnsourced
          return record(after.doc, {
            left: tracked.left,
            leftUnsourced,
            positions:
              returned ??
              (before.doc.content === after.doc.content
                ? tracked.positions
                : lineEndBreaks(after.doc)),
          })
        },
      },
    }),
)
