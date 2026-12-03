import type { Html, Nodes, Paragraph, Root, Text } from 'mdast'
import { continuesParagraph } from './html-syntax'

// CommonMark lets a tag alone on the line after a paragraph continue it, but micromark reads such a line as an HTML block when it continues a paragraph in a list item or quote without the container's marker, making the whole container source-only. These tags are put back into the paragraph. micromark also ends the container at the tag line, so a tag followed by a text line is left alone, to read as a standard reader does.

const lazyTag = (html: Html) => continuesParagraph(html.value)

function continuedBy(next: Nodes | undefined, html: Html): boolean {
  const at = next?.position?.start.line
  if (!next || at !== html.position!.end.line + 1) return false
  if (next.type === 'heading')
    return next.position!.end.line !== next.position!.start.line
  return !(
    next.type === 'list' ||
    next.type === 'listItem' ||
    next.type === 'blockquote' ||
    next.type === 'thematicBreak'
  )
}

function join(paragraph: Paragraph, html: Html) {
  const last = paragraph.children.at(-1)
  // commonmark.js puts the spaces before the tag in the text, so the tag is the same `<u>` or `</sup>` that marks pair from.
  const indent = /^[ \t]*/.exec(html.value)![0]
  const at = html.position!.start
  const start = {
    ...at,
    column: at.column + indent.length,
    offset: at.offset === undefined ? undefined : at.offset + indent.length,
  }
  if (last?.type === 'text') {
    last.value += '\n' + indent
    if (last.position) last.position = { ...last.position, end: start }
  } else if (last?.type !== 'break') {
    const text: Text = {
      type: 'text',
      value: '\n' + indent,
      position: { start: paragraph.position!.end, end: start },
    }
    paragraph.children.push(text)
  }
  paragraph.children.push({
    ...html,
    value: html.value.trim(),
    position: { start, end: html.position!.end },
  })
  paragraph.position = {
    ...paragraph.position!,
    end: html.position!.end,
  }
}

export function joinLazyHTML(tree: Root): undefined {
  const order: Nodes[] = []
  const collect = (node: Nodes) => {
    order.push(node)
    if ('children' in node) (node.children as Nodes[]).forEach(collect)
  }
  collect(tree)
  const next = new Map<Nodes, Nodes>()
  order.forEach((node, index) => {
    if (order[index + 1]) next.set(node, order[index + 1]!)
  })
  const visit = (node: Nodes) => {
    if (!('children' in node)) return
    const children = node.children as Nodes[]
    for (let index = children.length - 1; index > 0; index--) {
      const previous = children[index - 1]
      const html = children[index]
      if (
        previous?.type === 'paragraph' &&
        html?.type === 'html' &&
        previous.position &&
        html.position &&
        html.position.start.line === previous.position.end.line + 1 &&
        lazyTag(html) &&
        !continuedBy(next.get(html), html)
      ) {
        join(previous, html)
        children.splice(index, 1)
      }
    }
    children.forEach(visit)
  }
  visit(tree)
  return undefined
}
