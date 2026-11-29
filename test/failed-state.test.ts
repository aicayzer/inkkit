import { expect, test, vi } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import {
  InkKitEditor,
  InkKitError,
  type CommandState,
  type DocumentSnapshot,
  type EditorEvents,
  type EditorOptions,
} from '../src/core'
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

type Handlers = Partial<EditorEvents>

/** Mounts an editor with extra handlers, which may use the mounted editor once a call runs. */
async function withHost<T>(
  handlers: (mounted: () => Mounted) => Handlers,
  options: EditorOptions | undefined,
  run: (mounted: Mounted) => T | Promise<T>,
): Promise<T> {
  const root = document.createElement('div')
  document.body.append(root)
  const changes: DocumentSnapshot[] = []
  const states: CommandState[] = []
  let mounted!: Mounted
  const editor = await InkKitEditor.mount(
    root,
    {
      changed: (snapshot) => changes.push(snapshot),
      commandStateChanged: (state) => states.push(state),
      ...handlers(() => mounted),
    },
    options,
  )
  mounted = {
    editor,
    root,
    plain: root.querySelector('textarea')!,
    changes,
    states,
  }
  try {
    return await run(mounted)
  } finally {
    await editor.destroy()
    root.remove()
  }
}

/** Makes the next `count` input policy updates fail. The first one also runs `first`. */
function failPolicy(editor: InkKitEditor, count: number, first?: () => void) {
  const spy = vi.spyOn(
    editor as unknown as { applyInputPolicy(): void },
    'applyInputPolicy',
  )
  for (let index = 0; index < count; index++)
    spy.mockImplementationOnce(() => {
      if (index === 0) first?.()
      throw refusal()
    })
}

/** What a host handler can read of the editor: the state a failed call must have put back. */
const observe = (mounted: Mounted) => ({
  text: mounted.editor.snapshot().text,
  typed: mounted.plain.value,
  spellcheck: mounted.editor['inputPreferences'].spellcheck,
  lastMarkdown: mounted.editor['lastMarkdown'],
  canUndo: mounted.editor.commandState().commands.undo,
})

/** A source-mode editor with typed text, whose next `setTextInputPreferences` fails twice: once in
 *  the call and once more when the restore redraws the surface. The failed call also overwrote the
 *  textarea's text and the last saved Markdown, which the restore has to put back. */
async function failedRestore(
  handlers: (mounted: () => Mounted) => Handlers,
  check: (mounted: Mounted, before: ReturnType<typeof observe>) => void,
) {
  await withHost(
    handlers,
    { textInput: { spellcheck: true } },
    async (mounted) => {
      const { editor, plain } = mounted
      editor.loadDocument(input('md', text))
      editor.setEditingMode('source')
      editor.insertText(' typed', editor.snapshot().generation)
      const before = observe(mounted)
      expect(before.typed).toContain('typed')
      expect(before.canUndo).toBe(true)
      failPolicy(editor, 2, () => {
        plain.value = 'refused'
        editor['lastMarkdown'] = 'refused'
      })
      expect(() =>
        editor.setTextInputPreferences({ spellcheck: false }),
      ).toThrow(expect.objectContaining({ code: 'stale-document' }))
      check(mounted, before)
    },
  )
}

test('a restore failure reaches error only once the editor is fully restored, and a call from the handler works', async () => {
  const seen: ReturnType<typeof observe>[] = []
  let nested: InkKitError | undefined
  await failedRestore(
    (get) => ({
      error: (error) => {
        expect(error).toMatchObject({ code: 'internal' })
        seen.push(observe(get()))
        // A call made from the handler starts from the restored editor and sends its events.
        try {
          get().editor.setEditable(false)
        } catch (failure) {
          nested = failure as InkKitError
        }
      },
    }),
    (mounted, before) => {
      expect(seen).toEqual([before])
      expect(nested).toBeUndefined()
      expect(mounted.editor.editable).toBe(false)
      expect(mounted.states.at(-1)?.editable).toBe(false)
    },
  )
})

test('a throwing error handler neither stops the restore nor replaces the call failure', async () => {
  const reportError = vi.fn()
  vi.stubGlobal('reportError', reportError)
  try {
    const thrown = new Error('handler failed')
    await failedRestore(
      () => ({
        error: () => {
          throw thrown
        },
      }),
      (mounted, before) => {
        expect(observe(mounted)).toEqual(before)
      },
    )
    expect(reportError).toHaveBeenCalledWith(thrown)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('focus on a control inside the editor stays there when a call fails', () =>
  withEditor(undefined, (mounted) => {
    const { editor, root } = mounted
    editor.loadDocument(input('md', text))
    const surface = ctxOf(editor).get(editorViewCtx).dom.parentElement!
    for (const parent of [surface, root]) {
      const control = document.createElement('button')
      parent.append(control)
      control.focus()
      expect(document.activeElement).toBe(control)
      failPolicy(editor, 1)

      expect(() =>
        editor.setTextInputPreferences({ spellcheck: false }),
      ).toThrow(expect.objectContaining({ code: 'stale-document' }))

      expect(document.activeElement).toBe(control)
      control.remove()
    }
  }))

test('focus outside the editor stays outside when a failed call moved it in', () =>
  withEditor(undefined, (mounted) => {
    const { editor } = mounted
    editor.loadDocument(input('md', text))
    const view = ctxOf(editor).get(editorViewCtx)
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    failPolicy(editor, 1, () => view.dom.focus())

    expect(() => editor.setTextInputPreferences({ spellcheck: false })).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )
    expect(document.activeElement).toBe(outside)

    // With nothing focused before the call, nothing is focused after it.
    outside.blur()
    expect(document.activeElement).toBe(document.body)
    failPolicy(editor, 1, () => view.dom.focus())
    expect(() => editor.setTextInputPreferences({ spellcheck: false })).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )
    expect(document.activeElement).toBe(document.body)
    outside.remove()
  }))

test('focus moves to the formatted surface when a failed switch left it on the textarea that is hidden again', () =>
  withEditor(undefined, (mounted) => {
    const { editor, plain } = mounted
    editor.loadDocument(input('md', text))
    const view = ctxOf(editor).get(editorViewCtx)
    view.dom.focus()
    const original = (
      editor as unknown as { updateSurface(): void }
    ).updateSurface.bind(editor)
    vi.spyOn(
      editor as unknown as { updateSurface(): void },
      'updateSurface',
    ).mockImplementationOnce(() => {
      original()
      plain.focus()
      expect(document.activeElement).toBe(plain)
      throw refusal()
    })

    expect(() => editor.setEditingMode('source')).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(plain.hidden).toBe(true)
    expect(document.activeElement).toBe(view.dom)
  }))

test('a failed call while the textarea is focused keeps its range selection', () =>
  withEditor(undefined, (mounted) => {
    const { editor, plain } = mounted
    editor.loadDocument(input('md', text))
    editor.setEditingMode('source')
    plain.focus()
    plain.setSelectionRange(2, 5)
    failPolicy(editor, 1)

    expect(() => editor.setTextInputPreferences({ spellcheck: false })).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    expect(document.activeElement).toBe(plain)
    expect([plain.selectionStart, plain.selectionEnd]).toEqual([2, 5])
    expect(plain.value).toBe(text)
  }))

test('a failed call in formatted mode leaves the hidden textarea alone', () =>
  withEditor(undefined, (mounted) => {
    const { editor, plain } = mounted
    editor.loadDocument(input('md', text))
    plain.value = 'kept aside'
    plain.setSelectionRange(1, 4)
    const write = vi.spyOn(plain, 'setSelectionRange')
    failPolicy(editor, 1, () => {
      plain.value = 'moved by the call'
    })

    expect(() => editor.setTextInputPreferences({ spellcheck: false })).toThrow(
      expect.objectContaining({ code: 'stale-document' }),
    )

    // The restore does not write the textarea that does not show, so nothing of it changes.
    expect(write).not.toHaveBeenCalled()
    expect(plain.hidden).toBe(true)
  }))

test('a call that succeeds runs no restore', () =>
  withEditor(undefined, (mounted) => {
    const { editor } = mounted
    editor.loadDocument(input('md', text))
    const restore = vi.spyOn(
      editor as unknown as { restoreSurface(): void },
      'restoreSurface',
    )
    const source = vi.spyOn(editor['source'], 'restore')
    editor.setTextInputPreferences({ spellcheck: false })
    editor.setEditable(false)
    editor.setEditingMode('source')
    expect(restore).not.toHaveBeenCalled()
    expect(source).not.toHaveBeenCalled()
  }))

test('destroy from inside a failing call sends no restore error, and the call failure still arrives', async () => {
  const errors: InkKitError[] = []
  let destroyed: Promise<void> | undefined
  await withHost(
    () => ({ error: (error) => errors.push(error) }),
    undefined,
    async ({ editor }) => {
      editor.loadDocument(input('md', text))
      failPolicy(editor, 1, () => {
        destroyed = editor.destroy()
      })

      expect(() =>
        editor.setTextInputPreferences({ spellcheck: false }),
      ).toThrow(expect.objectContaining({ code: 'stale-document' }))
      await destroyed

      expect(errors).toEqual([])
    },
  )
})
