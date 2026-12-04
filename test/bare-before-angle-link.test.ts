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

const hrefs = (session: Session) =>
  links(session.view.state.doc).map((link) => link.href)

function atEnd(session: Session, text: string) {
  load(session, text)
  const { view } = session
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(
        view.state.doc,
        view.state.doc.firstChild!.nodeSize - 1,
      ),
    ),
  )
}

// A loaded link keeps its source through an edit, so this guards preservation; only a pasted or typed link reaches the writer.
function rewrite(session: Session, source: string) {
  load(session, source)
  const { view } = session
  view.dispatch(view.state.tr.insertText('X', 1))
  return session.editor.snapshot().text
}

function reopens(session: Session, expected: string[]) {
  const saved = session.editor.snapshot().text
  load(session, saved)
  expect(hrefs(session), saved).toEqual(expected)
  expect(session.editor.snapshot().text).toBe(saved)
  return saved
}

test('a link pasted after a bare address leaves that address bare', async () => {
  await withEditor(async (session) => {
    atEnd(session, 'Go http://old.com')
    await session.editor.paste({
      text: 'http://example.com',
      html: '<a href="http://example.com">http://example.com</a>',
    })
    expect(session.errors).toEqual([])
    expect(session.editor.snapshot().text).toBe(
      'Go http://old.com<http://example.com>',
    )
    reopens(session, ['http://old.com', 'http://example.com'])
  })
})

test('a bare address before an angle link is saved as written after an edit', async () => {
  await withEditor(async (session) => {
    for (const [source, expected] of [
      [
        'Go http://old.com<http://example.com>',
        ['http://old.com', 'http://example.com'],
      ],
      [
        'Go www.old.com<http://example.com>',
        ['http://www.old.com', 'http://example.com'],
      ],
      [
        'Go ada@old.com<http://example.com>',
        ['mailto:ada@old.com', 'http://example.com'],
      ],
      [
        'Go http://old.com<mailto:ada@example.com>',
        ['http://old.com', 'mailto:ada@example.com'],
      ],
    ] as const) {
      expect(rewrite(session, source)).toBe(`X${source}`)
      expect(hrefs(session), source).toEqual(expected)
      reopens(session, [...expected])
    }
  })
})

test('a bare address before a link written another way keeps reading back as the same links', async () => {
  await withEditor(async (session) => {
    for (const [source, expected] of [
      [
        'Go http://old.com [text](http://example.com)',
        ['http://old.com', 'http://example.com'],
      ],
      [
        'Go <http://old.com>[text](http://example.com)',
        ['http://old.com', 'http://example.com'],
      ],
      [
        'Go <http://old.com>*<http://example.com>*',
        ['http://old.com', 'http://example.com'],
      ],
      [
        'Go <http://old.com>**<http://example.com>**',
        ['http://old.com', 'http://example.com'],
      ],
      [
        'Go <http://old.com>*a*<http://example.com>',
        ['http://old.com', 'http://example.com'],
      ],
      [
        'Go <http://old.com>[http://example.com](http://example.com/x)',
        ['http://old.com', 'http://example.com/x'],
      ],
    ] as const) {
      rewrite(session, source)
      expect(hrefs(session), source).toEqual(expected)
      reopens(session, [...expected])
    }
  })
})

test('a www or email address pasted after a bare address saves in a form that reads back', async () => {
  await withEditor(async (session) => {
    for (const [text, href] of [
      ['www.example.com', 'http://www.example.com'],
      ['ada@example.com', 'mailto:ada@example.com'],
    ] as const) {
      atEnd(session, 'Go http://old.com')
      await session.editor.paste({
        text,
        html: `<a href="${href}">${text}</a>`,
      })
      expect(session.errors).toEqual([])
      reopens(session, ['http://old.com', href])
    }
  })
})

test('a link pasted with different words after a bare address is written in brackets', async () => {
  await withEditor(async (session) => {
    atEnd(session, 'Go http://old.com')
    await session.editor.paste({
      text: 'Example',
      html: '<a href="http://example.com">Example</a>',
    })
    expect(session.errors).toEqual([])
    const saved = session.editor.snapshot().text
    expect(saved).toBe('Go <http://old.com>[Example](http://example.com)')
    reopens(session, ['http://old.com', 'http://example.com'])
  })
})

test('a link pasted with a pipe in a table cell after a bare address still reads back as two links', async () => {
  await withEditor(async (session) => {
    rewrite(
      session,
      '| a |\n| - |\n| Go http://old.com<http://example.com/a\\|b> |',
    )
    const expected = hrefs(session)
    expect(expected).toHaveLength(2)
    reopens(session, expected)
  })
})

test('a pasted address followed by text that would extend it is written in angle brackets', async () => {
  await withEditor(async (session) => {
    load(session, 'Go ok')
    const { view } = session
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 4)),
    )
    await session.editor.paste({
      text: 'http://example.com',
      html: '<a href="http://example.com">http://example.com</a>',
    })
    expect(session.editor.snapshot().text).toBe('Go <http://example.com>ok')
    reopens(session, ['http://example.com'])
  })
})

test('a bare address at the end of a paragraph, or before plain text, stays bare', async () => {
  await withEditor(async (session) => {
    for (const source of [
      'Go http://old.com',
      'Go http://old.com now',
      'Go http://old.com.',
    ]) {
      expect(rewrite(session, source)).toBe(`X${source}`)
    }
  })
})
