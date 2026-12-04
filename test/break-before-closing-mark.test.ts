import { describe, expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { Fragment, Slice } from '@milkdown/kit/prose/model'
import { AllSelection, TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { InkKitEditor } from '../src/index'
import { ctxOf } from './editor-access'
import { edit } from './edit-source'

// `italic` is the source after Select All and Italic. A paragraph written whole spells its break with a backslash.
const cases = [
  [
    'strong with a backslash break',
    '**<u>item\\\n</u>**\n\ntail\n',
    '***<u>item\\\n</u>***\n\n*tail*\n',
  ],
  [
    'highlight with a backslash break',
    '==<u>item\\\n</u>==\n\ntail\n',
    '==*<u>item\\\n</u>*==\n\n*tail*\n',
  ],
  [
    'strikethrough with a two-space break',
    '~~<u>item  \n</u>~~\n\ntail\n',
    '*~~<u>item\\\n</u>~~*\n\n*tail*\n',
  ],
  [
    'a list item under strong',
    '- **<u>item\\\n  </u>**\n\ntail\n',
    '- ***<u>item\\\n  </u>***\n\n*tail*\n',
  ],
  [
    'a setext heading under strong',
    '**<u>item\\\n</u>**\n===\n\ntail\n',
    '***<u>item\\\n</u>***\n===\n\n*tail*\n',
  ],
] as const
const endings = ['\n', '\r\n'] as const

interface Opened {
  editor: InkKitEditor
  view: EditorView
  errors: string[]
  generation: number
  caret(text: string): void
}

async function opened(
  source: string,
  body: (note: Opened) => void | Promise<void>,
): Promise<void> {
  const root = document.createElement('div')
  document.body.append(root)
  const errors: string[] = []
  const editor = await InkKitEditor.mount(root, {
    changed() {},
    error: (error) => errors.push(error.code),
  })
  const view = ctxOf(editor).get(editorViewCtx) as EditorView
  try {
    editor.loadDocument({
      documentId: 'note',
      generation: 1,
      format: 'md',
      text: source,
    })
    await body({
      editor,
      view,
      errors,
      generation: 1,
      caret(text) {
        let position = -1
        view.state.doc.descendants((node, from) => {
          if (position < 0 && node.isText && node.text!.includes(text))
            position = from + node.text!.indexOf(text) + text.length
          return position < 0
        })
        expect(position).toBeGreaterThanOrEqual(0)
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, position),
          ),
        )
      },
    })
  } finally {
    await editor.destroy()
    root.remove()
  }
}

const selectAll = (view: EditorView) =>
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))

const unchanged = (editor: InkKitEditor, source: string) => {
  expect(editor.snapshot().text).toBe(source)
  expect(editor.snapshot().dirty).toBe(false)
}

describe('a loaded hard break before a closing mark tag inside a delimiter', () => {
  for (const ending of endings)
    for (const [name, lf, italic] of cases) {
      const source = lf.replaceAll('\n', ending)
      const label = `${name} (${JSON.stringify(ending)})`

      test(`opens unchanged: ${label}`, () =>
        opened(source, ({ editor }) => unchanged(editor, source)))

      test(`typing elsewhere saves the paragraph unchanged: ${label}`, async () => {
        const saved = await edit(source, (session) => {
          session.caret('tail')
          session.type('X')
        })
        expect(saved).toBe(source.replace('tail', 'tailX'))
      })

      test(`typing inside the pair saves the break as written: ${label}`, async () => {
        const saved = await edit(source, (session) => {
          session.caret('item')
          session.type('X')
        })
        expect(saved).toBe(source.replace('item', 'itemX'))
      })

      test(`typing at the start of the paragraph saves the break as written: ${label}`, async () => {
        const saved = await edit(source, (session) => {
          session.caret('item', 'before')
          session.type('X')
        })
        expect(saved).toBe(source.replace('item', 'Xitem'))
      })

      test(`Select All and Italic keep the break, and Undo returns the loaded bytes: ${label}`, () =>
        opened(source, ({ editor, view, generation }) => {
          selectAll(view)
          expect(editor.format('italic', undefined, generation)).toBe(true)
          expect(editor.snapshot().text).toBe(italic.replaceAll('\n', ending))
          expect(editor.undo(generation)).toBe(true)
          unchanged(editor, source)
        }))

      test(`undoing a source edit returns the loaded bytes and keeps the break through typing: ${label}`, () =>
        opened(source, ({ editor, caret, generation }) => {
          const edited = source.replace('tail', 'tailX')
          expect(editor.replaceSource(edited, generation)).toBe(true)
          expect(editor.snapshot().text).toBe(edited)
          expect(editor.undo(generation)).toBe(true)
          unchanged(editor, source)
          caret('item')
          expect(editor.insertText('X', generation)).toBe(true)
          expect(editor.snapshot().text).toBe(source.replace('item', 'itemX'))
        }))

      test(`deleting the break and undoing returns the loaded bytes: ${label}`, () =>
        opened(source, ({ editor, view, caret, generation }) => {
          caret('item')
          const at = view.state.selection.from
          view.dispatch(view.state.tr.delete(at, at + 1))
          expect(editor.snapshot().dirty).toBe(true)
          expect(editor.undo(generation)).toBe(true)
          unchanged(editor, source)
        }))

      test(`an edit in source mode, undone in formatted mode, returns the loaded bytes: ${label}`, () =>
        opened(source, ({ editor, caret, generation }) => {
          expect(editor.setEditingMode('source', generation)).toBe(true)
          const edited = source.replace('tail', 'tailX')
          expect(editor.replaceSource(edited, generation)).toBe(true)
          expect(editor.setEditingMode('formatted', generation)).toBe(true)
          expect(editor.snapshot().text).toBe(edited)
          expect(editor.undo(generation)).toBe(true)
          unchanged(editor, source)
          caret('item')
          expect(editor.insertText('X', generation)).toBe(true)
          expect(editor.snapshot().text).toBe(source.replace('item', 'itemX'))
        }))
    }
})

describe('a break that was not the end of a loaded line', () => {
  for (const ending of endings)
    for (const hard of ['\\', '  '])
      test(`replacing the word after it with a space saves without it, break ${JSON.stringify(hard)} (${JSON.stringify(ending)})`, async () => {
        const at = (text: string) => text.replaceAll('\n', ending)
        expect(
          await edit(at(`**<u>item${hard}\nZ</u>**\n`), (session) => {
            session.caret('Z')
            const to = session.view.state.selection.from
            session.view.dispatch(
              session.view.state.tr.setSelection(
                TextSelection.create(session.view.state.doc, to - 1, to),
              ),
            )
            session.type(' ')
          }),
        ).toBe(at('<u>**item**</u>\n'))
      })
})

describe('a break typed at the end of a line', () => {
  for (const ending of endings)
    test(`stays transient after a source edit is undone (${JSON.stringify(ending)})`, () => {
      const source = `**<u>item\\${ending}</u>**${ending}${ending}tail${ending}`
      return opened(source, ({ editor, view, caret, generation }) => {
        caret('tail')
        view.dispatch(
          view.state.tr.replaceSelectionWith(
            view.state.schema.nodes.hardbreak!.create(),
          ),
        )
        unchanged(editor, source)
        const edited = source.replace('item', 'items')
        expect(editor.replaceSource(edited, generation)).toBe(true)
        expect(editor.undo(generation)).toBe(true)
        expect(view.state.doc.lastChild!.lastChild!.type.name).toBe('hardbreak')
        unchanged(editor, source)
      })
    })
})

describe('a loaded break that moves or is replaced by an equal node', () => {
  // A moved line has no source of its own to keep the spelling of its break or setext underline.
  const moves = [
    [
      'moved in one transaction',
      true,
      (view: EditorView) => {
        const first = view.state.doc.firstChild!
        const tr = view.state.tr.delete(0, first.nodeSize)
        view.dispatch(tr.insert(tr.doc.content.size, first))
      },
    ],
    [
      'cut and pasted',
      true,
      (view: EditorView) => {
        const first = view.state.doc.firstChild!
        view.dispatch(view.state.tr.delete(0, first.nodeSize))
        const end = view.state.doc.content.size
        view.dispatch(
          view.state.tr
            .replace(end, end, new Slice(Fragment.from(first), 0, 0))
            .setMeta('uiEvent', 'paste'),
        )
      },
    ],
    [
      'replaced by an equal node',
      false,
      (view: EditorView) => {
        const first = view.state.doc.firstChild!
        view.dispatch(
          view.state.tr.replaceWith(
            0,
            first.nodeSize,
            first.copy(first.content),
          ),
        )
      },
    ],
  ] as const
  for (const ending of endings)
    for (const [name, lf] of cases)
      for (const [change, moved, move] of moves)
        test(`${change}, then typing inside the pair saves the break: ${name} (${JSON.stringify(ending)})`, () => {
          const source = lf.replaceAll('\n', ending)
          return opened(source, ({ editor, view, caret, generation }) => {
            move(view)
            const before = editor.snapshot().text
            caret('item')
            expect(editor.insertText('X', generation)).toBe(true)
            const typed = before.replace('item', 'itemX')
            expect(editor.snapshot().text).toBe(
              moved
                ? typed
                    .replace('itemX  ', 'itemX\\')
                    .replace(/(\r?\n)===(\r?\n)/, '$1======$2')
                : typed,
            )
          })
        })
})

describe('a loaded break in a pair that starts before its delimiter', () => {
  for (const ending of endings)
    for (const at of ['A', 'item'])
      test(`typing after ${at} saves the break as written (${JSON.stringify(ending)})`, async () => {
        const source = `<u>A</u>**<u>item\\${ending}</u>**${ending}`
        const saved = await edit(source, (session) => {
          session.caret(at)
          session.type('X')
        })
        expect(saved).toBe(source.replace(at, `${at}X`))
      })
})

describe('a marked break pasted at the end of a line that then reads as a loaded one', () => {
  for (const ending of endings)
    test(`typing inside the pair saves it (${JSON.stringify(ending)})`, async () => {
      const at = (text: string) => text.replaceAll('\n', ending)
      const saved = await edit(
        at('**<u>item\\\n</u>**\n\n**<u>item</u>**\n'),
        (session) => {
          const { state } = session.view
          const first = state.doc.firstChild!
          const second = state.doc.lastChild!
          const end = state.doc.content.size - 1
          session.view.dispatch(
            state.tr
              .replace(
                end,
                end,
                new Slice(first.content.cut(first.content.size - 1), 0, 0),
              )
              .setMeta('uiEvent', 'paste'),
          )
          expect(session.view.state.doc.lastChild!.eq(first)).toBe(true)
          expect(second.eq(first)).toBe(false)
          session.view.dispatch(
            session.view.state.tr.setSelection(
              TextSelection.create(session.view.state.doc, end),
            ),
          )
          session.type('X')
        },
      )
      expect(saved).toBe(at('**<u>item\\\n</u>**\n\n**<u>itemX\\\n</u>**\n'))
    })
})
