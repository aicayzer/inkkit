import { expect, test, vi } from 'vitest'
import {
  InkKitEditor,
  type FileAdapter,
  type FileContext,
  type FilePresentation,
  type FileReference,
  type ImageAdapter,
} from '../src/index'
import {
  FileResolution,
  resolveFile,
  withFileSignal,
  type FileViewRuntime,
} from '../src/files'
import { defaultLabels } from '../src/labels'

const reference: FileReference = {
  raw: '![Authored|120](opaque)',
  reference: 'opaque',
  kind: 'path',
  target: 'opaque',
}
const context = () => ({
  documentId: 'files',
  generation: 1,
  operationId: 'resolve',
  signal: new AbortController().signal,
})
const image: FilePresentation = {
  kind: 'image',
  url: 'blob:fixture-image',
  mimeType: 'image/png',
}
const source = {
  documentId: 'files',
  generation: 1,
  format: 'md' as const,
  text: '![Authored|120](opaque)\n',
}

function controlled() {
  const requests: {
    reference: FileReference
    context: FileContext
    resolve(value: FilePresentation): void
  }[] = []
  let epoch = 0
  let active = true
  const adapter: FileAdapter = {
    resolve: (reference, context) =>
      new Promise((resolve) => requests.push({ reference, context, resolve })),
  }
  const runtime: FileViewRuntime = {
    adapter,
    capture: () => {
      const captured = epoch
      return {
        context: {
          documentId: 'files',
          generation: 1,
          operationId: String(requests.length),
        },
        isCurrent: () => epoch === captured,
      }
    },
    active: () => active,
    labels: defaultLabels,
  }
  return {
    requests,
    runtime,
    advance: () => {
      epoch += 1
    },
    setActive: (value: boolean) => {
      active = value
    },
  }
}

test('resolution retries abort old requests and reject late reference/document results', async () => {
  const fixture = controlled()
  const resolver = new FileResolution(fixture.runtime, () => {})
  resolver.update(reference)
  resolver.retry()
  expect(fixture.requests[0]!.context.signal.aborted).toBe(true)
  fixture.requests[0]!.resolve(image)
  await Promise.resolve()
  expect(resolver.state.status).toBe('loading')
  resolver.update({
    raw: '![[other#page=2]]',
    reference: 'other#page=2',
    kind: 'wiki',
    target: 'other',
    fragment: 'page=2',
  })
  expect(fixture.requests[1]!.context.signal.aborted).toBe(true)
  fixture.requests[1]!.resolve(image)
  fixture.advance()
  fixture.requests[2]!.resolve(image)
  await vi.waitFor(() => expect(resolver.state.status).toBe('loading'))
  resolver.update({
    raw: '![[other#page=2]]',
    reference: 'other#page=2',
    kind: 'wiki',
    target: 'other',
    fragment: 'page=2',
  })
  expect(fixture.requests).toHaveLength(4)
  fixture.requests[3]!.resolve({ kind: 'file', label: 'Current file' })
  await vi.waitFor(() =>
    expect(resolver.state).toEqual({
      status: 'resolved',
      presentation: { kind: 'file', label: 'Current file' },
    }),
  )
  resolver.destroy()
  expect(fixture.requests[3]!.context.signal.aborted).toBe(true)
})

test('presentation changes do not resolve the same bytes again and inactive views cannot restart', async () => {
  const fixture = controlled()
  const resolver = new FileResolution(fixture.runtime, () => {})
  resolver.update({ ...reference, width: 120 })
  fixture.requests[0]!.resolve(image)
  await vi.waitFor(() => expect(resolver.state.status).toBe('resolved'))
  resolver.update({ ...reference, width: 240, label: 'Updated label' })
  expect(fixture.requests).toHaveLength(1)
  fixture.setActive(false)
  resolver.cancel()
  resolver.retry()
  expect(fixture.requests).toHaveLength(1)
  expect(fixture.requests[0]!.context.signal.aborted).toBe(true)
  fixture.setActive(true)
  resolver.update(reference)
  expect(fixture.requests).toHaveLength(2)
  resolver.destroy()
  fixture.requests[1]!.resolve(image)
  await Promise.resolve()
  expect(resolver.state.status).toBe('idle')
})

test.each([
  { kind: 'image', url: 'javascript:alert(1)' },
  { kind: 'pdf', url: 'data:text/html,<script>bad()</script>' },
  { kind: 'audio', url: 'blob:fixture', mimeType: 'text/html' },
  { kind: 'pdf', url: 'blob:fixture', mimeType: 'application/pdfhtml' },
  { kind: 'image', url: '' },
  { kind: 'unsupported' },
])(
  'unusable adapter presentations reject without loading %j',
  async (presentation) => {
    await expect(
      resolveFile(
        { resolve: async () => presentation as FilePresentation },
        reference,
        context(),
      ),
    ).rejects.toThrow()
  },
)

test('aborted exports reject late adapter results without guessing presentation kind', async () => {
  let complete!: (value: FilePresentation) => void
  const controller = new AbortController()
  const result = resolveFile(
    {
      resolve: () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    },
    reference,
    { ...context(), signal: controller.signal },
  )
  controller.abort()
  complete(image)
  await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  const missing = { kind: 'missing' as const, label: 'Lost document' }
  expect(
    await resolveFile({ resolve: async () => missing }, reference, context()),
  ).toEqual(missing)
})

test('cancellation settles promptly even when a host ignores abort or later rejects', async () => {
  let lateFailure!: (error: Error) => void
  const controller = new AbortController()
  const operation = withFileSignal(
    new Promise((_, reject) => {
      lateFailure = reject
    }),
    controller.signal,
  )
  const rejection = expect(operation).rejects.toMatchObject({
    name: 'AbortError',
  })
  controller.abort()
  await rejection
  lateFailure(new Error('Late host failure'))
  await Promise.resolve()
})

async function mounted(
  files: FileAdapter | undefined,
  body: (editor: InkKitEditor, root: HTMLElement) => Promise<void>,
  options: {
    text?: string
    images?: ImageAdapter
    error?: (error: Error) => void
  } = {},
) {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await InkKitEditor.mount(
    root,
    {
      changed() {},
      copy() {},
      openLink() {},
      error: options.error,
    },
    { files, images: options.images },
  )
  try {
    editor.loadDocument({ ...source, text: options.text ?? source.text })
    await body(editor, root)
  } finally {
    await editor.destroy()
    root.remove()
  }
}

test('a picture that loads is drawn bare, named by hover help, with Open on the context menu', async () => {
  const open = vi.fn()
  const contextMenu = vi.fn()
  await mounted(
    { resolve: async () => image, open, contextMenu },
    async (_, root) => {
      await vi.waitFor(() =>
        expect(root.querySelector('.inkkit-image img')).not.toBeNull(),
      )
      const card = root.querySelector<HTMLElement>('.inkkit-image.inkkit-file')!
      // No caption row, no name text, no Open button: only the picture and its grip.
      expect(card.querySelector('.inkkit-file-footer')).toBeNull()
      expect(card.querySelector('.inkkit-file-label')).toBeNull()
      expect(card.querySelector('button')).toBeNull()
      expect(card.textContent).toBe('')
      expect(card.querySelector('.inkkit-image-preview img')).not.toBeNull()
      expect(card.querySelector(':scope > .inkkit-image-handle')).not.toBeNull()
      // The name is the hover help and the group's accessible name.
      expect(card.getAttribute('title')).toBe('Authored')
      expect(card.getAttribute('role')).toBe('group')
      expect(card.getAttribute('aria-label')).toBe('Authored')
      expect(card.dataset.inkkitFileState).toBe('resolved')
      expect(open).not.toHaveBeenCalled()
      card.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 3,
          clientY: 5,
        }),
      )
      expect(contextMenu).toHaveBeenCalledWith(
        expect.objectContaining(reference),
        { clientX: 3, clientY: 5 },
        expect.anything(),
      )
    },
  )
})

test('a picture that fails to load falls back to a card with its name and Open', async () => {
  const open = vi.fn()
  await mounted({ resolve: async () => image, open }, async (_, root) => {
    await vi.waitFor(() =>
      expect(root.querySelector('.inkkit-image img')).not.toBeNull(),
    )
    root.querySelector('.inkkit-image img')!.dispatchEvent(new Event('error'))
    await vi.waitFor(() =>
      expect(
        root
          .querySelector('.inkkit-file')
          ?.getAttribute('data-inkkit-file-state'),
      ).toBe('error'),
    )
    const card = root.querySelector<HTMLElement>('.inkkit-file')!
    expect(card.hasAttribute('title')).toBe(false)
    expect(card.querySelector('img')).toBeNull()
    expect(card.querySelector('.inkkit-file-label')?.textContent).toBe(
      'Authored',
    )
    card.querySelector<HTMLButtonElement>('.inkkit-file-open')!.click()
    expect(open).toHaveBeenCalledTimes(1)
  })
})

test('Open on a file card is an icon button with no words, apart from the name', async () => {
  const open = vi.fn()
  await mounted(
    { resolve: async () => ({ kind: 'file', label: 'Report.zip' }), open },
    async (_, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const buttons = root.querySelectorAll('.inkkit-file button')
      expect(buttons).toHaveLength(1)
      const button = buttons[0] as HTMLButtonElement
      expect(button.closest('.inkkit-file-actions')).not.toBeNull()
      expect(button.getAttribute('aria-label')).toBe('Open Report.zip')
      expect(button.title).toBe('Open Report.zip')
      expect(button.textContent).toBe('')
      expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
        'true',
      )
      // The name is text beside the actions, not a control.
      expect(
        root.querySelector('.inkkit-file-label')!.closest('button'),
      ).toBeNull()
      root
        .querySelector('.inkkit-file-label')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(open).not.toHaveBeenCalled()
      button.click()
      expect(open).toHaveBeenCalledTimes(1)
    },
  )
})

const cornerIcon =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E'

test("host actions sit in the corner before Open and run with the card's file, also read-only", async () => {
  const open = vi.fn()
  const run = vi.fn()
  await mounted(
    {
      resolve: async () =>
        fileCard({
          label: 'Quotes.pdf',
          actions: [{ label: 'Quick Look Quotes.pdf', icon: cornerIcon, run }],
        }),
      open,
    },
    async (editor, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const buttons = [
        ...root.querySelectorAll<HTMLButtonElement>(
          '.inkkit-file-actions button',
        ),
      ]
      expect(
        buttons.map((button) => button.getAttribute('aria-label')),
      ).toEqual(['Quick Look Quotes.pdf', 'Open Quotes.pdf'])
      expect(buttons.map((button) => button.title)).toEqual([
        'Quick Look Quotes.pdf',
        'Open Quotes.pdf',
      ])
      expect(buttons.map((button) => button.textContent)).toEqual(['', ''])
      const picture = buttons[0]!.querySelector<HTMLElement>(
        '.inkkit-file-icon-image',
      )!
      expect(picture.getAttribute('aria-hidden')).toBe('true')
      expect(
        picture.style.getPropertyValue('--_inkkit-file-action-icon'),
      ).toContain('data:image/svg+xml')
      const before = editor.snapshot()
      editor.setEditable(false)
      buttons[0]!.click()
      expect(run).toHaveBeenCalledTimes(1)
      expect(run.mock.calls[0]![0]).toMatchObject({
        target: 'opaque',
        kind: 'path',
      })
      expect(run.mock.calls[0]![1]).toMatchObject({ documentId: 'files' })
      expect(open).not.toHaveBeenCalled()
      buttons[1]!.click()
      expect(open).toHaveBeenCalledTimes(1)
      expect(editor.snapshot()).toEqual(before)
    },
  )
})

test('a card shows host actions without an Open adapter, and none by default', async () => {
  const run = vi.fn()
  await mounted(
    {
      resolve: async () =>
        fileCard({ actions: [{ label: 'Preview', icon: cornerIcon, run }] }),
    },
    async (_, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const buttons = root.querySelectorAll('.inkkit-file-actions button')
      expect(buttons).toHaveLength(1)
      expect(root.querySelector('.inkkit-file-open')).toBeNull()
    },
  )
  await mounted({ resolve: async () => fileCard({}) }, async (_, root) => {
    await vi.waitFor(() =>
      expect(
        root.querySelector('[data-inkkit-file-state="resolved"]'),
      ).not.toBeNull(),
    )
    expect(root.querySelector('.inkkit-file-actions')).toBeNull()
  })
})

test('a host action that throws is reported and changes nothing', async () => {
  const error = vi.fn()
  await mounted(
    {
      resolve: async () =>
        fileCard({
          actions: [
            {
              label: 'Preview',
              icon: cornerIcon,
              run() {
                throw new Error('Host preview failed')
              },
            },
          ],
        }),
    },
    async (editor, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const before = editor.snapshot()
      root
        .querySelector<HTMLButtonElement>('.inkkit-file-actions button')!
        .click()
      expect(error.mock.calls.map(([failure]) => failure.message)).toEqual([
        'Host preview failed',
      ])
      expect(editor.snapshot()).toEqual(before)
    },
    { error },
  )
})

test.each([
  [
    'an icon that loads from the network',
    { label: 'A', icon: 'https://example.test/a.svg' },
  ],
  ['an icon that runs script', { label: 'A', icon: 'javascript:alert(1)' }],
  ['an icon that is not an image', { label: 'A', icon: 'data:text/html,hi' }],
  ['an icon that is missing', { label: 'A' }],
  ['a label that is blank', { label: '  ', icon: cornerIcon }],
  ['a label that is missing', { icon: cornerIcon }],
])('a file card action with %s is refused', async (_, action) => {
  const error = vi.fn()
  await mounted(
    {
      resolve: async () =>
        fileCard({
          actions: [{ run() {}, ...action }] as never,
        }),
      open() {},
    },
    async (_, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="failed"]'),
        ).not.toBeNull(),
      )
      expect(root.querySelector('.inkkit-file-icon-image')).toBeNull()
      expect(error).toHaveBeenCalledTimes(1)
    },
    { error },
  )
})

test('a file card action without a run function, or on a card that opens as a whole, or on a placeholder, is refused', async () => {
  const action = { label: 'A', icon: cornerIcon, run() {} }
  const adapter = (presentation: object): FileAdapter => ({
    resolve: async () => presentation as FilePresentation,
  })
  await expect(
    resolveFile(
      adapter(
        fileCard({ actions: [{ label: 'A', icon: cornerIcon }] as never }),
      ),
      reference,
      context(),
    ),
  ).rejects.toThrow('needs a run function')
  await expect(
    resolveFile(
      adapter(fileCard({ activation: 'card', actions: [action] })),
      reference,
      context(),
    ),
  ).rejects.toThrow('opens as a whole')
  await expect(
    resolveFile(
      adapter(fileCard({ appearance: 'placeholder', actions: [action] })),
      reference,
      context(),
    ),
  ).rejects.toThrow('placeholder')
  await expect(
    resolveFile(
      adapter(fileCard({ actions: 'Quick Look' as never })),
      reference,
      context(),
    ),
  ).rejects.toThrow('must be a list')
})

test.each(['image', 'audio', 'video', 'pdf', 'file'] as const)(
  'controlled %s view retains source and routes host actions in read-only',
  async (kind) => {
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {})
    const load = vi
      .spyOn(HTMLMediaElement.prototype, 'load')
      .mockImplementation(() => {})
    const open = vi.fn()
    const contextMenu = vi.fn()
    try {
      await mounted(
        {
          resolve: async () =>
            kind === 'file'
              ? { kind, label: 'Useful name' }
              : { kind, url: `blob:fixture-${kind}`, label: 'Useful name' },
          open,
          contextMenu,
        },
        async (editor, root) => {
          await vi.waitFor(() =>
            expect(
              root
                .querySelector('[data-inkkit-file-kind]')
                ?.getAttribute('data-inkkit-file-kind'),
            ).toBe(kind),
          )
          expect(editor.snapshot().text).toBe(source.text)
          const media = root.querySelector(
            'audio,video',
          ) as HTMLMediaElement | null
          if (media) {
            expect(media.controls).toBe(true)
            expect(media.autoplay).toBe(false)
            expect(media.preload).toBe('metadata')
            editor.insertText('Before ', 1)
            expect(root.querySelector('audio,video')).toBe(media)
          }
          const snapshot = editor.snapshot()
          if (kind === 'pdf') {
            expect(root.querySelector('iframe')?.getAttribute('sandbox')).toBe(
              '',
            )
            const fallback = root.querySelector('.inkkit-file-label')!
            expect(fallback.textContent).toBe('Useful name')
            expect(
              root.querySelector('.inkkit-file-open')?.getAttribute('title'),
            ).toBe('Open Useful name')
            expect(root.querySelector('[role="status"]')?.textContent).toBe(
              'Open to view this PDF',
            )
            expect(fallback.closest('iframe')).toBeNull()
          }
          editor.setEditable(false)
          const openButton = [...root.querySelectorAll('button')].find(
            (button) =>
              button.getAttribute('aria-label')?.startsWith('Open ') ?? false,
          )
          // A picture has no Open button; the host opens it from its context menu.
          if (kind === 'image') expect(openButton).toBeUndefined()
          else {
            openButton!.click()
            expect(open).toHaveBeenCalledWith(
              expect.objectContaining(reference),
              expect.objectContaining({ documentId: 'files', generation: 1 }),
            )
          }
          root.querySelector('.inkkit-file')!.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              clientX: 12,
              clientY: 34,
            }),
          )
          expect(contextMenu).toHaveBeenCalledWith(
            expect.objectContaining(reference),
            { clientX: 12, clientY: 34 },
            expect.anything(),
          )
          expect(editor.snapshot()).toEqual(snapshot)
          if (media) expect(pause).not.toHaveBeenCalled()
          editor.setEditingMode('source')
          if (media) {
            expect(pause).toHaveBeenCalled()
            expect(media.hasAttribute('src')).toBe(false)
          }
          expect(
            root.querySelector(
              '.inkkit-file audio, .inkkit-file video, .inkkit-file iframe',
            ),
          ).toBeNull()
          editor.setEditingMode('formatted')
          await vi.waitFor(() =>
            expect(
              root
                .querySelector('.inkkit-file')
                ?.getAttribute('data-inkkit-file-state'),
            ).toBe('resolved'),
          )
          expect(editor.snapshot()).toEqual(snapshot)
        },
      )
    } finally {
      pause.mockRestore()
      load.mockRestore()
    }
  },
)

test('host action failures are reported without escaping the view or changing source', async () => {
  const error = vi.fn()
  await mounted(
    {
      resolve: async () => ({ kind: 'file', label: 'Useful name' }),
      open() {
        throw new Error('Host opening failed')
      },
      contextMenu() {
        throw 'Host menu failed'
      },
    },
    async (editor, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const before = editor.snapshot()
      editor.setEditable(false)
      root.querySelector<HTMLButtonElement>('.inkkit-file-open')!.click()
      root
        .querySelector('.inkkit-file')!
        .dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
        )
      expect(error.mock.calls.map(([failure]) => failure.message)).toEqual([
        'Host opening failed',
        'Host menu failed',
      ])
      expect(editor.snapshot()).toEqual(before)
    },
    { error },
  )
})

test('new and undo-restored folded embeds abort held resolution after attaching to the document', async () => {
  const requests: {
    context: FileContext
    complete(value: FilePresentation): void
  }[] = []
  const folded = '> [!NOTE]- Hidden\n> ![[Hidden]]\n'
  await mounted(
    {
      resolve: (_reference, context) =>
        new Promise((complete) => requests.push({ context, complete })),
    },
    async (editor, root) => {
      editor.replaceSource(folded)
      expect(requests).toHaveLength(1)
      await vi.waitFor(() =>
        expect(requests[0]!.context.signal.aborted).toBe(true),
      )
      expect(root.querySelector('[data-inkkit-folded="true"]')).not.toBeNull()
      expect(editor.snapshot().text).toBe(folded)
      editor.replaceSource('Visible text\n')
      expect(editor.undo()).toBe(true)
      expect(editor.snapshot().text).toBe(folded)
      expect(requests).toHaveLength(2)
      await vi.waitFor(() =>
        expect(requests[1]!.context.signal.aborted).toBe(true),
      )
      for (const request of requests)
        request.complete({ kind: 'audio', url: 'blob:stale-hidden-audio' })
      await Promise.resolve()
      expect(root.querySelector('audio')).toBeNull()
      expect(editor.snapshot().text).toBe(folded)
      expect(editor.undo()).toBe(true)
      expect(editor.snapshot().text).toBe('Visible text\n')
    },
    { text: 'Visible text\n' },
  )
})

test('missing, failed and undecodable files provide retry without changing authored source', async () => {
  let attempts = 0
  await mounted(
    {
      resolve: async () => {
        attempts += 1
        if (attempts === 1) return { kind: 'missing', label: 'Missing name' }
        if (attempts === 2) throw Error('Storage unavailable')
        return image
      },
    },
    async (editor, root) => {
      const retry = () =>
        [...root.querySelectorAll('button')]
          .find((button) => button.textContent === 'Retry')!
          .click()
      await vi.waitFor(() =>
        expect(root.textContent).toContain('File unavailable'),
      )
      const before = editor.snapshot()
      retry()
      await vi.waitFor(() =>
        expect(root.textContent).toContain('File could not be loaded'),
      )
      retry()
      await vi.waitFor(() =>
        expect(root.querySelector('.inkkit-image img')).not.toBeNull(),
      )
      root.querySelector('.inkkit-image img')!.dispatchEvent(new Event('error'))
      expect(root.textContent).toContain('Preview unavailable')
      expect(root.querySelector('.inkkit-image img')).toBeNull()
      expect(editor.snapshot()).toEqual(before)
    },
  )
})

test("an error presentation's card shows the adapter's message", async () => {
  await mounted(
    { resolve: async () => ({ kind: 'error', message: 'Server offline' }) },
    async (_editor, root) => {
      await vi.waitFor(() =>
        expect(root.querySelector('[role="status"]')?.textContent).toBe(
          'Server offline',
        ),
      )
    },
  )
})

test('unchanged resolved images survive source typing and mode switches without another request or DOM rebuild', async () => {
  const resolve = vi.fn(async () => image)
  await mounted({ resolve }, async (editor, root) => {
    await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull())
    const original = root.querySelector('img')
    const before = editor.snapshot().text
    editor.setEditingMode('source')
    const textarea = root.querySelector('textarea')!
    for (const suffix of ['\nA', '\nAB', '\nABC']) {
      textarea.value = before + suffix
      textarea.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertText',
          data: suffix.at(-1),
        }),
      )
      expect(root.querySelector('img')).toBe(original)
    }
    editor.setEditingMode('formatted')
    await Promise.resolve()
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(root.querySelector('img')?.getAttribute('src')).toBe(image.url)
    expect(editor.snapshot().text).toBe(before + '\nABC')
    editor.setEditingMode('source')
    editor.setEditingMode('formatted')
    expect(resolve).toHaveBeenCalledTimes(1)
  })
})

test('changed source references and explicit hidden refreshes invalidate retained answers', async () => {
  const resolve = vi.fn(async () => image)
  await mounted({ resolve }, async (editor, root) => {
    await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull())
    editor.setEditingMode('source')
    const textarea = root.querySelector('textarea')!
    textarea.value = '![Changed](other)\r\n'
    textarea.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertText' }),
    )
    expect(resolve).toHaveBeenCalledTimes(1)
    editor.setEditingMode('formatted')
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull())
    editor.setEditingMode('source')
    editor.refreshReferences(['other'])
    expect(resolve).toHaveBeenCalledTimes(2)
    editor.setEditingMode('formatted')
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(3))
    editor.reloadDocument({
      ...source,
      text: '![Changed](other)\r\n',
      generation: 2,
    })
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(4))
    expect(editor.snapshot().text).toBe('![Changed](other)\r\n')
  })
})

test('removing the final view releases its cached presentation and a later insertion resolves afresh', async () => {
  const requests: FileContext[] = []
  await mounted(
    {
      resolve: async (_, context) => {
        requests.push(context)
        return image
      },
    },
    async (editor, root) => {
      await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull())
      editor.replaceSource('No image\n')
      await vi.waitFor(() => expect(requests[0]!.signal.aborted).toBe(true))
      editor.replaceSource(source.text)
      await vi.waitFor(() => expect(requests).toHaveLength(2))
    },
  )
  expect(requests[1]!.signal.aborted).toBe(true)
})

test('reload and source mode abort held requests; late results cannot populate the new view', async () => {
  const requests: {
    context: FileContext
    complete(value: FilePresentation): void
  }[] = []
  await mounted(
    {
      resolve: (_reference, context) =>
        new Promise((complete) => requests.push({ context, complete })),
    },
    async (editor, root) => {
      expect(requests).toHaveLength(1)
      editor.reloadDocument({ ...source, generation: 2 })
      expect(requests[0]!.context.signal.aborted).toBe(true)
      expect(requests).toHaveLength(2)
      requests[0]!.complete(image)
      await Promise.resolve()
      expect(root.querySelector('.inkkit-image img')).toBeNull()
      editor.setEditingMode('source')
      expect(requests[1]!.context.signal.aborted).toBe(true)
      requests[1]!.complete(image)
      editor.setEditingMode('formatted')
      expect(requests).toHaveLength(3)
      requests[2]!.complete(image)
      await vi.waitFor(() =>
        expect(root.querySelector('.inkkit-image img')).not.toBeNull(),
      )
      expect(editor.snapshot().text).toBe(source.text)
    },
  )
})

test('disabled files retain legacy ImageAdapter presentation without a file-resolution pipeline', async () => {
  const images: ImageAdapter = {
    presentation: () => ({ url: 'private://legacy/image' }),
    importImage: async () => ({ reference: 'legacy' }),
    exportImage: async () => ({
      bytes: new Uint8Array([1]),
      mimeType: 'image/png',
    }),
  }
  await mounted(
    undefined,
    async (editor, root) => {
      expect(root.querySelector('.inkkit-image img')?.getAttribute('src')).toBe(
        'private://legacy/image',
      )
      expect(root.querySelector('.inkkit-file')).toBeNull()
      expect(editor.snapshot().text).toBe(source.text)
    },
    { images },
  )
})

test('folded callouts stop media resources and reopen without changing source', async () => {
  const pause = vi
    .spyOn(HTMLMediaElement.prototype, 'pause')
    .mockImplementation(() => {})
  const load = vi
    .spyOn(HTMLMediaElement.prototype, 'load')
    .mockImplementation(() => {})
  try {
    await mounted(
      { resolve: async () => ({ kind: 'audio', url: 'blob:fixture-audio' }) },
      async (editor, root) => {
        await vi.waitFor(() =>
          expect(root.querySelector('audio')).not.toBeNull(),
        )
        const before = editor.snapshot()
        const media = root.querySelector('audio')!
        const toggle = root.querySelector<HTMLButtonElement>(
          '[data-inkkit-callout-toggle]',
        )!
        toggle.click()
        expect(pause).toHaveBeenCalled()
        expect(media.hasAttribute('src')).toBe(false)
        expect(root.querySelector('audio')).toBeNull()
        expect(editor.snapshot()).toEqual(before)
        toggle.click()
        await vi.waitFor(() =>
          expect(root.querySelector('audio')).not.toBeNull(),
        )
        expect(editor.snapshot()).toEqual(before)
      },
      { text: '> [!NOTE]+ Media\n> ![Audio](opaque)\n' },
    )
  } finally {
    pause.mockRestore()
    load.mockRestore()
  }
})

test('legacy resize obeys pending-import and composition guards through gesture completion', async () => {
  let complete!: (value: { reference: string }) => void
  const images: ImageAdapter = {
    presentation: () => ({ url: 'private://legacy/image' }),
    importImage: () =>
      new Promise((resolve) => {
        complete = resolve
      }),
    exportImage: async () => ({
      bytes: new Uint8Array([1]),
      mimeType: 'image/png',
    }),
  }
  await mounted(
    undefined,
    async (editor, root) => {
      const before = editor.snapshot()
      const surface = root.querySelector('.ProseMirror')!
      Object.defineProperty(surface, 'clientWidth', { value: 500 })
      const begin = () => {
        const image = root.querySelector<HTMLImageElement>('.inkkit-image img')!
        image.getBoundingClientRect = () => new DOMRect(0, 0, 120, 80)
        const handle = root.querySelector('.inkkit-image-handle')!
        handle.dispatchEvent(
          new MouseEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            clientX: 100,
          }),
        )
        handle.dispatchEvent(new MouseEvent('pointermove', { clientX: 160 }))
        return handle
      }
      const pending = editor.paste({
        text: '',
        images: [{ bytes: new Uint8Array([1]), mimeType: 'image/png' }],
      })
      const rejection = expect(pending).rejects.toMatchObject({
        code: 'stale-document',
      })
      begin().dispatchEvent(new MouseEvent('pointerup', { clientX: 160 }))
      expect(
        root.querySelector<HTMLImageElement>('.inkkit-image img')!.style.width,
      ).toBe('120px')
      editor.setEditable(false)
      editor.setEditable(true)
      complete({ reference: 'late-import' })
      await rejection
      expect(editor.snapshot()).toEqual(before)
      surface.dispatchEvent(
        new CompositionEvent('compositionstart', { bubbles: true }),
      )
      begin().dispatchEvent(new MouseEvent('pointerup', { clientX: 160 }))
      surface.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true }),
      )
      expect(editor.snapshot()).toEqual(before)
      const handle = begin()
      expect(
        root.querySelector<HTMLImageElement>('.inkkit-image img')!.style.width,
      ).toBe('180px')
      surface.dispatchEvent(
        new CompositionEvent('compositionstart', { bubbles: true }),
      )
      handle.dispatchEvent(new MouseEvent('pointerup', { clientX: 160 }))
      surface.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true }),
      )
      expect(
        root.querySelector<HTMLImageElement>('.inkkit-image img')!.style.width,
      ).toBe('120px')
      expect(editor.snapshot()).toEqual(before)
      expect(editor.undo()).toBe(false)
    },
    { images },
  )
})

test.each([
  '![Photo|120](opaque#fragment)\n',
  '![[Photo#fragment|120]]\n',
  '![[file\\|400]]\n',
])(
  'resize is isolated from typing and cancellation is non-mutating: %s',
  async (text) => {
    await mounted(
      { resolve: async () => image },
      async (editor, root) => {
        await vi.waitFor(() =>
          expect(root.querySelector('.inkkit-image img')).not.toBeNull(),
        )
        const original = editor.snapshot().text
        editor.insertText('Before ', 1)
        const typed = editor.snapshot().text
        const resize = (finish: 'pointerup' | 'pointercancel') => {
          const image = root.querySelector('.inkkit-image img')!
          image.getBoundingClientRect = () => new DOMRect(0, 0, 120, 80)
          Object.defineProperty(
            root.querySelector('.ProseMirror')!,
            'clientWidth',
            { value: 500, configurable: true },
          )
          const handle = root.querySelector('.inkkit-image-handle')!
          handle.dispatchEvent(
            new MouseEvent('pointerdown', {
              clientX: 100,
              bubbles: true,
              cancelable: true,
            }),
          )
          handle.dispatchEvent(new MouseEvent('pointermove', { clientX: 160 }))
          handle.dispatchEvent(new MouseEvent(finish, { clientX: 160 }))
        }
        resize('pointercancel')
        expect(editor.snapshot().text).toBe(typed)
        resize('pointerup')
        expect(editor.snapshot().text).toContain('|180')
        if (text.includes('#'))
          expect(editor.snapshot().text).toContain('#fragment')
        expect(editor.undo()).toBe(true)
        expect(editor.snapshot().text).toBe(typed)
        expect(editor.undo()).toBe(true)
        expect(editor.snapshot().text).toBe(original)
      },
      { text },
    )
  },
)

const fileCard = (
  extra: Partial<Extract<FilePresentation, { kind: 'file' }>>,
) => ({ kind: 'file', label: 'Picture', ...extra }) satisfies FilePresentation

test('a file card without layout or activation keeps its arrow button and shrink-wrapped width', async () => {
  const open = vi.fn()
  await mounted(
    { resolve: async () => fileCard({}), open },
    async (_, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const card = root.querySelector<HTMLElement>('.inkkit-file')!
      expect(card.getAttribute('role')).toBe('group')
      expect(card.hasAttribute('tabindex')).toBe(false)
      expect(card.dataset.inkkitFileLayout).toBeUndefined()
      expect(card.dataset.inkkitFileActivation).toBeUndefined()
      card.click()
      card.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
      expect(open).not.toHaveBeenCalled()
      root.querySelector<HTMLButtonElement>('.inkkit-file-open')!.click()
      expect(open).toHaveBeenCalledTimes(1)
    },
  )
})

test('layout fill marks the card to take the column width', async () => {
  await mounted(
    { resolve: async () => fileCard({ layout: 'fill' }) },
    async (_, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      expect(
        root.querySelector<HTMLElement>('.inkkit-file')!.dataset
          .inkkitFileLayout,
      ).toBe('fill')
    },
  )
})

test('activation card makes the whole card the one open control, also read-only', async () => {
  const open = vi.fn()
  await mounted(
    { resolve: async () => fileCard({ activation: 'card' }), open },
    async (editor, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const card = root.querySelector<HTMLElement>('.inkkit-file')!
      expect(card.getAttribute('role')).toBe('button')
      expect(card.getAttribute('aria-label')).toBe('Open Picture')
      expect(card.tabIndex).toBe(0)
      expect(root.querySelector('.inkkit-file-open')).toBeNull()
      expect(root.querySelectorAll('button')).toHaveLength(0)
      editor.setEditable(false)
      card.click()
      expect(open).toHaveBeenCalledTimes(1)
      for (const key of ['Enter', ' ']) {
        const event = new KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
        })
        card.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(true)
      }
      card.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true }),
      )
      expect(open).toHaveBeenCalledTimes(3)
      expect(open).toHaveBeenCalledWith(
        expect.objectContaining(reference),
        expect.objectContaining({ documentId: 'files' }),
      )
      expect(editor.snapshot().text).toBe(source.text)
    },
  )
})

test('activation card without an open function stays a plain group', async () => {
  await mounted(
    { resolve: async () => fileCard({ activation: 'card' }) },
    async (_, root) => {
      await vi.waitFor(() =>
        expect(
          root.querySelector('[data-inkkit-file-state="resolved"]'),
        ).not.toBeNull(),
      )
      const card = root.querySelector<HTMLElement>('.inkkit-file')!
      expect(card.getAttribute('role')).toBe('group')
      expect(card.hasAttribute('tabindex')).toBe(false)
    },
  )
})

test('an unknown layout or activation value is an invalid presentation', async () => {
  for (const extra of [{ layout: 'wide' }, { activation: 'row' }])
    await expect(
      resolveFile(
        { resolve: async () => ({ kind: 'file', ...extra }) as never },
        reference,
        context(),
      ),
    ).rejects.toThrow(TypeError)
})

const placeholder = (
  extra: Partial<Extract<FilePresentation, { kind: 'file' }>> = {},
) =>
  fileCard({
    appearance: 'placeholder',
    action: 'Load',
    ...extra,
  })
const ready = (root: HTMLElement) =>
  vi.waitFor(() =>
    expect(
      root.querySelector('[data-inkkit-file-state="resolved"]'),
    ).not.toBeNull(),
  )

test('a placeholder draws a symbol, the label and a button with the host text, and is not itself a control', async () => {
  const open = vi.fn()
  await mounted(
    { resolve: async () => placeholder(), open },
    async (editor, root) => {
      await ready(root)
      const line = root.querySelector<HTMLElement>('.inkkit-file')!
      expect(line.dataset.inkkitFileAppearance).toBe('placeholder')
      expect(line.getAttribute('role')).toBe('group')
      expect(line.hasAttribute('tabindex')).toBe(false)
      expect(line.dataset.inkkitFileActivation).toBeUndefined()
      expect(line.querySelector('.inkkit-file-label')!.textContent).toBe(
        'Picture',
      )
      const symbol = line.querySelector('svg')!
      expect(symbol.getAttribute('aria-hidden')).toBe('true')
      expect(line.querySelector('.inkkit-file-open')).toBeNull()
      const buttons = line.querySelectorAll('button')
      expect(buttons).toHaveLength(1)
      expect(buttons[0]!.textContent).toBe('Load')
      expect(buttons[0]!.getAttribute('aria-label')).toBe('Load Picture')
      // Neither the line nor its label opens the file.
      line.click()
      line.querySelector<HTMLElement>('.inkkit-file-label')!.click()
      expect(open).not.toHaveBeenCalled()
      buttons[0]!.click()
      expect(open).toHaveBeenCalledTimes(1)
      expect(open).toHaveBeenCalledWith(
        expect.objectContaining(reference),
        expect.objectContaining({ documentId: 'files' }),
      )
      expect(editor.snapshot().text).toBe(source.text)
    },
  )
})

test('a placeholder button also works in a read-only editor', async () => {
  const open = vi.fn()
  await mounted(
    { resolve: async () => placeholder(), open },
    async (editor, root) => {
      await ready(root)
      editor.setEditable(false)
      root.querySelector<HTMLButtonElement>('.inkkit-file-action')!.click()
      expect(open).toHaveBeenCalledTimes(1)
    },
  )
})

test('a placeholder has the file symbol on request and the image symbol otherwise', async () => {
  const shapes: string[] = []
  for (const symbol of [undefined, 'file', 'image'] as const)
    await mounted(
      { resolve: async () => placeholder({ symbol }), open() {} },
      async (_, root) => {
        await ready(root)
        shapes.push(root.querySelector('.inkkit-file-symbol')!.innerHTML)
      },
    )
  expect(shapes[0]).toBe(shapes[2])
  expect(shapes[1]).not.toBe(shapes[0])
})

test('a placeholder without an action, or without an open function, has no button', async () => {
  await mounted(
    { resolve: async () => placeholder({ action: undefined }), open() {} },
    async (_, root) => {
      await ready(root)
      const line = root.querySelector<HTMLElement>('.inkkit-file')!
      expect(line.dataset.inkkitFileAppearance).toBe('placeholder')
      expect(line.querySelector('.inkkit-file-label')!.textContent).toBe(
        'Picture',
      )
      expect(line.querySelectorAll('button')).toHaveLength(0)
    },
  )
  await mounted({ resolve: async () => placeholder() }, async (_, root) => {
    await ready(root)
    expect(root.querySelectorAll('button')).toHaveLength(0)
    expect(root.querySelector('.inkkit-file-label')!.textContent).toBe(
      'Picture',
    )
  })
})

test('activation does not apply to a placeholder', async () => {
  const open = vi.fn()
  await mounted(
    {
      resolve: async () => placeholder({ layout: 'fill', activation: 'card' }),
      open,
    },
    async (_, root) => {
      await ready(root)
      const line = root.querySelector<HTMLElement>('.inkkit-file')!
      expect(line.getAttribute('role')).toBe('group')
      expect(line.hasAttribute('tabindex')).toBe(false)
      expect(line.dataset.inkkitFileActivation).toBeUndefined()
      line.click()
      expect(open).not.toHaveBeenCalled()
      expect(line.querySelectorAll('button')).toHaveLength(1)
    },
  )
})

test('with two references, only the placeholder that is activated opens', async () => {
  const open = vi.fn()
  await mounted(
    {
      resolve: async (reference) => placeholder({ label: reference.target }),
      open,
    },
    async (editor, root) => {
      await vi.waitFor(() =>
        expect(root.querySelectorAll('.inkkit-file-action')).toHaveLength(2),
      )
      const text = editor.snapshot().text
      const buttons = root.querySelectorAll<HTMLButtonElement>(
        '.inkkit-file-action',
      )
      expect(buttons[1]!.getAttribute('aria-label')).toBe('Load second.png')
      buttons[1]!.click()
      expect(open).toHaveBeenCalledTimes(1)
      expect(open.mock.calls[0]![0]).toMatchObject({ target: 'second.png' })
      buttons[0]!.click()
      expect(open).toHaveBeenCalledTimes(2)
      expect(open.mock.calls[1]![0]).toMatchObject({ target: 'first.png' })
      expect(editor.snapshot().text).toBe(text)
    },
    { text: '![[first.png]]\n\n![[second.png]]\n' },
  )
})

test('a placeholder redraws in place as a picture and as an ordinary card, and leaves the document alone', async () => {
  let answer: FilePresentation = placeholder()
  await mounted(
    { resolve: async () => answer, open() {} },
    async (editor, root) => {
      await ready(root)
      const element = root.querySelector<HTMLElement>('.inkkit-file')!
      const before = editor.snapshot()
      answer = image
      editor.refreshReferences(['opaque'])
      await vi.waitFor(() =>
        expect(element.querySelector('img')).not.toBeNull(),
      )
      expect(root.querySelector('.inkkit-file')).toBe(element)
      expect(element.dataset.inkkitFileAppearance).toBeUndefined()
      expect(element.dataset.inkkitFileKind).toBe('image')
      expect(element.querySelector('button')).toBeNull()
      expect(element.querySelector('.inkkit-file-symbol')).toBeNull()
      expect(editor.snapshot()).toEqual(before)
      answer = fileCard({})
      editor.refreshReferences(['opaque'])
      await vi.waitFor(() =>
        expect(element.querySelector('.inkkit-file-open')).not.toBeNull(),
      )
      expect(root.querySelector('.inkkit-file')).toBe(element)
      expect(element.querySelector('img')).toBeNull()
      expect(element.dataset.inkkitFileAppearance).toBeUndefined()
      answer = placeholder({ action: 'Retry load' })
      editor.refreshReferences(['opaque'])
      await vi.waitFor(() =>
        expect(element.querySelector('.inkkit-file-action')?.textContent).toBe(
          'Retry load',
        ),
      )
      expect(editor.snapshot()).toEqual(before)
    },
  )
})

test('an unknown appearance, symbol or action is an invalid presentation', async () => {
  for (const extra of [
    { appearance: 'quiet' },
    { appearance: 'placeholder', symbol: 'folder' },
    { appearance: 'placeholder', action: '' },
    { appearance: 'placeholder', action: '   ' },
    { appearance: 'placeholder', action: 3 },
  ])
    await expect(
      resolveFile(
        { resolve: async () => ({ kind: 'file', ...extra }) as never },
        reference,
        context(),
      ),
    ).rejects.toThrow(TypeError)
})

test('a placeholderAction alone gives the placeholder its button and no card an Open button', async () => {
  const placeholderAction = vi.fn()
  let settle!: (presentation: FilePresentation) => void
  let answer: () => Promise<FilePresentation> = () =>
    new Promise((resolve) => (settle = resolve))
  await mounted(
    { resolve: () => answer(), placeholderAction },
    async (editor, root) => {
      const before = editor.snapshot()
      const element = () => root.querySelector<HTMLElement>('.inkkit-file')!
      const state = (value: string) =>
        vi.waitFor(() => expect(element()?.dataset.inkkitFileState).toBe(value))
      const noOpen = () => {
        expect(root.querySelector('.inkkit-file-open')).toBeNull()
        expect(root.querySelector('.inkkit-file[tabindex]')).toBeNull()
        expect(element().getAttribute('role')).toBe('group')
      }
      await state('loading')
      noOpen()
      // Each answer is told apart by what it draws, so no step reads the previous drawing.
      const shown = async (
        presentation: FilePresentation | (() => never),
        drawn: string,
      ) => {
        answer = async () =>
          typeof presentation === 'function' ? presentation() : presentation
        editor.refreshReferences(['opaque'])
        await vi.waitFor(() => expect(root.querySelector(drawn)).not.toBeNull())
        noOpen()
      }
      settle({ kind: 'missing' })
      await state('resolved')
      noOpen()
      await shown(
        { kind: 'error', message: 'Offline' },
        '[data-inkkit-file-kind="error"]',
      )
      await shown(() => {
        throw new Error('Storage unavailable')
      }, '[data-inkkit-file-state="failed"]')
      await shown(fileCard({}), '[data-inkkit-file-kind="file"]')
      await shown(
        fileCard({ layout: 'fill', activation: 'card' }),
        '[data-inkkit-file-layout="fill"]',
      )
      element().click()
      await shown(image, '.inkkit-image img')
      root.querySelector('.inkkit-image img')!.dispatchEvent(new Event('error'))
      await state('error')
      noOpen()
      expect(placeholderAction).not.toHaveBeenCalled()
      await shown(
        placeholder({ action: 'Allow Access…' }),
        '.inkkit-file-action',
      )
      const button = root.querySelector<HTMLButtonElement>(
        '.inkkit-file-action',
      )!
      expect(button.textContent).toBe('Allow Access…')
      expect(button.getAttribute('aria-label')).toBe('Allow Access… Picture')
      expect(root.querySelectorAll('button')).toHaveLength(1)
      editor.setEditable(false)
      button.click()
      expect(placeholderAction).toHaveBeenCalledTimes(1)
      expect(placeholderAction).toHaveBeenCalledWith(
        expect.objectContaining(reference),
        expect.objectContaining({ documentId: 'files', generation: 1 }),
      )
      // A placeholder without button text still has no button.
      await shown(
        placeholder({ action: undefined, label: 'Waiting' }),
        '.inkkit-file[aria-label="Waiting"]',
      )
      expect(root.querySelectorAll('button')).toHaveLength(0)
      expect(editor.snapshot()).toEqual(before)
    },
  )
})

test('with open and placeholderAction, the placeholder calls placeholderAction and Open calls open', async () => {
  const open = vi.fn()
  const placeholderAction = vi.fn()
  let answer: FilePresentation = placeholder()
  await mounted(
    { resolve: async () => answer, open, placeholderAction },
    async (editor, root) => {
      await ready(root)
      root.querySelector<HTMLButtonElement>('.inkkit-file-action')!.click()
      expect(placeholderAction).toHaveBeenCalledTimes(1)
      expect(open).not.toHaveBeenCalled()
      answer = fileCard({})
      editor.refreshReferences(['opaque'])
      await vi.waitFor(() =>
        expect(root.querySelector('.inkkit-file-open')).not.toBeNull(),
      )
      root.querySelector<HTMLButtonElement>('.inkkit-file-open')!.click()
      expect(open).toHaveBeenCalledTimes(1)
      expect(placeholderAction).toHaveBeenCalledTimes(1)
    },
  )
})

test('a placeholderAction that throws is reported as file-unavailable and changes nothing', async () => {
  const errors: Error[] = []
  await mounted(
    {
      resolve: async () => placeholder(),
      placeholderAction: () => {
        throw new Error('No access')
      },
    },
    async (editor, root) => {
      await ready(root)
      const before = editor.snapshot()
      root.querySelector<HTMLButtonElement>('.inkkit-file-action')!.click()
      expect(errors).toMatchObject([{ code: 'file-unavailable' }])
      expect(editor.snapshot()).toEqual(before)
      expect(root.querySelector('.inkkit-file-action')).not.toBeNull()
    },
    { error: (error) => errors.push(error) },
  )
})

test('a placeholder with the fill layout is marked as a full-width row, and one without it is not', async () => {
  for (const [extra, fill] of [
    [{ layout: 'fill' as const }, true],
    [{}, false],
  ] as const)
    await mounted(
      { resolve: async () => placeholder(extra), placeholderAction() {} },
      async (_editor, root) => {
        await ready(root)
        const line = root.querySelector<HTMLElement>('.inkkit-file')!
        expect(line.dataset.inkkitFileAppearance).toBe('placeholder')
        expect(line.dataset.inkkitFileLayout).toBe(fill ? 'fill' : undefined)
        expect(line.querySelectorAll('button')).toHaveLength(1)
      },
    )
})
