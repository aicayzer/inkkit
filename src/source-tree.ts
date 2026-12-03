import type { Nodes, Root } from 'mdast'

/** micromark starts a setext heading where its paragraph started, before any link reference definitions the paragraph opened with, so this moves each block starting inside the previous one to its own first line, after container markers, unless a lazy line starts further left. */
export function ownStarts(tree: Root): undefined {
  const visit = (node: Nodes) => {
    if (!('children' in node)) return
    let previousEnd: number | undefined
    for (const child of node.children) {
      const start = child.position?.start
      const own =
        'children' in child ? child.children[0]?.position?.start : undefined
      if (
        start?.offset != null &&
        previousEnd != null &&
        start.offset < previousEnd &&
        own?.offset != null &&
        own.offset >= previousEnd
      ) {
        // micromark counts a tab as one column, so on one line columns and offsets move together.
        const column = Math.min(start.column, own.column)
        child.position!.start = {
          line: own.line,
          column,
          offset: own.offset - (own.column - column),
        }
      }
      visit(child)
      previousEnd = child.position?.end.offset ?? previousEnd
    }
  }
  visit(tree)
  return undefined
}
