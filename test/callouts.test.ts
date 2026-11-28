import { ctxOf } from './editor-access'
import { expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import { undo } from '@milkdown/kit/prose/history'
import { TextSelection } from '@milkdown/kit/prose/state'
import { InkKitEditor } from '../src/editor'

async function run(
  source: string,
  action: (
    editor: InkKitEditor,
    ctx: Ctx,
    root: HTMLElement,
  ) => void | Promise<void>,
) {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await InkKitEditor.mount(root, {
    changed() {},
    copy() {},
    openLink() {},
  })
  const ctx = ctxOf(editor)
  try {
    editor.loadDocument({
      documentId: 'callouts',
      generation: 1,
      format: 'md',
      text: source,
    })
    await action(editor, ctx, root)
  } finally {
    await editor.destroy()
    root.remove()
  }
}

test.each(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'])(
  'supported %s callout edits immediately and preserves adjacent source',
  (kind) => {
    const source = `\uFEFF__Before__ &amp;\r\n\r\n> [!${kind}]\r\n> __Body__ &amp; next\r\n\r\nAfter\r\n`
    return run(source, (editor, ctx, root) => {
      expect(root.querySelector('[data-inkkit-callout]')).toBeTruthy()
      expect(editor.snapshot().text).toBe(source)
      editor.find('next')
      editor.insertText('edited', 1)
      expect(editor.snapshot().text).toBe(source.replace('next', 'edited'))
      undo(ctx.get(editorViewCtx).state, ctx.get(editorViewCtx).dispatch)
      expect(editor.snapshot().text).toBe(source)
    })
  },
)

test.each(['+', '-'])(
  'custom titles and adjacent %s fold marker survive edit, save/reopen and keyboard folding',
  (fold) => {
    const source = `> [!note]${fold} Custom title\n> Body text\n\n[Keep]: /unused\n`
    return run(source, async (editor, _ctx, root) => {
      const before = editor.snapshot()
      const button = root.querySelector<HTMLButtonElement>(
        '[data-inkkit-callout-toggle]',
      )!
      expect(button.getAttribute('aria-expanded')).toBe(String(fold !== '-'))
      button.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
      expect(button.getAttribute('aria-expanded')).toBe(String(fold === '-'))
      expect(editor.snapshot()).toEqual(before)
      editor.find('Body')
      editor.insertText('Edited', 1)
      const saved = editor.snapshot().text
      expect(saved).toBe(source.replace('Body', 'Edited'))
      editor.loadDocument({
        documentId: 'reopened',
        generation: 2,
        format: 'md',
        text: saved,
      })
      expect(editor.snapshot().dirty).toBe(false)
      const copied = await editor.clipboardSnapshot()
      expect(copied.text).toContain('Custom title')
      expect(copied.text).toContain('Edited text')
      expect(copied.html).toContain('Edited text')
      expect(copied.html).not.toContain('<button')
      expect(copied.html).not.toContain('data-inkkit-folded')
    })
  },
)

test.each([
  ['an untitled', '> [!NOTE]\n> Body\n>\n> <br />\n\nAfter\n'],
  ['a titled', '> [!tip]- Tips &amp; tricks\n> Body\n>\n> <br />\n\nAfter\n'],
  ['a quoted', '> > [!NOTE]\n> > Body\n> >\n> > <br />\n\nAfter\n'],
])('%s callout keeps an empty paragraph it ends with', (_, source) =>
  run(source, (editor, ctx, root) => {
    const body = root.querySelector('.inkkit-callout-body')!
    expect([...body.children].map((child) => child.textContent ?? '')).toEqual([
      'Body',
      '',
    ])
    expect(root.textContent).toContain('After')
    editor.find('After')
    editor.insertText('Edited', 1)
    expect(editor.snapshot().text).toBe(source.replace('After', 'Edited'))
    undo(ctx.get(editorViewCtx).state, ctx.get(editorViewCtx).dispatch)
    expect(editor.snapshot()).toMatchObject({ text: source, dirty: false })
  }),
)

test('an edit keeps continuation indentation and entity spelling inside quotes', () => {
  const source = '> [!NOTE]\n> First line\n>     second indent &amp; line\n'
  return run(source, (editor) => {
    editor.find('line')
    editor.insertText('edited', 1)
    expect(editor.snapshot().text).toBe(
      source.replace('First line', 'First edited'),
    )
  })
})

test('plain title entities render semantically while authored spelling survives body edits', () => {
  const source = '> [!NOTE]+ A &amp; B\n> Body\n'
  return run(source, async (editor, _ctx, root) => {
    expect(root.querySelector('.inkkit-callout-title')!.textContent).toBe(
      'A & B',
    )
    editor.find('Body')
    editor.insertText('Edited', 1)
    expect(editor.snapshot().text).toBe(source.replace('Body', 'Edited'))
    const copied = await editor.clipboardSnapshot()
    expect(copied.text).toContain('A & B')
  })
})

test('ordinary rich callout paste retains authored empty and entity title forms, expanded', async () => {
  for (const [source, expected] of [
    ['> [!NOTE]\n> Body\n', '> [!NOTE]\n> Body\n'],
    ['> [!note]- A &amp; B\n> Body\n', '> [!note]+ A &amp; B\n> Body\n'],
  ] as const) {
    await run(source, async (editor) => {
      const copied = await editor.clipboardSnapshot()
      editor.loadDocument({
        documentId: 'paste',
        generation: 2,
        format: 'md',
        text: '',
      })
      await editor.paste({ text: copied.text, html: copied.html })
      expect(editor.snapshot().text).toBe(expected)
    })
  }
})

test('plain paste keeps Unicode and delimiter-looking text literal beside authored source', () =>
  run('__Before__ &amp;', async (editor) => {
    const text = '🙂%%literal%% ==text=='
    editor.pasteAsPlainText(text)
    const saved = editor.snapshot().text
    expect(saved.startsWith('__Before__ &amp;')).toBe(true)
    expect((await editor.clipboardSnapshot()).text).toBe(`Before &${text}`)
    editor.loadDocument({
      documentId: 'literal',
      generation: 2,
      format: 'md',
      text: saved,
    })
    expect(editor.snapshot().dirty).toBe(false)
    expect((await editor.clipboardSnapshot()).text).toBe(`Before &${text}`)
  }))

test.each([
  '> [!UN KNOWN]\n> Body\n',
  '> [!NOTE] - spaced marker\n> Body\n',
  '> [!NOTE]-- Title\n> Body\n',
  '> [!NOTE] **formatted title**\n> Body\n',
  '> [!NOTE] A [link](https://example.com) title\n> Body\n',
])('unsupported variant remains editable literal source: %s', (source) =>
  run(source, (editor, _ctx, root) => {
    expect(root.querySelector('[data-inkkit-callout]')).toBeNull()
    expect(root.querySelector('.inkkit-literal-markdown')).toBeTruthy()
    editor.find('Body')
    editor.insertText('Changed', 1)
    expect(editor.snapshot().text).toBe(source.replace('Body', 'Changed'))
  }),
)

test('delimiter-looking footnote identifiers stay literal while body comments are hidden', () =>
  run(
    'Public[^a%%Label%%]\n\n[^a%%Label%%]: Body %%Hidden%%\n',
    async (editor, _ctx, root) => {
      expect(root.querySelectorAll('[data-inkkit-comment]').length).toBe(1)
      const before = await editor.clipboardSnapshot()
      editor.setCommentsVisible(true)
      const after = await editor.clipboardSnapshot()
      expect(after.text).toBe(before.text)
      expect(after.text).toContain('a%%Label%%')
      expect(after.html).not.toContain('Hidden')
      expect(after.markdown).toContain('%%Hidden%%')
    },
  ))

test.each(['&#10;', '&#13;'])(
  'entity %s in a one-line title remains title content through editing and ordinary self-paste',
  (entity) => {
    const source = `> [!NOTE] A ${entity} B\n> Body\n`
    return run(source, async (editor, ctx, root) => {
      const character = entity === '&#10;' ? '\n' : '\r'
      expect(root.querySelector('.inkkit-callout-title')!.textContent).toBe(
        `A ${character} B`,
      )
      expect(ctx.get(editorViewCtx).state.doc.firstChild!.textContent).toBe(
        'Body',
      )
      editor.find('Body')
      editor.insertText('Edited', 1)
      expect(editor.snapshot().text).toBe(source.replace('Body', 'Edited'))
      const copied = await editor.clipboardSnapshot()
      expect(copied.text).toContain(`A ${character} B`)
      const view = ctx.get(editorViewCtx)
      undo(view.state, view.dispatch)
      expect(editor.snapshot().text).toBe(source)
      editor.loadDocument({
        documentId: 'selfpaste',
        generation: 2,
        format: 'md',
        text: '',
      })
      await editor.paste({ text: copied.text, html: copied.html })
      expect(editor.snapshot().text).toBe(source.replace('Body', 'Edited'))
      editor.loadDocument({
        documentId: 'reopened',
        generation: 3,
        format: 'md',
        text: editor.snapshot().text,
      })
      expect(root.querySelector('.inkkit-callout-title')!.textContent).toBe(
        `A ${character} B`,
      )
      expect(editor.snapshot().dirty).toBe(false)
    })
  },
)

test.each([
  '- > [!NOTE] Title\n  > Body\n',
  '- <br />\n\n  > [!NOTE] Title\n  > Body\n',
])(
  'editing a first-child list callout retains authored leading spacers: %s',
  (source) =>
    run(source, async (editor, ctx) => {
      editor.find('Body')
      editor.insertText('Edited', 1)
      const saved = editor.snapshot().text
      expect(saved).toBe(source.replace('Body', 'Edited'))
      const copied = await editor.clipboardSnapshot()
      expect(copied.text).toContain('Title')
      expect(copied.text).toContain('Edited')
      const view = ctx.get(editorViewCtx)
      undo(view.state, view.dispatch)
      expect(editor.snapshot().text).toBe(source)
      editor.loadDocument({
        documentId: 'reopened',
        generation: 2,
        format: 'md',
        text: saved,
      })
      expect(editor.snapshot().text).toBe(saved)
      expect(editor.snapshot().dirty).toBe(false)
      editor.find('Edited')
      editor.insertText('Again', 2)
      expect(editor.snapshot().text).toBe(source.replace('Body', 'Again'))
      editor.loadDocument({
        documentId: 'selfpaste',
        generation: 3,
        format: 'md',
        text: '',
      })
      await editor.paste({ text: copied.text, html: copied.html })
      // Pasted content has no authored source, and an item that opens with a
      // block is written without the spacer line that reads the same.
      expect(editor.snapshot().text).toBe(saved.replace('- <br />\n\n  ', '- '))
    }),
)

test('typing into the required list paragraph turns it into authored content without blocking save', () =>
  run('- > [!NOTE] Title\n  > Body\n', (editor, ctx) => {
    const view = ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)),
    )
    editor.insertText('Lead', 1)
    const saved = editor.snapshot().text
    expect(saved).toContain('- Lead')
    expect(saved).toContain('> [!NOTE] Title')
    editor.loadDocument({
      documentId: 'reopened',
      generation: 2,
      format: 'md',
      text: saved,
    })
    expect(editor.snapshot().text).toBe(saved)
    expect(view.state.doc.textContent).toBe('LeadBody')
  }))

test.each([
  ['info', 'INFO', 'How to use this note'],
  ['check', 'CHECK', 'Ready to archive — content now lives elsewhere'],
  ['todo', 'TODO', ''],
  ['my-type', 'MY-TYPE', 'Custom'],
])(
  'an Obsidian %s callout shows as a callout and keeps its spelling',
  (marker, kind, title) => {
    const source =
      `- before\n\n> [!${marker}]- ${title}\n> Read this first. Then *more*.\n\nAfter\n`.replace(
        '- \n',
        '-\n',
      )
    return run(source, (editor, _ctx, root) => {
      const callout = root.querySelector('[data-inkkit-callout]')!
      expect(callout.getAttribute('data-inkkit-callout')).toBe(kind)
      expect(callout.querySelector('.inkkit-callout-title')?.textContent).toBe(
        title ||
          kind.toLowerCase().replace(/^./, (letter) => letter.toUpperCase()),
      )
      expect(root.querySelector('.inkkit-literal-markdown')).toBeNull()
      expect(editor.snapshot().text).toBe(source)
      editor.find('first')
      editor.insertText('now', 1)
      expect(editor.snapshot().text).toBe(source.replace('first', 'now'))
    })
  },
)

test('a marker that is not a type name stays literal', () =>
  run('> [!two words]\n> body\n', (_editor, _ctx, root) => {
    expect(root.querySelector('[data-inkkit-callout]')).toBeNull()
    expect(root.querySelector('.inkkit-literal-markdown')).not.toBeNull()
  }))

test.each([
  [
    '> [!question] When a shared `ai.*` namespace returns\n> Body text.\n',
    'When a shared ai.* namespace returns',
  ],
  ['> [!tip]- Run `make` and `test`\n> Body\n', 'Run make and test'],
  ['> [!note] Only `code`\n', 'Only code'],
])(
  'a title with code shows its text and keeps its Markdown: %s',
  (source, title) =>
    run(source, (editor, _ctx, root) => {
      const callout = root.querySelector('[data-inkkit-callout]')!
      expect(callout).toBeTruthy()
      expect(callout.querySelector('.inkkit-callout-title')?.textContent).toBe(
        title,
      )
      expect(root.querySelector('.inkkit-literal-markdown')).toBeNull()
      expect(editor.snapshot().text).toBe(source)
      if (source.includes('Body')) {
        editor.find('Body')
        editor.insertText('Changed', 1)
        expect(editor.snapshot().text).toBe(source.replace('Body', 'Changed'))
      }
    }),
)
