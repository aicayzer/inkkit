import { describe, expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { Fragment, Slice } from '@milkdown/kit/prose/model'
import { AllSelection, TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { InkKitEditor } from '../src/index'
import { ctxOf, documentOf } from './editor-access'
import { edit } from './edit-source'

const cases = [
  ['strong with a backslash break', '**<u>item\\\n</u>**\n\ntail\n'],
  ['highlight with a backslash break', '==<u>item\\\n</u>==\n\ntail\n'],
  ['strikethrough with a two-space break', '~~<u>item  \n</u>~~\n\ntail\n'],
  ['a list item under strong', '- **<u>item\\\n  </u>**\n\ntail\n'],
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

const refused = (operation: () => unknown) =>
  expect(operation).toThrow(expect.objectContaining({ code: 'preservation' }))

const unchanged = (editor: InkKitEditor, source: string) => {
  expect(editor.snapshot().text).toBe(source)
  expect(editor.snapshot().dirty).toBe(false)
}

describe('a loaded hard break before a closing mark tag inside a delimiter', () => {
  for (const ending of endings)
    for (const [name, lf] of cases) {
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

      test(`typing inside the pair is refused, never saved without the break: ${label}`, () =>
        opened(source, ({ editor, caret, generation }) => {
          caret('item')
          refused(() => editor.insertText('X', generation))
          unchanged(editor, source)
        }))

      test(`Select All, Italic and Undo leave the loaded bytes: ${label}`, () =>
        opened(source, ({ editor, view, generation }) => {
          selectAll(view)
          refused(() => editor.format('italic', undefined, generation))
          unchanged(editor, source)
          editor.undo(generation)
          unchanged(editor, source)
        }))

      // The guard refuses Italic, so the states are built without it to follow the break through new nodes from mark steps.
      test(`the break stays loaded through Italic and its undo: ${label}`, () =>
        opened(source, ({ editor, view }) => {
          const loaded = view.state
          const italic = loaded.tr.addMark(
            0,
            loaded.doc.content.size,
            loaded.schema.marks.emphasis!.create(),
          )
          const formatted = loaded.apply(italic)
          const undo = formatted.tr
          for (let index = italic.steps.length - 1; index >= 0; index--)
            undo.step(italic.steps[index]!.invert(italic.docs[index]!))
          const undone = formatted.apply(undo)
          const saved = (state: typeof loaded) =>
            documentOf(editor).savedDocument(state.doc)
          let breaks = 0
          saved(formatted).descendants((node) => {
            if (node.type.name === 'hardbreak') breaks++
          })
          expect(breaks).toBe(1)
          expect(undone.doc.eq(loaded.doc)).toBe(true)
          expect(documentOf(editor).currentText(undone.doc)).toBe(source)
          expect(saved(undone).eq(loaded.doc)).toBe(true)
        }))

      test(`undoing a source edit returns the loaded bytes and keeps tracking the break: ${label}`, () =>
        opened(source, ({ editor, caret, generation }) => {
          const edited = source.replace('tail', 'tailX')
          expect(editor.replaceSource(edited, generation)).toBe(true)
          expect(editor.snapshot().text).toBe(edited)
          expect(editor.undo(generation)).toBe(true)
          unchanged(editor, source)
          caret('item')
          refused(() => editor.insertText('X', generation))
          unchanged(editor, source)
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
          refused(() => editor.insertText('X', generation))
          unchanged(editor, source)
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
  const moves = {
    'moved in one transaction': (view: EditorView) => {
      const first = view.state.doc.firstChild!
      const tr = view.state.tr.delete(0, first.nodeSize)
      view.dispatch(tr.insert(tr.doc.content.size, first))
    },
    'cut and pasted': (view: EditorView) => {
      const first = view.state.doc.firstChild!
      view.dispatch(view.state.tr.delete(0, first.nodeSize))
      const end = view.state.doc.content.size
      view.dispatch(
        view.state.tr
          .replace(end, end, new Slice(Fragment.from(first), 0, 0))
          .setMeta('uiEvent', 'paste'),
      )
    },
    'replaced by an equal node': (view: EditorView) => {
      const first = view.state.doc.firstChild!
      view.dispatch(
        view.state.tr.replaceWith(0, first.nodeSize, first.copy(first.content)),
      )
    },
  }
  for (const ending of endings)
    for (const [name, lf] of cases)
      for (const [change, move] of Object.entries(moves))
        test(`${change}, then typing inside the pair keeps the break: ${name} (${JSON.stringify(ending)})`, () => {
          const source = lf.replaceAll('\n', ending)
          return opened(source, ({ editor, view, caret, generation }) => {
            move(view)
            const before = editor.snapshot().text
            expect(before).toContain('item')
            caret('item')
            let typed = true
            try {
              editor.insertText('X', generation)
            } catch (error) {
              expect(error).toMatchObject({ code: 'preservation' })
              typed = false
            }
            if (!typed) expect(editor.snapshot().text).toBe(before)
            else
              expect(editor.snapshot().text).toBe(
                before.replace('item', 'itemX'),
              )
          })
        })
})
