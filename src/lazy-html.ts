import type { Html, Nodes, Paragraph, Root, Text } from 'mdast'
import { continuesParagraph } from './html-syntax'

// CommonMark lets a tag alone on the line after a paragraph continue that
// paragraph, because an HTML block that starts with a tag cannot interrupt
// one. micromark reads such a line as an HTML block when it continues a
// paragraph in a list item or quote without that container's marker, so the
// tag becomes a block of its own and the whole list or quote can only be shown
// as source. These tags are put back into the paragraph, where inline HTML is
// shown as text and written back as authored.

/** Whether `html` is one line holding a single tag that cannot interrupt a paragraph. */
const lazyTag = (html: Html) => continuesParagraph(html.value)

function join(paragraph: Paragraph, html: Html) {
  const last = paragraph.children.at(-1)
  const start = html.position!.start
  if (last?.type === 'text') {
    last.value += '\n'
    if (last.position) last.position = { ...last.position, end: start }
  } else if (last?.type !== 'break') {
    const text: Text = {
      type: 'text',
      value: '\n',
      position: { start: paragraph.position!.end, end: start },
    }
    paragraph.children.push(text)
  }
  paragraph.children.push({ ...html, value: html.value.trimEnd() })
  paragraph.position = {
    ...paragraph.position!,
    end: html.position!.end,
  }
}

/** Moves a tag on the line after a paragraph into that paragraph. */
export function joinLazyHTML(tree: Root): undefined {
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
        lazyTag(html)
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
