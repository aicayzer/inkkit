import { ctxOf } from './editor-access'
import { expect } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { InkKitEditor, type InkKitError } from '../src/index'

export interface Note {
  editor: InkKitEditor
  view: EditorView
  root: HTMLElement
  errors: InkKitError[]
  caretAfter(text: string): void
  reopen(): string
}

/** Opens `source` in a mounted editor, runs `run` on it and tears it down. */
export async function note(
  source: string,
  run: (note: Note) => Promise<void> | void,
) {
  const root = document.createElement('div')
  document.body.append(root)
  const errors: InkKitError[] = []
  const editor = await InkKitEditor.mount(root, {
    changed() {},
    copy() {},
    openLink() {},
    error: (error) => errors.push(error),
  })
  let generation = 1
  editor.loadDocument({
    documentId: 'n',
    generation,
    format: 'md',
    text: source,
  })
  const view = ctxOf(editor).get(editorViewCtx)
  try {
    await run({
      editor,
      view,
      root,
      errors,
      caretAfter(text) {
        let at = -1
        view.state.doc.descendants((node, pos) => {
          if (at < 0 && node.isText && node.text!.includes(text))
            at = pos + node.text!.indexOf(text) + text.length
          return at < 0
        })
        if (at < 0) throw new Error(`No ${text}`)
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, at)),
        )
      },
      reopen() {
        const saved = editor.snapshot().text
        editor.loadDocument({
          documentId: 'n',
          generation: ++generation,
          format: 'md',
          text: saved,
        })
        expect(editor.snapshot().text).toBe(saved)
        return saved
      },
    })
  } finally {
    await editor.destroy()
    root.remove()
  }
}

export const literals = (root: HTMLElement) =>
  root.querySelectorAll('.inkkit-literal-markdown').length
