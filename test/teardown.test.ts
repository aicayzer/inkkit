import { expect, test, vi } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { AllSelection } from '@milkdown/kit/prose/state'
import { ctxOf } from './editor-access'
import { InkKitEditor, InkKitError, type DocumentInput } from '../src/index'

const input: DocumentInput = {
  documentId: 'teardown',
  generation: 1,
  format: 'md',
  text: 'One cat, two cats.\n',
}

async function mount(
  events: Partial<Parameters<typeof InkKitEditor.mount>[1]>,
  options: Parameters<typeof InkKitEditor.mount>[2] = {},
) {
  const root = document.createElement('div')
  document.body.append(root)
  const errors: InkKitError[] = []
  const editor = await InkKitEditor.mount(
    root,
    {
      changed() {},
      copy() {},
      openLink() {},
      error: (error) => errors.push(error),
      ...events,
    },
    options,
  )
  editor.loadDocument(input)
  return { editor, root, errors }
}

const stepsOf = (editor: InkKitEditor) =>
  [
    ['the source surface', editor['source']],
    ['the diagram store', editor['diagrams']],
  ] as const

test.each(['the source surface', 'the diagram store', 'Milkdown'])(
  'a teardown step that fails (%s) does not stop the rest, and destroy resolves and reports it',
  async (failing) => {
    const { editor, root, errors } = await mount({})
    const owned = root.classList.contains('inkkit-root')
    expect(owned).toBe(true)
    const ran: string[] = []
    const failure = new Error(`${failing} failed`)
    for (const [name, target] of stepsOf(editor)) {
      const original = target.destroy.bind(target)
      vi.spyOn(target, 'destroy').mockImplementation(() => {
        ran.push(name)
        original()
        if (name === failing) throw failure
      })
    }
    const milkdown = editor['editor']
    const original = milkdown.destroy.bind(milkdown)
    vi.spyOn(milkdown, 'destroy').mockImplementation(async (...args) => {
      ran.push('Milkdown')
      const result = await original(...args)
      if (failing === 'Milkdown') throw failure
      return result
    })

    await expect(editor.destroy()).resolves.toBeUndefined()

    expect(ran.sort()).toEqual(
      ['Milkdown', 'the diagram store', 'the source surface'].sort(),
    )
    expect(root.classList.contains('inkkit-root')).toBe(false)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(InkKitError)
    expect(errors[0]).toMatchObject({ code: 'internal', cause: failure })
    // The editor is destroyed all the same, and a second call does nothing.
    expect(() => editor.snapshot()).toThrow(
      expect.objectContaining({ code: 'destroyed' }),
    )
    await expect(editor.destroy()).resolves.toBeUndefined()
    expect(errors).toHaveLength(1)
    root.remove()
  },
)

test('each failed teardown step is reported once, and none rejects', async () => {
  const { editor, root, errors } = await mount({})
  vi.spyOn(editor['source'], 'destroy').mockImplementation(() => {
    throw new Error('source')
  })
  vi.spyOn(editor['diagrams'], 'destroy').mockImplementation(() => {
    throw new Error('diagrams')
  })
  await expect(editor.destroy()).resolves.toBeUndefined()
  expect(errors.map((error) => (error.cause as Error).message)).toEqual([
    'source',
    'diagrams',
  ])
  expect(root.classList.contains('inkkit-root')).toBe(false)
  root.remove()
})

test('a host error handler that throws does not make destroy reject', async () => {
  const reported = vi.fn()
  vi.stubGlobal('reportError', reported)
  try {
    const { editor, root } = await mount({
      error() {
        throw new Error('host handler')
      },
    })
    vi.spyOn(editor['source'], 'destroy').mockImplementation(() => {
      throw new Error('source')
    })
    await expect(editor.destroy()).resolves.toBeUndefined()
    expect(reported).toHaveBeenCalledTimes(1)
    root.remove()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a portable cut that finishes after destroy reports nothing', async () => {
  let finish!: () => void
  let entered!: () => void
  const writing = new Promise<void>((resolve) => {
    entered = resolve
  })
  const { editor, root, errors } = await mount(
    {
      clipboard: () => {
        entered()
        return new Promise<void>((resolve) => {
          finish = resolve
        })
      },
    },
    {
      images: {
        presentation: () => undefined,
        importImage: async () => ({ reference: 'opaque' }),
        exportImage: async () => ({
          bytes: new Uint8Array([1]),
          mimeType: 'image/png',
        }),
      },
    },
  )
  editor.loadDocument({
    ...input,
    generation: 2,
    text: '![photo](opaque)\n',
  })
  const view = ctxOf(editor).get(editorViewCtx)
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
  const event = new Event('cut', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { setData() {} } })
  view.dom.dispatchEvent(event)
  await writing
  await editor.destroy()
  finish()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(errors).toEqual([])
  root.remove()
})
