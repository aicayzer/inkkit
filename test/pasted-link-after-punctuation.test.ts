import { load, withEditor, type Session } from './paste-session'
import { expect, test } from 'vitest'
import type { Node } from '@milkdown/kit/prose/model'
import { importedLinksMeta } from '../src/link-form'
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

function type(session: Session, text: string, at?: number) {
  const { view } = session
  if (at !== undefined)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, at)),
    )
  for (const character of text) {
    const { from, to } = view.state.selection
    const handled = view.someProp('handleTextInput', (handler) =>
      handler(view, from, to, character, () =>
        view.state.tr.insertText(character, from, to),
      ),
    )
    if (handled) continue
    const tr = view.state.tr.insertText(character, from, to)
    view.dispatch(
      tr.setSelection(TextSelection.create(tr.doc, from + character.length)),
    )
  }
}

const startOfLink = (session: Session) => {
  let start = -1
  session.view.state.doc.descendants((node, pos) => {
    if (
      start < 0 &&
      node.isText &&
      node.marks.some((mark) => mark.type.name === 'link')
    )
      start = pos
  })
  return start
}

const cases: [string, string, string, string][] = [
  [
    '😀',
    'www.example.com',
    'http://www.example.com',
    'Go a😀[www.example.com](http://www.example.com)\n',
  ],
  ['.', 'www.example.com', 'http://www.example.com', 'Go a.www.example.com\n'],
  [
    'a',
    'http://example.com',
    'http://example.com',
    'Go aa<http://example.com>\n',
  ],
  [
    '.',
    'ada@example.com',
    'mailto:ada@example.com',
    'Go a.<ada@example.com>\n',
  ],
  [
    '-',
    'ada@example.com',
    'mailto:ada@example.com',
    'Go a-<ada@example.com>\n',
  ],
  [
    '+',
    'ada@example.com',
    'mailto:ada@example.com',
    'Go a+<ada@example.com>\n',
  ],
  [
    '_',
    'ada@example.com',
    'mailto:ada@example.com',
    'Go a_<ada@example.com>\n',
  ],
  [
    '😀',
    'ada@example.com',
    'mailto:ada@example.com',
    'Go a😀ada@example.com\n',
  ],
  [
    ' ',
    'www.example.com',
    'http://www.example.com',
    'Go a www.example.com z\n',
  ],
  [
    ' ',
    'ada@example.com',
    'mailto:ada@example.com',
    'Go a ada@example.com z\n',
  ],
  [
    ' ',
    'http://example.com',
    'http://example.com',
    'Go a http://example.com z\n',
  ],
]

const start = (before: string) =>
  before === ' ' ? 'Go a  z\n' : `Go a${before}\n`

const hrefs = (session: Session) =>
  links(session.view.state.doc).map((link) => link.href)

function reopens(session: Session, expected: string[]) {
  const saved = session.editor.snapshot().text
  load(session, saved)
  expect(hrefs(session), saved).toEqual(expected)
  expect(session.editor.snapshot().text).toBe(saved)
  return saved
}

for (const [before, text, href, saved] of cases)
  test(`html link ${text} pasted after "${before}" keeps one link and saves as ${JSON.stringify(saved)}`, async () => {
    await withEditor(async (session) => {
      atEnd(session, start(before), before === ' ')
      await session.editor.paste({
        text,
        html: `<a href="${href}">${text}</a>`,
      })
      expect(session.errors).toEqual([])
      expect(session.editor.snapshot().text).toBe(saved)
      reopens(session, [href])
    })
  })

// Markdown and plain-text paste keep their text as authored.
for (const [before, text] of cases.filter(([before]) => before !== ' '))
  for (const how of ['plain', 'markdown'] as const)
    test(`${how} paste of ${text} after "${before}" saves the text as pasted`, async () => {
      await withEditor(async (session) => {
        atEnd(session, start(before))
        await session.editor.paste(
          how === 'plain' ? { text } : { text, markdown: text },
        )
        expect(session.errors).toEqual([])
        expect(session.editor.snapshot().text).toBe(`Go a${before}${text}\n`)
      })
    })

const typed: [string, string, string][] = [
  ['😀', 'www.example.com', 'http://www.example.com'],
  ['.', 'ada@example.com', 'mailto:ada@example.com'],
  ['a', 'http://example.com', 'http://example.com'],
]

for (const [before, text, href] of typed)
  for (const [key, side] of [
    ['.', 'after'],
    ['b', 'after'],
    ['.', 'before'],
    ['b', 'before'],
  ] as const)
    test(`typing "${key}" ${side} a kept pasted ${text} (after "${before}") leaves one link that saves stably`, async () => {
      await withEditor(async (session) => {
        atEnd(session, start(before))
        await session.editor.paste({
          text,
          html: `<a href="${href}">${text}</a>`,
        })
        const first = startOfLink(session)
        if (side === 'after') type(session, key)
        else type(session, key, first)
        const saved = session.editor.snapshot().text
        const reopened = reopens(session, [hrefs(session)[0]!])
        expect(saved).toBe(reopened)
        expect(saved).toContain(text)
        // The link still points at the pasted address, never one that took the typed character in.
        expect(hrefs(session)).toEqual([href])
        expect(links(session.view.state.doc)[0]!.text).toBe(text)
      })
    })

test('two html links pasted one after the other both stay links', async () => {
  await withEditor(async (session) => {
    atEnd(session, 'Go a.\n')
    await session.editor.paste({
      text: 'ada@example.com',
      html: '<a href="mailto:ada@example.com">ada@example.com</a>',
    })
    await session.editor.paste({
      text: 'bob@example.com',
      html: '<a href="mailto:bob@example.com">bob@example.com</a>',
    })
    expect(session.editor.snapshot().text).toBe(
      'Go a.<ada@example.com><bob@example.com>\n',
    )
    reopens(session, ['mailto:ada@example.com', 'mailto:bob@example.com'])
  })
})

test('two html links pasted after an emoji both stay links', async () => {
  await withEditor(async (session) => {
    atEnd(session, 'Go a😀\n')
    for (const address of ['www.example.com', 'www.example.org'])
      await session.editor.paste({
        text: address,
        html: `<a href="http://${address}">${address}</a>`,
      })
    expect(session.editor.snapshot().text).toBe(
      'Go a😀[www.example.com](http://www.example.com)[www.example.org](http://www.example.org)\n',
    )
    reopens(session, ['http://www.example.com', 'http://www.example.org'])
  })
})

const blockHtml = [
  [
    'http://example.com',
    '<p>Go a<a href="http://example.com">http://example.com</a></p>',
    'Go a<http://example.com>\n',
  ],
  [
    'www.example.com',
    '<p>Go a😀<a href="http://www.example.com">www.example.com</a></p>',
    'Go a😀[www.example.com](http://www.example.com)\n',
  ],
] as const

async function dropHtml(session: Session, html: string) {
  const event = new Event('drop', { bubbles: true, cancelable: true })
  const data: Record<string, string> = { 'text/plain': 'x', 'text/html': html }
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
  for (let tick = 0; tick < 100; tick++)
    await new Promise((resolve) => setTimeout(resolve, 0))
}

for (const [text, html, saved] of blockHtml) {
  test(`html block with ${text} pasted into an empty document saves as ${JSON.stringify(saved)}`, async () => {
    await withEditor(async (session) => {
      load(session, '')
      await session.editor.paste({ text: 'x', html })
      expect(session.errors).toEqual([])
      expect(session.editor.snapshot().text).toBe(saved)
      reopens(session, [links(session.view.state.doc)[0]!.href])
    })
  })

  test(`html block with ${text} dropped saves as ${JSON.stringify(saved)}`, async () => {
    await withEditor(async (session) => {
      load(session, '')
      await dropHtml(session, html)
      expect(session.errors).toEqual([])
      expect(session.editor.snapshot().text).toBe(saved)
      reopens(session, [links(session.view.state.doc)[0]!.href])
    })
  })
}

function metas(session: Session) {
  const seen: unknown[] = []
  const { view } = session
  const dispatch = view.props.dispatchTransaction
  view.setProps({
    dispatchTransaction(tr) {
      if (tr.docChanged) seen.push(tr.getMeta(importedLinksMeta))
      if (dispatch) dispatch.call(view, tr)
      else view.updateState(view.state.apply(tr))
    },
  })
  return seen
}

const table =
  '<table><tr><th>Go a</th></tr><tr><td>b<a href="http://example.com">http://example.com</a></td></tr></table><p><a href="https://example.com/" data-inkkit-reference="x" data-inkkit-label="x" data-inkkit-reference-type="full">text</a></p>'

test('html pasted into an empty quoted paragraph beside a table marks the insertion as imported', async () => {
  await withEditor(async (session) => {
    load(session, '> \n')
    session.view.dispatch(
      session.view.state.tr.setSelection(
        TextSelection.create(session.view.state.doc, 2),
      ),
    )
    const seen = metas(session)
    await session.editor.paste({ text: 'x', html: table })
    expect(session.errors).toEqual([])
    expect(session.editor.snapshot().text).toContain('> | Go a')
    expect(seen).toEqual([true])
  })
})

test('plain text never marks an insertion as imported', async () => {
  await withEditor(async (session) => {
    atEnd(session, 'Go a\n')
    const seen = metas(session)
    await session.editor.paste({ text: 'www.example.com' })
    expect(seen.length).toBeGreaterThan(0)
    expect(seen).not.toContain(true)
  })
})
