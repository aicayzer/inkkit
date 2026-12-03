import { importsOf } from './editor-access'
import { load, withEditor, type Session } from './paste-session'
import { expect, test } from 'vitest'
import type { Node } from '@milkdown/kit/prose/model'
import { TextSelection } from '@milkdown/kit/prose/state'

const links = (doc: Node) => {
  const found: { text: string; href: string }[] = []
  doc.descendants((node) => {
    const mark = node.marks.find((candidate) => candidate.type.name === 'link')
    if (node.isText && mark)
      found.push({ text: node.text!, href: String(mark.attrs.href) })
  })
  return found
}

function atEnd(session: Session, text: string, afterSpace = false) {
  load(session, text)
  const { view } = session
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(
        view.state.doc,
        afterSpace ? 6 : view.state.doc.firstChild!.nodeSize - 1,
      ),
    ),
  )
}

const cases: [string, string, string][] = [
  ['😀', 'www.example.com', 'http://www.example.com'],
  ['.', 'www.example.com', 'http://www.example.com'],
  ['a', 'http://example.com', 'http://example.com'],
  ['.', 'ada@example.com', 'mailto:ada@example.com'],
  ['-', 'ada@example.com', 'mailto:ada@example.com'],
  ['+', 'ada@example.com', 'mailto:ada@example.com'],
  ['_', 'ada@example.com', 'mailto:ada@example.com'],
  ['😀', 'ada@example.com', 'mailto:ada@example.com'],
  [' ', 'www.example.com', 'http://www.example.com'],
  [' ', 'ada@example.com', 'mailto:ada@example.com'],
  [' ', 'http://example.com', 'http://example.com'],
]

for (const how of ['html', 'markdown', 'bracketed'] as const)
  for (const [before, text, href] of cases)
    test(`${how} link ${text} pasted after "${before}" keeps one link and saves stably`, async () => {
      await withEditor(async (session) => {
        atEnd(
          session,
          before === ' ' ? 'Go a  z\n' : `Go a${before}\n`,
          before === ' ',
        )
        const input =
          how === 'html'
            ? { text, html: `<a href="${href}">${text}</a>` }
            : how === 'markdown'
              ? { text: `<${href}>`, markdown: `<${href}>` }
              : { text, markdown: `[${text}](${href})` }
        await session.editor.paste(input)
        expect(session.errors).toEqual([])
        const saved = session.editor.snapshot().text
        load(session, saved)
        const reopened = session.view.state.doc
        expect(saved, saved).toContain('Go a')
        expect(links(reopened).map((link) => link.href)).toEqual([href])
        expect(session.editor.snapshot().text).toBe(saved)
        if (before === ' ' && how === 'html')
          expect(saved).toBe(`Go a ${text} z\n`)
      })
    })

for (const [before, text, href] of cases.filter(([before]) => before !== ' '))
  test(`html link ${text} dropped after "${before}" keeps one link and saves stably`, async () => {
    await withEditor(async (session) => {
      atEnd(session, `Go a${before}\n`)
      const event = new Event('drop', { bubbles: true, cancelable: true })
      const data: Record<string, string> = {
        'text/plain': text,
        'text/html': `<a href="${href}">${text}</a>`,
      }
      Object.defineProperties(event, {
        dataTransfer: {
          value: {
            getData: (type: string) => data[type] ?? '',
            types: Object.keys(data),
            files: [],
          },
        },
        clientX: { value: 0 },
        clientY: { value: 0 },
      })
      session.view.dom.dispatchEvent(event)
      for (
        let tick = 0;
        tick < 100 && importsOf(session.editor).pending;
        tick++
      )
        await new Promise((resolve) => setTimeout(resolve, 0))
      const saved = session.editor.snapshot().text
      load(session, saved)
      expect(links(session.view.state.doc).map((link) => link.href)).toEqual([
        href,
      ])
      expect(session.editor.snapshot().text).toBe(saved)
    })
  })
