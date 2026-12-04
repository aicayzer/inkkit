import { describe, expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { AllSelection, TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { InkKitEditor } from '../src/index'
import { ctxOf } from './editor-access'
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
        opened(source, ({ editor, errors, caret, generation }) => {
          caret('item')
          editor.insertText('X', generation)
          expect(errors).toEqual(['preservation'])
          unchanged(editor, source)
        }))

      test(`Select All, Italic and Undo return the loaded bytes: ${label}`, () =>
        opened(source, ({ editor, view, generation }) => {
          selectAll(view)
          const applied = editor.format('italic', undefined, generation)
          if (applied) editor.undo(generation)
          unchanged(editor, source)
        }))

      test(`Italic alone keeps the break or is refused: ${label}`, () =>
        opened(source, ({ editor, view, errors, generation }) => {
          selectAll(view)
          editor.format('italic', undefined, generation)
          expect(errors).toEqual(['preservation'])
          unchanged(editor, source)
        }))

      test(`undoing a source edit returns the loaded bytes and keeps tracking the break: ${label}`, () =>
        opened(source, ({ editor, errors, caret, generation }) => {
          const edited = source.replace('tail', 'tailX')
          expect(editor.replaceSource(edited, generation)).toBe(true)
          expect(editor.snapshot().text).toBe(edited)
          expect(editor.undo(generation)).toBe(true)
          unchanged(editor, source)
          caret('item')
          editor.insertText('X', generation)
          expect(errors).toEqual(['preservation'])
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
