import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, type Transaction } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'
import { lineEndBreaks, loadedLineEndBreaks, sourceAttribute } from './source'

interface Held {
  readonly positions: readonly number[]
  // The document of the source the positions came from, whose lines ending in a break count as loaded.
  readonly loaded: ProseNode
}

interface Tracked extends Held {
  // Held when the document left each source, for a history step that returns to it.
  readonly left: WeakMap<object, Held>
  readonly leftUnsourced?: Held
}

// Mark steps make new nodes and undo restores copies, so a loaded break is followed by its position, not its node.
const positionsOf = new WeakMap<ProseNode, readonly number[]>()

export const loadedBreakPositions = (doc: ProseNode): readonly number[] =>
  positionsOf.get(doc) ?? []

const record = (doc: ProseNode, tracked: Tracked): Tracked => {
  positionsOf.set(doc, tracked.positions)
  return tracked
}

// A moved, pasted or replaced line maps no position from before, so inserted content is read for loaded lines.
function mapped(tr: Transaction, { positions, loaded }: Held): number[] {
  const kept = new Set<number>()
  for (const pos of positions) {
    const result = tr.mapping.mapResult(pos, 1)
    if (!result.deletedAfter) kept.add(result.pos)
  }
  let from = -1
  let to = -1
  for (const map of tr.mapping.maps) {
    if (from >= 0) {
      from = map.map(from, -1)
      to = map.map(to, 1)
    }
    map.forEach((_start, _end, start, end) => {
      if (end === start) return
      from = from < 0 ? start : Math.min(from, start)
      to = Math.max(to, end)
    })
  }
  if (to > from)
    for (const pos of loadedLineEndBreaks(tr.doc, loaded, from, to))
      kept.add(pos)
  return [...kept]
}

export const loadedBreaks = $prose(
  () =>
    new Plugin<Tracked>({
      key: new PluginKey('inkkit-loaded-breaks'),
      state: {
        init: (_, state) =>
          record(state.doc, {
            positions: lineEndBreaks(state.doc),
            loaded: state.doc,
            left: new WeakMap(),
          }),
        apply(tr, tracked, before, after) {
          if (!tr.docChanged) return tracked
          const was = before.doc.attrs[sourceAttribute] as object | null
          const now = after.doc.attrs[sourceAttribute] as object | null
          if (was === now)
            return record(after.doc, {
              ...tracked,
              positions: mapped(tr, tracked),
            })
          const held = { positions: tracked.positions, loaded: tracked.loaded }
          let { leftUnsourced } = tracked
          if (was) tracked.left.set(was, held)
          else leftUnsourced = held
          const returned = now ? tracked.left.get(now) : leftUnsourced
          return record(after.doc, {
            left: tracked.left,
            leftUnsourced,
            ...(returned ??
              (before.doc.content === after.doc.content
                ? held
                : {
                    positions: lineEndBreaks(after.doc),
                    loaded: after.doc,
                  })),
          })
        },
      },
    }),
)
