import type { Html, Nodes, Paragraph, Root, Text } from 'mdast'
import { continuesParagraph } from './html-syntax'

// CommonMark lets a tag alone on the line after a paragraph continue that
// paragraph, because an HTML block that starts with a tag cannot interrupt
// one. micromark reads such a line as an HTML block when it continues a
// paragraph in a list item or quote without that container's marker, so the
// tag becomes a block of its own and the whole list or quote can only be shown
// as source. These tags are put back into the paragraph, where inline HTML is
// shown as text and written back as authored.
//
// micromark ends the quote or item at the tag line, so a line of text after
// it starts a block outside the container, where CommonMark keeps it in the
// paragraph. A tag followed by such a line is left as it was, so the document
// is not read differently from a standard reader.

/** Whether `html` is one line holding a single tag that cannot interrupt a paragraph. */
const lazyTag = (html: Html) => continuesParagraph(html.value)

/** Whether the block that starts on the line after `html` would continue the paragraph before it. */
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
  // commonmark.js puts the spaces before the tag in the text, so the tag
  // itself is the same `<u>` or `</sup>` that marks are paired from.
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

/** Moves a tag on the line after a paragraph into that paragraph. */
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
