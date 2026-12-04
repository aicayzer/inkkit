import { expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { ctxOf } from './editor-access'
import { InkKitEditor } from '../src/editor'

// Where `offset` counts characters into the paragraph's text.
async function typedAt(text: string, offset: number) {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await InkKitEditor.mount(root, { changed() {} })
  try {
    editor.loadDocument({
      documentId: 'address',
      generation: 1,
      format: 'md',
      text,
    })
    const view = ctxOf(editor).get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, 1 + offset),
      ),
    )
    expect(editor.insertText('z', 1)).toBe(true)
    return editor.snapshot().text
  } finally {
    await editor.destroy()
    root.remove()
  }
}

// An edit beside bare addresses leaves every address it did not touch as written.
for (const [name, ending] of [
  ['LF', '\n'],
  ['CRLF', '\r\n'],
] as const) {
  test(`typing before a later address does not link it, with ${name} line endings`, async () => {
    const line = 'www.Q.com/a_b_www.Q.com/a_ _ www.Q.com/a_b_'
    expect(await typedAt(line + ending, 27)).toBe(
      `${line.slice(0, 27)}z${line.slice(27)}${ending}`,
    )
  })

  test(`typing after astral characters does not link an address, with ${name} line endings`, async () => {
    const line = '\u{1F600}\u{1F600} www.Q.com/a_b_ x'
    expect(await typedAt(line + ending, line.length)).toBe(`${line}z${ending}`)
  })
}
