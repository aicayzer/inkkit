import {
  SerializerReady,
  remarkCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/kit/core'
import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import type { Fragment, Mark, Node } from '@milkdown/kit/prose/model'
import {
  SerializerState,
  type MarkSchema,
  type NodeSchema,
} from '@milkdown/kit/transformer'

interface OpenMark {
  mark: Mark
  spanning: boolean
}

// Milkdown 7.22.3 opens marks that start together in priority order, so a shorter layer of equal priority can enclose a longer one and split it. This writer opens the mark that covers more nodes first; marks that cover the same nodes keep their priority order. It follows the state's own `next`, which keeps its open marks private, by tracking them through the public `withMark` and `closeMark`.
function nestMarks(state: SerializerState): SerializerState {
  let open: OpenMark[] = []
  const { withMark, closeMark, run } = state

  const target = <T>(item: Node | Mark): T => {
    const found = Object.values({
      ...state.schema.nodes,
      ...state.schema.marks,
    }).find((type) =>
      (type.spec as unknown as NodeSchema).toMarkdown.match(
        item as Node & Mark,
      ),
    )
    if (!found) throw new Error(`No Markdown writer for ${item.type.name}`)
    return found.spec as T
  }

  const order = (
    marks: readonly Mark[],
    fragment: Fragment | undefined,
    at: number,
  ): Mark[] => {
    const priority = (mark: Mark) =>
      (mark.type.spec as { priority?: number }).priority ?? 50
    const rest = [...marks].sort((a, b) => priority(a) - priority(b))
    const continuing: Mark[] = []
    for (const { mark } of open) {
      const index = rest.findIndex((candidate) => candidate.eq(mark))
      if (index >= 0) continuing.push(...rest.splice(index, 1))
    }
    // Inline code writes the node's text itself, so a mark ordered after it would never open.
    const values = rest.filter((mark) => mark.type.spec.code)
    const wrapping = rest.filter((mark) => !mark.type.spec.code)
    if (fragment) {
      const reach = (mark: Mark) => {
        let count = 0
        while (
          at + count < fragment.childCount &&
          fragment.child(at + count).marks.some((other) => other.eq(mark))
        )
          count++
        return count
      }
      const reaches = new Map(wrapping.map((mark) => [mark, reach(mark)]))
      wrapping.sort((a, b) => reaches.get(b)! - reaches.get(a)!)
    }
    return [...continuing, ...wrapping, ...values]
  }

  const runNode = (node: Node, fragment?: Fragment, at = 0) => {
    const writes = order(node.marks, fragment, at).every(
      (mark) => !target<MarkSchema>(mark).toMarkdown.runner(state, mark, node),
    )
    if (writes) target<NodeSchema>(node).toMarkdown.runner(state, node)
    const following = fragment?.maybeChild(at + 1)
    // A mark stays open only while every mark outside it does.
    let keep = 0
    while (keep < open.length) {
      const { mark, spanning } = open[keep]!
      if (spanning && following?.marks.some((other) => other.eq(mark))) keep++
      else break
    }
    for (let index = open.length - 1; index >= keep; index--)
      state.closeMark(open[index]!.mark)
  }

  state.withMark = (mark, type, value, props) => {
    if (!open.some((entry) => entry.mark.eq(mark)))
      open.push({ mark, spanning: value == null })
    return withMark(mark, type, value, props)
  }
  state.closeMark = (mark) => {
    for (let index = open.length - 1; index >= 0; index--)
      if (open[index]!.mark.eq(mark)) {
        open.splice(index, 1)
        break
      }
    return closeMark(mark)
  }
  state.run = (tree) => {
    open = []
    return run(tree)
  }
  state.next = (nodes) => {
    if (Object.prototype.hasOwnProperty.call(nodes, 'size')) {
      const fragment = nodes as Fragment
      fragment.forEach((node, _offset, index) => runNode(node, fragment, index))
    } else runNode(nodes as Node)
    return state
  }
  return state
}

export const nestedMarks: MilkdownPlugin = (ctx) => async () => {
  await ctx.wait(SerializerReady)
  const state = nestMarks(new SerializerState(ctx.get(schemaCtx)))
  const remark = ctx.get(remarkCtx)
  ctx.set(serializerCtx, (doc: Node) => {
    state.run(doc)
    return state.toString(remark)
  })
}
