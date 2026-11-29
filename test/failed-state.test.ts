import { expect, test, vi } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { InkKitEditor, InkKitError } from '../src/core'
import { ctxOf } from './editor-access'
import { input, withEditor, type Mounted } from './formats/harness'

// A failed call changes nothing: not the document, and not the editing mode, the display and
// input preferences or the typed source that the call reads or settles on its way. Each test makes
// one late step of a call fail with a coded error, which is what the facade undoes.

const refusal = () => new InkKitError('stale-document', 'Refused for the test')

/** Makes the next dispatch to the formatted view fail, as a plugin that refuses it would. With
 *  `selectionOnly`, the next one that changes no content: the last step of a switch of mode,
 *  which comes after the typed source has been brought into the document. */
function failNextDispatch(mounted: Mounted, selectionOnly = false) {
  const view = ctxOf(mounted.editor).get(editorViewCtx)
  const dispatch = view.dispatch.bind(view)
  let failed = false
  vi.spyOn(view, 'dispatch').mockImplementation((tr) => {
    if (!failed && (!selectionOnly || (!tr.docChanged && tr.selectionSet))) {
      failed = true
      throw refusal()
    }
    dispatch(tr)
  })
}

const lineNumbers = (mounted: Mounted) =>
  ctxOf(mounted.editor)
    .get(editorViewCtx)
    .dom.getAttribute('data-inkkit-code-line-numbers')

const text = 'Title\n\n```js\nlet a = 1\n```\n'

test('a failed switch to formatted mode leaves source mode, its typed text and its undo as they were', () =>
  withEditor(undefined, (mounted) => {
    const { editor } = mounted
    editor.loadDocument(input('md', text))
    expect(editor.setEditingMode('source')).toBe(true)
    editor.insertText(' typed', editor.snapshot().generation)
    const typed = editor.snapshot()
    expect(typed.text).toContain('typed')
    const version = editor.textSnapshot().snapshotId
    const pending = editor['history']['pendingSource']
    expect(pending).toBeDefined()

    failNextDispatch(mounted, true)
    expect(() => editor.setEditingMode('formatted')).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(editor.editingMode).toBe('source')
    expect(editor['mode']).toBe('source')
    expect(editor.snapshot()).toEqual(typed)
    expect(editor['history']['pendingSource']).toBe(pending)
    // The mode counter is back, so a readable snapshot taken before the call is still current.
    expect(editor.textSnapshot().snapshotId).toBe(version)
    expect(mounted.plain.hidden).toBe(false)
    // The call can be made again, and the typed text survives it and its undo.
    expect(editor.setEditingMode('formatted')).toBe(true)
    expect(editor.snapshot().text).toBe(typed.text)
    expect(editor.setEditingMode('source')).toBe(true)
    expect(editor.undo()).toBe(true)
    expect(editor.snapshot().text).toBe(text)
  }))

test('a failed switch to source mode leaves formatted mode as it was', () =>
  withEditor(undefined, (mounted) => {
    const { editor } = mounted
    editor.loadDocument(input('md', text))
    const before = editor.snapshot()
    const version = editor.textSnapshot().snapshotId
    vi.spyOn(
      editor as unknown as { updateSurface(): void },
      'updateSurface',
    ).mockImplementationOnce(() => {
      throw refusal()
    })

    expect(() => editor.setEditingMode('source')).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(editor.editingMode).toBe('formatted')
    expect(editor.snapshot()).toEqual(before)
    expect(editor.textSnapshot().snapshotId).toBe(version)
    expect(mounted.plain.hidden).toBe(true)
    expect(editor.setEditingMode('source')).toBe(true)
    expect(editor.editingMode).toBe('source')
  }))

test('a failed setDisplayPreferences changes no preference, so the same call applies afterwards', () =>
  withEditor(undefined, (mounted) => {
    const { editor } = mounted
    editor.loadDocument(input('md', text))
    expect(lineNumbers(mounted)).not.toBe('true')
    failNextDispatch(mounted)

    expect(() =>
      editor.setDisplayPreferences({ codeLineNumbers: true }),
    ).toThrow(expect.objectContaining({ code: 'stale-document' }))

    expect(lineNumbers(mounted)).not.toBe('true')
    // Were the preference kept, this call would find nothing to change and apply nothing.
    editor.setDisplayPreferences({ codeLineNumbers: true })
    expect(lineNumbers(mounted)).toBe('true')
  }))

test('a failed setTextInputPreferences keeps the preferences the surfaces follow', () =>
  withEditor({ textInput: { spellcheck: true } }, (mounted) => {
    const { editor } = mounted
    editor.loadDocument(input('md', text))
    const dom = ctxOf(editor).get(editorViewCtx).dom
    expect(dom.getAttribute('spellcheck')).toBe('true')
    vi.spyOn(
      editor as unknown as { applyInputPolicy(): void },
      'applyInputPolicy',
    ).mockImplementationOnce(() => {
      throw refusal()
    })

    expect(() => editor.setTextInputPreferences({ spellcheck: false })).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    // A later switch of surface applies the preferences again, and must not apply the refused ones.
    editor.setEditingMode('source')
    expect(mounted.plain.getAttribute('spellcheck')).toBe('true')
    expect(dom.getAttribute('spellcheck')).toBe('true')
  }))

test('a failed edit in source mode puts the refused text out of the textarea, so the next input cannot save it', () =>
  withEditor(undefined, (mounted) => {
    const { editor, plain } = mounted
    editor.loadDocument(input('md', text))
    editor.setEditingMode('source')
    plain.setSelectionRange(2, 4)
    const before = editor.snapshot()
    const show = vi.spyOn(editor['source'], 'showTypedSource')
    // The last step of the call, which comes after the textarea shows the new text.
    vi.spyOn(
      editor as unknown as { publishCommandState(): void },
      'publishCommandState',
    ).mockImplementationOnce(() => {
      throw refusal()
    })

    expect(() => editor.replaceSource('Refused\n')).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(show).toHaveBeenCalledTimes(1)
    show.mockClear()
    expect(editor.snapshot()).toEqual(before)
    expect(plain.value).toBe(text)
    expect([plain.selectionStart, plain.selectionEnd]).toEqual([2, 4])
    // The next native input adopts what the textarea holds, which must not be the refused text.
    plain.dispatchEvent(new Event('input'))
    expect(editor.snapshot().text).toBe(text)
    expect(show).not.toHaveBeenCalled()
  }))

test('a failed setEditable leaves the editor as editable as it was, and the same call works afterwards', () =>
  withEditor(undefined, (mounted) => {
    const { editor, plain } = mounted
    editor.loadDocument(input('md', text))
    const editability = editor['session']['editability']
    vi.spyOn(
      editor as unknown as { mediaPolicy(): void },
      'mediaPolicy',
    ).mockImplementationOnce(() => {
      throw refusal()
    })

    expect(() => editor.setEditable(false)).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(editor.editable).toBe(true)
    expect(plain.readOnly).toBe(false)
    expect(ctxOf(editor).get(editorViewCtx).editable).toBe(true)
    // A snapshot that required the editor's editability is current again.
    expect(editor['session']['editability']).toBe(editability)
    expect(editor.setEditable(false)).toBeUndefined()
    expect(editor.editable).toBe(false)
    expect(plain.readOnly).toBe(true)
  }))

test('a failed setSlashMenuEnabled leaves the slash menu as it was', () =>
  withEditor({ slashMenu: { enabled: true } }, (mounted) => {
    const { editor } = mounted
    editor.loadDocument(input('md', text))
    vi.spyOn(editor['suggestions']!, 'closeSession').mockImplementationOnce(
      () => {
        throw refusal()
      },
    )

    expect(() => editor.setSlashMenuEnabled(false)).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(editor['slashMenu']?.enabled).toBe(true)
    editor.setSlashMenuEnabled(false)
    expect(editor['slashMenu']?.enabled).toBe(false)
  }))

test('a failed setTextInputPreferences keeps the bracket pairs that pairing tracks', () =>
  withEditor({ textInput: { pairBrackets: true } }, (mounted) => {
    const { editor, plain } = mounted
    editor.loadDocument(input('md', 'a\n'))
    editor.setEditingMode('source')
    plain.setSelectionRange(1, 1)
    plain.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: '(',
        cancelable: true,
        bubbles: true,
      }),
    )
    const pairs = editor['source']['pairs']
    expect(pairs).toHaveLength(1)
    const tracked = structuredClone(pairs)
    const epoch = editor['pairEpoch']
    vi.spyOn(
      editor as unknown as { applyInputPolicy(): void },
      'applyInputPolicy',
    ).mockImplementationOnce(() => {
      throw refusal()
    })

    expect(() => editor.setTextInputPreferences({})).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(editor['source']['pairs']).toEqual(tracked)
    expect(editor['pairEpoch']).toBe(epoch)
  }))

test('a restore that cannot redraw the surface is reported as internal, and focus follows the surface that shows', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const errors: InkKitError[] = []
  const editor = await InkKitEditor.mount(root, {
    changed() {},
    error: (error) => errors.push(error),
  })
  try {
    editor.loadDocument(input('md', text))
    editor.setEditingMode('source')
    const plain = root.querySelector('textarea')!
    plain.focus()
    const view = ctxOf(editor).get(editorViewCtx)
    const original = (
      editor as unknown as { updateSurface(): void }
    ).updateSurface.bind(editor)
    let calls = 0
    vi.spyOn(
      editor as unknown as { updateSurface(): void },
      'updateSurface',
    ).mockImplementation(() => {
      calls++
      // The switch has put focus on the formatted node, which the restore cannot draw away.
      if (calls === 1) {
        view.dom.focus()
        expect(document.activeElement).toBe(view.dom)
        throw refusal()
      }
      original()
    })
    failNextDispatch({ editor, root, plain, changes: [], states: [] }, true)

    expect(() => editor.setEditingMode('formatted')).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )
    expect(calls).toBe(1)

    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ code: 'internal' })
    // The surface was not redrawn, but focus does not stay on the formatted node.
    expect(document.activeElement).toBe(plain)
  } finally {
    await editor.destroy()
    root.remove()
  }
})
