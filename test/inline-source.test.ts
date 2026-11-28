import { ctxOf } from './editor-access'
import { expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { InkKitEditor, type InkKitError } from '../src/index'

// Inline HTML and text in plain brackets keep their block formatted: the tags
// show as their source and the brackets as text, and both save as written.

interface Note {
  editor: InkKitEditor
  view: EditorView
  root: HTMLElement
  errors: InkKitError[]
  caretAfter(text: string): void
  reopen(): string
}

async function note(source: string, run: (note: Note) => Promise<void> | void) {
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

const literals = (root: HTMLElement) =>
  root.querySelectorAll('.inkkit-literal-markdown').length

test('a list item with an HTML tag keeps the list formatted', () =>
  note(
    '- In <name> the row moves\n- Next item\n- Last\n',
    ({ editor, root, caretAfter, reopen }) => {
      expect(literals(root)).toBe(0)
      expect(root.querySelectorAll('li')).toHaveLength(3)
      expect(root.querySelector('.inkkit-inline-source')?.textContent).toBe(
        '<name>',
      )
      caretAfter('Next item')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toBe(
        '- In <name> the row moves\n- Next item!\n- Last\n',
      )
      caretAfter('the row moves')
      editor.insertText(' now', 1)
      expect(reopen()).toBe(
        '- In <name> the row moves now\n- Next item!\n- Last\n',
      )
    },
  ))

test('text in plain brackets keeps its block formatted and its spelling', () =>
  note(
    '1. **Sources** [S51] and [review: added. More] *here*.\n2. Two [gh, 21 Nov]\n\nPara [S1, S2] end.\n',
    ({ editor, root, caretAfter, reopen }) => {
      expect(literals(root)).toBe(0)
      expect(root.querySelector('ol strong')?.textContent).toBe('Sources')
      caretAfter('[S51] and')
      editor.insertText(' also', 1)
      caretAfter('Para [S1, S2]')
      editor.insertText(' x', 1)
      expect(reopen()).toBe(
        '1. **Sources** [S51] and also [review: added. More] *here*.\n2. Two [gh, 21 Nov]\n\nPara [S1, S2] x end.\n',
      )
    },
  ))

test('link references without a definition read as text, and other unresolved syntax stays literal', () =>
  note(
    'Full [a][b] and [H][D] here.\n\nCollapsed [a][] here.\n\nNote[^x] here.\n\nPicture ![a][b] here.\n\n| A | B |\n| --- | --- |\n| <kbd>x</kbd> | y |\n',
    ({ root, editor, caretAfter, reopen }) => {
      expect(literals(root)).toBe(2)
      caretAfter('[H][D] here')
      editor.insertText('!', 1)
      expect(reopen()).toContain(
        'Full [a][b] and [H][D] here!.\n\nCollapsed [a][] here.',
      )
      expect(editor.snapshot().dirty).toBe(false)
    },
  ))

test('a heading keeps a tag as source and saves it as written', () =>
  note('## Fix <script>alert("x")</script> & friends\n', ({ root, editor }) => {
    expect(literals(root)).toBe(0)
    expect(root.querySelector('h2')?.textContent).toBe(
      'Fix <script>alert("x")</script> & friends',
    )
    expect(root.querySelector('script')).toBeNull()
    expect(editor.snapshot().text).toBe(
      '## Fix <script>alert("x")</script> & friends\n',
    )
  }))

test('copy reads a tag as text and never as HTML', () =>
  note(
    'In <b>bold</b> <img src=x onerror=alert(1)> text\n',
    async ({ editor }) => {
      const output = await editor.clipboardSnapshot('document')
      expect(output.text).toBe(
        'In <b>bold</b> <img src=x onerror=alert(1)> text',
      )
      const html = document.createElement('div')
      html.innerHTML = output.html
      expect(html.querySelector('b, img')).toBeNull()
      expect(html.textContent).toContain('<img src=x onerror=alert(1)>')
    },
  ))

test('pasted text in plain brackets stays text beside a definition of its label', () =>
  note('[Label]: /existing\n\nEnd.\n', async ({ editor, view }) => {
    view.dispatch(
      view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)),
    )
    await editor.paste({ text: 'see [Label] there' })
    const saved = editor.snapshot().text
    expect(saved).toMatch(/see \\\[Label\\?\] there/)
    expect(saved).not.toContain('label-2')
  }))

test('a definition typed in a paragraph does not link text in plain brackets', () =>
  note('See [S1] here.\n\nEnd.\n', ({ editor, caretAfter, reopen, root }) => {
    caretAfter('End.')
    editor.keyDown({ key: 'Enter' }, 1)
    for (const character of '[S1]: /x') editor.insertText(character, 1)
    const saved = reopen()
    expect(saved.startsWith('See [S1] here.\n')).toBe(true)
    expect(root.querySelector('a')).toBeNull()
  }))
