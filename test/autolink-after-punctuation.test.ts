import { ctxOf, documentOf } from './editor-access'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { editorViewCtx, parserCtx, schemaCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'
import { serialize } from '../src/dialect'
import { InkKitEditor } from '../src/index'
import { semanticSignature } from '../src/preserve'

let root: HTMLElement
let editor: InkKitEditor
let reader: InkKitEditor
let readerRoot: HTMLElement

const viewOf = (target: InkKitEditor) => ctxOf(target).get(editorViewCtx)

beforeEach(async () => {
  const host = { changed() {}, copy() {}, openLink() {} }
  root = document.createElement('div')
  readerRoot = document.createElement('div')
  document.body.append(root, readerRoot)
  editor = await InkKitEditor.mount(root, host)
  reader = await InkKitEditor.mount(readerRoot, host)
})

afterEach(async () => {
  await editor.destroy()
  await reader.destroy()
  root.remove()
  readerRoot.remove()
})

let generation = 0

function load(target: InkKitEditor, text: string) {
  target.loadDocument({
    documentId: 'note',
    generation: ++generation,
    format: 'md',
    text,
  })
}

function typeKeys(view: EditorView, text: string) {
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

function links(doc: ProseNode): { text: string; href: string }[] {
  const found: { text: string; href: string }[] = []
  doc.descendants((node) => {
    const mark = node.marks.find((candidate) => candidate.type.name === 'link')
    if (node.isText && mark)
      found.push({ text: node.text!, href: String(mark.attrs.href) })
  })
  return found
}

const addresses = [
  ['www.example.com', 'http://www.example.com'],
  ['https://example.com', 'https://example.com'],
  ['ada@example.com', 'mailto:ada@example.com'],
] as const

// The reader finds an address after any punctuation or symbol in a pass after micromark's own, so these reopen as links.
const reads = ['.', ':', '(', ',']
// The reader links no `www.` address after a character outside the Basic Multilingual Plane, and no email address after a slash.
const refused = ['😀', '/']

for (const [address, href] of addresses)
  for (const before of [...reads, ...refused])
    for (const how of ['typed', 'pasted'] as const)
      test(`${address} ${how} after ${before} saves and reopens the same`, () => {
        const source = `Go a${before}\n`
        load(editor, source)
        const view = viewOf(editor)
        const end = view.state.doc.firstChild!.content.size
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, end + 1),
          ),
        )
        if (how === 'typed') typeKeys(view, `${address} `)
        else editor.pasteAsPlainText(address)
        const saved = editor.snapshot().text
        expect(saved).toContain(before)
        load(reader, saved)
        const reopened = viewOf(reader)
        // The editor keeps a typed end space that the save leaves out.
        const written = documentOf(editor).savedDocument(view.state.doc)
        expect(semanticSignature(reopened.state.doc)).toEqual(
          semanticSignature(written),
        )
        expect(links(reopened.state.doc)).toEqual(links(written))
        if (reads.includes(before) && !address.includes('@'))
          expect(links(reopened.state.doc)).toEqual([{ text: address, href }])
        if (reads.includes(before) && address.includes('@'))
          expect(links(reopened.state.doc)).toHaveLength(1)
        // Reopening and saving again changes nothing.
        expect(reader.snapshot().text).toBe(saved)
      })

test('a document with an address after punctuation saves byte for byte', () => {
  const source =
    'See a.www.example.com and a:https://example.com and (www.example.com).\n'
  load(editor, source)
  expect(editor.snapshot().text).toBe(source)
})

// Typing and paste re-read an address as the reader would, so only a link already held beside the text reaches the writer this way.
for (const [before, address, href] of [
  ['😀', 'www.example.com', 'http://www.example.com'],
  ['𝄞', 'www.example.com', 'http://www.example.com'],
  ['.', 'ada@example.com', 'mailto:ada@example.com'],
  ['-', 'ada@example.com', 'mailto:ada@example.com'],
  ['+', 'ada@example.com', 'mailto:ada@example.com'],
  ['_', 'ada@example.com', 'mailto:ada@example.com'],
  ['😀', 'https://example.com', 'https://example.com'],
  ['😀', 'ada@example.com', 'mailto:ada@example.com'],
  ['.', 'www.example.com', 'http://www.example.com'],
])
  test(`a held ${address} link after ${before} is written to reopen as the same link`, () => {
    const ctx = ctxOf(editor)
    const schema = ctx.get(schemaCtx)
    const link = schema.marks.link!.create({ href, form: 'literal' })
    const doc = schema.topNodeType.create(
      null,
      schema.nodes.paragraph!.create(null, [
        schema.text(`Go a${before}`),
        schema.text(address!, [link]),
        schema.text(' end'),
      ]),
    )
    const reopened = ctx.get(parserCtx)(serialize(ctx, doc))
    expect(links(reopened)).toEqual([{ text: address, href }])
    expect(semanticSignature(reopened)).toEqual(semanticSignature(doc))
  })
