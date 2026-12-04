import { expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { InkKitEditor, InkKitError } from '../src/core'
import { ctxOf } from './editor-access'

const outline = '# One\n\nHidden\n\n# Two\n'

async function folded(
  run: (
    editor: InkKitEditor,
    root: HTMLElement,
    errors: InkKitError[],
  ) => Promise<void>,
  extra: Parameters<typeof InkKitEditor.mount>[2] = {},
) {
  const root = document.createElement('div')
  document.body.append(root)
  const errors: InkKitError[] = []
  const editor = await InkKitEditor.mount(
    root,
    { changed() {}, copy() {}, openLink() {}, error: (e) => errors.push(e) },
    { display: { foldHeadings: true }, ...extra },
  )
  try {
    editor.loadDocument({
      documentId: 'refused',
      generation: 1,
      format: 'md',
      text: outline,
    })
    root
      .querySelector<HTMLButtonElement>('[data-inkkit-heading-toggle]')!
      .click()
    const snapshot = editor.textSnapshot()
    const from = snapshot.text.indexOf('Hidden')
    editor.selectTextRange({
      snapshotId: snapshot.snapshotId,
      from,
      to: from + 6,
    })
    await run(editor, root, errors)
    expect(editor.snapshot().text).toBe(outline)
  } finally {
    await editor.destroy()
    root.remove()
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

function clipboard(values: Record<string, string>) {
  return {
    getData: (type: string) => values[type] ?? '',
    files: [],
    types: Object.keys(values),
    items: [],
  }
}

test('typed text across a fold comes back on the refusal', () =>
  folded(async (editor, _root, errors) => {
    const view = ctxOf(editor).get(editorViewCtx)
    view.dispatch(view.state.tr.insertText('ab').setMeta('uiEvent', 'input'))
    expect(errors.map((e) => [e.code, e.refused])).toEqual([
      ['hidden-text', { text: 'ab' }],
    ])
  }))

test('a host call that is refused carries its text on the thrown error', () =>
  folded(async (editor) => {
    let failure: InkKitError | undefined
    try {
      editor.insertText('x', 1)
    } catch (error) {
      failure = error as InkKitError
    }
    expect(failure).toMatchObject({
      code: 'hidden-text',
      refused: { text: 'x' },
    })
  }))

test('a paste event across a fold returns the pasted text', () =>
  folded(async (editor, root, errors) => {
    const view = ctxOf(editor).get(editorViewCtx)
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: clipboard({
        'text/plain': 'one two',
        'text/html': '<p><b>one</b> two</p>',
      }),
    })
    view.dom.dispatchEvent(event)
    await settle()
    expect(errors.map((e) => e.code)).toEqual(['hidden-text'])
    expect(errors[0]!.refused).toEqual({ text: 'one two' })
  }))

test('a paste call with Markdown returns both forms', () =>
  folded(async (editor, _root, errors) => {
    await expect(
      editor.paste({ text: 'plain', markdown: '**bold**\n' }, 1),
    ).rejects.toMatchObject({
      code: 'hidden-text',
      refused: { text: 'plain', markdown: '**bold**\n' },
    })
    expect(errors).toEqual([])
  }))

test('a spreadsheet paste across a fold returns the clipboard text', () =>
  folded(async (editor, _root, errors) => {
    const text = 'Name\tAge\nAda\t36\nBo\t7'
    await expect(editor.paste({ text }, 1)).rejects.toMatchObject({
      code: 'hidden-text',
      refused: { text },
    })
    expect(errors).toEqual([])
  }))

test('an HTML table paste across a fold returns the clipboard text', () =>
  folded(async (editor, _root, errors) => {
    const text = 'Name\tAge\nAda\t36'
    const html =
      '<table><tr><td>Name</td><td>Age</td></tr><tr><td>Ada</td><td>36</td></tr></table>'
    await expect(editor.paste({ text, html }, 1)).rejects.toMatchObject({
      code: 'hidden-text',
      refused: { text },
    })
    expect(errors).toEqual([])
  }))

test('a drop into a fold returns the dropped text', () =>
  folded(async (editor, _root, errors) => {
    const view = ctxOf(editor).get(editorViewCtx)
    let at = 0
    view.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'Hidden') at = pos + 3
    })
    view.dispatch(
      view.state.tr.insertText('dropped', at).setMeta('uiEvent', 'drop'),
    )
    expect(errors.map((e) => e.code)).toEqual(['hidden-text'])
    expect(errors[0]!.refused).toEqual({ text: 'dropped' })
  }))

test('a refusal that inserted nothing has no refused field', () =>
  folded(async (editor, _root, errors) => {
    editor.keyDown({ key: 'Backspace' }, 1)
    expect(errors.map((e) => e.code)).toEqual(['hidden-text'])
    expect(errors[0]!.refused).toBeUndefined()
  }))

test('a keystroke refused during an image import reports the key, not the paste', () => {
  return folded(
    async (editor, _root, errors) => {
      const view = ctxOf(editor).get(editorViewCtx)
      const snapshot = editor.textSnapshot()
      editor.selectTextRange({
        snapshotId: snapshot.snapshotId,
        from: 0,
        to: 0,
      })
      const pasting = editor.paste({
        text: 'CLIPBOARD TEXT',
        images: [{ bytes: new Uint8Array([1]), mimeType: 'image/png' }],
      })
      let at = 0
      view.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === 'Hidden') at = pos + 3
      })
      view.dispatch(
        view.state.tr.insertText('q', at).setMeta('uiEvent', 'input'),
      )
      expect(errors.map((e) => [e.code, e.refused])).toEqual([
        ['hidden-text', { text: 'q' }],
      ])
      editor.loadDocument({
        documentId: 'refused',
        generation: 2,
        format: 'md',
        text: outline,
      })
      await pasting.catch(() => undefined)
    },
    {
      images: {
        presentation: () => undefined,
        importImage: () => new Promise(() => undefined),
        exportImage: async () => ({
          bytes: new Uint8Array(),
          mimeType: 'image/png',
        }),
      },
    },
  )
})

test('a refused drag-move returns nothing, because the text is already in the document', () =>
  folded(async (editor, _root, errors) => {
    const view = ctxOf(editor).get(editorViewCtx)
    let at = 0
    view.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'Hidden') at = pos + 3
    })
    const dragging = { slice: view.state.doc.slice(1, 4), move: true }
    ;(view as unknown as { dragging: unknown }).dragging = dragging
    try {
      view.dispatch(
        view.state.tr.insertText('One', at).setMeta('uiEvent', 'drop'),
      )
    } finally {
      ;(view as unknown as { dragging: unknown }).dragging = null
    }
    expect(errors.map((e) => e.code)).toEqual(['hidden-text'])
    expect(errors[0]!.refused).toBeUndefined()
  }))
