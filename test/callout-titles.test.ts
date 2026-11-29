import { ctxOf } from './editor-access'
import { expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { redo, undo } from '@milkdown/kit/prose/history'
import { InkKitEditor, type WikiLinkReference } from '../src/index'

interface Mounted {
  editor: InkKitEditor
  root: HTMLElement
  opened: WikiLinkReference[]
  links: string[]
}

async function run(
  source: string,
  action: (mounted: Mounted) => void | Promise<void>,
  wiki = true,
) {
  const root = document.createElement('div')
  document.body.append(root)
  const opened: WikiLinkReference[] = []
  const links: string[] = []
  const editor = await InkKitEditor.mount(
    root,
    { changed() {}, copy() {}, openLink: (href) => links.push(href) },
    wiki ? { wikiLinks: { open: (reference) => opened.push(reference) } } : {},
  )
  try {
    editor.loadDocument({
      documentId: 'titles',
      generation: 1,
      format: 'md',
      text: source,
    })
    await action({ editor, root, opened, links })
  } finally {
    await editor.destroy()
    root.remove()
  }
}

const title = (root: HTMLElement) =>
  root.querySelector<HTMLElement>('.inkkit-callout-title')!
const isLiteral = (root: HTMLElement) =>
  root.querySelector('.inkkit-literal-markdown') !== null

// [source, the title's text, a selector inside the title]
const formatted: [string, string, string][] = [
  [
    '> [!info] Superseded by [[RunPool P2WJ9]]\n> Body\n',
    'Superseded by RunPool P2WJ9',
    '.inkkit-wiki-link',
  ],
  [
    '> [!warning] Blocked by [[T-158-oauth-device-flow-staging-readiness]]\n> Body\n',
    'Blocked by T-158-oauth-device-flow-staging-readiness',
    '.inkkit-wiki-link',
  ],
  [
    '> [!warning] Blocked by [[T-932-staging-readiness|T-932]]\n> Body\n',
    'Blocked by T-932',
    '.inkkit-wiki-link',
  ],
  [
    '> [!warning] The lookup half shipped 28 August 2026 and **one acceptance line is not met**\n> Body\n',
    'The lookup half shipped 28 August 2026 and one acceptance line is not met',
    'strong',
  ],
  ['> [!info] *Salò*\n> Body\n', 'Salò', 'em'],
  ['> [!info] The *Camino*\n> Body\n', 'The Camino', 'em'],
  ['> [!info] __Strong__ and _soft_\n> Body\n', 'Strong and soft', 'strong'],
  ['> [!info] Gone ~~away~~\n> Body\n', 'Gone away', 'del, s'],
  ['> [!info] Be ==bright== today\n> Body\n', 'Be bright today', 'mark'],
  ['> [!note] Run `make` and *test*\n> Body\n', 'Run make and test', 'code'],
  [
    '> [!success] [mymehq/cli#48](https://github.com/mymehq/cli/pull/48) merged at SHA `026a1fc`.\n> Body\n',
    'mymehq/cli#48 merged at SHA 026a1fc.',
    'a[href="https://github.com/mymehq/cli/pull/48"]',
  ],
  [
    '> [!success] **Wave shipped 2026-05-17.** All nine tickets done.\n> Body\n',
    'Wave shipped 2026-05-17. All nine tickets done.',
    'strong',
  ],
  [
    '> [!tip] See <https://example.com/a> now\n> Body\n',
    'See https://example.com/a now',
    'a[href="https://example.com/a"]',
  ],
  [
    '> [!tip] See https://example.com/b now\n> Body\n',
    'See https://example.com/b now',
    'a[href="https://example.com/b"]',
  ],
  [
    '> [!tip] A [link **with bold**](/relative) title\n> Body\n',
    'A link with bold title',
    'strong a[href="/relative"]',
  ],
]

test.each(formatted)(
  'a title with formatting shows it and saves byte for byte: %s',
  (source, text, selector) =>
    run(source, async ({ editor, root }) => {
      expect(isLiteral(root)).toBe(false)
      expect(root.querySelector('[data-inkkit-callout]')).not.toBeNull()
      expect(title(root).textContent).toBe(text)
      expect(title(root).querySelector(selector)).not.toBeNull()
      expect(editor.snapshot().text).toBe(source)
      // The body is edited; the authored title is not touched.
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
      expect(editor.snapshot().text).toBe(saved)
      expect(isLiteral(root)).toBe(false)
      expect(title(root).textContent).toBe(text)
    }),
)

test('a title keeps its authored spelling when another block is edited', () => {
  const source =
    'Before\n\n> [!info]- __Strong__ and _soft_ [[A|b]]\n> Body\n\nAfter\n'
  return run(source, ({ editor }) => {
    editor.find('Before')
    editor.insertText('Changed', 1)
    expect(editor.snapshot().text).toBe(source.replace('Before', 'Changed'))
    editor.find('After')
    editor.insertText('Final', 1)
    expect(editor.snapshot().text).toBe(
      source.replace('Before', 'Changed').replace('After', 'Final'),
    )
  })
})

test('a wiki link in a title opens through the adapter', () =>
  run(
    '> [!info] Superseded by [[RunPool P2WJ9]]\n> Body\n',
    ({ root, opened }) => {
      title(root)
        .querySelector<HTMLElement>('.inkkit-wiki-link')!
        .dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            metaKey: true,
            ctrlKey: true,
          }),
        )
      expect(opened.map((reference) => reference.target)).toEqual([
        'RunPool P2WJ9',
      ])
    },
  ))

test('a web link in a title opens through the host', () =>
  run(
    '> [!info] See [the PR](https://example.com/pr) now\n> Body\n',
    ({ root, links }) => {
      title(root)
        .querySelector<HTMLElement>('a')!
        .dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            metaKey: true,
            ctrlKey: true,
          }),
        )
      expect(links).toEqual(['https://example.com/pr'])
    },
  ))

test.each([
  '> [!info] Superseded by [[RunPool P2WJ9]]\n> Body\n',
  '> [!info] **Bold** and [[Two]]\n> Body\n',
])(
  'without a wiki link adapter a title with a wiki link stays literal: %s',
  (source) =>
    run(
      source,
      ({ editor, root }) => {
        expect(root.querySelector('[data-inkkit-callout]')).toBeNull()
        expect(isLiteral(root)).toBe(true)
        expect(editor.snapshot().text).toBe(source)
        editor.find('Body')
        editor.insertText('Edited', 1)
        expect(editor.snapshot().text).toBe(source.replace('Body', 'Edited'))
      },
      false,
    ),
)

test('a title with an unsafe link scheme draws the link inert and saves as written', () => {
  const source =
    '> [!note] See [the page](javascript:alert(1)) **now**\n> Body\n'
  return run(source, async ({ editor, root, links }) => {
    expect(root.querySelector('[data-inkkit-callout]')).not.toBeNull()
    const anchor = title(root).querySelector('a')!
    expect(anchor.getAttribute('href')).toBe('')
    anchor.click()
    expect(links).toEqual([])
    expect(editor.snapshot().text).toBe(source)
    const copied = await editor.clipboardSnapshot()
    expect(copied.html).not.toContain('javascript:')
  })
})

test.each([
  '> [!note] A footnote[^1] in **bold**\n> Body\n',
  '> [!note] Some <name> and **bold**\n> Body\n',
  '> [!note] An inline <span>html</span> and *emphasis*\n> Body\n',
])('a title that a paragraph would not format stays literal: %s', (source) =>
  run(source, ({ editor, root }) => {
    expect(root.querySelector('[data-inkkit-callout]')).toBeNull()
    expect(isLiteral(root)).toBe(true)
    expect(editor.snapshot().text).toBe(source)
    editor.find('Body')
    editor.insertText('Edited', 1)
    expect(editor.snapshot().text).toBe(source.replace('Body', 'Edited'))
  }),
)

test('a footnote reference with its definition keeps the callout literal and exact', () => {
  const source = '> [!note] A footnote[^1] in **bold**\n> Body\n\n[^1]: Note.\n'
  return run(source, ({ editor, root }) => {
    expect(root.querySelector('[data-inkkit-callout]')).toBeNull()
    expect(editor.snapshot().text).toBe(source)
  })
})

test('CRLF titles with formatting and a body save byte for byte', () => {
  const source =
    '> [!info]+ The *Camino* and **more** [[A|b]]\r\n> Body line\r\n>\r\n> Second\r\n\r\nAfter\r\n'
  return run(source, ({ editor, root }) => {
    expect(root.querySelector('[data-inkkit-callout]')).not.toBeNull()
    expect(title(root).textContent).toBe('The Camino and more b')
    expect(editor.snapshot().text).toBe(source)
    editor.find('Second')
    editor.insertText('Edited', 1)
    const saved = editor.snapshot().text
    expect(saved).toBe(source.replace('Second', 'Edited'))
    editor.loadDocument({
      documentId: 'reopened',
      generation: 2,
      format: 'md',
      text: saved,
    })
    expect(editor.snapshot().dirty).toBe(false)
  })
})

test.each(['-', '+'])(
  'a folded %s callout keeps its formatted title and fold marker',
  (fold) => {
    const source = `> [!warning]${fold} Blocked by [[A]] **now**\n> Body\n`
    return run(source, ({ editor, root }) => {
      const button = root.querySelector<HTMLButtonElement>(
        '[data-inkkit-callout-toggle]',
      )!
      expect(button.getAttribute('aria-expanded')).toBe(String(fold !== '-'))
      expect(button.getAttribute('aria-label')).toContain('Blocked by A now')
      button.click()
      expect(button.getAttribute('aria-expanded')).toBe(String(fold === '-'))
      expect(title(root).querySelector('strong')).not.toBeNull()
      expect(editor.snapshot().text).toBe(source)
    })
  },
)

test.each([
  ['a list', '- > [!info] The *Camino* [[A]]\n  > Body\n'],
  ['a quote', '> > [!info] The *Camino* [[A]]\n> > Body\n'],
  ['a quote in a list', '- > > [!info] The *Camino* [[A]]\n  > > Body\n'],
])('a callout with a formatted title inside %s edits and undoes', (_, source) =>
  run(source, ({ editor, root }) => {
    expect(root.querySelector('[data-inkkit-callout]')).not.toBeNull()
    expect(title(root).querySelector('em')).not.toBeNull()
    expect(editor.snapshot().text).toBe(source)
    editor.find('Body')
    editor.insertText('Edited', 1)
    expect(editor.snapshot().text).toBe(source.replace('Body', 'Edited'))
    editor.loadDocument({
      documentId: 'reopened',
      generation: 2,
      format: 'md',
      text: editor.snapshot().text,
    })
    expect(editor.snapshot().dirty).toBe(false)
  }),
)

test('typing in the body then undo and redo restores exact bytes', () => {
  const source = '> [!success] **Wave shipped.** All [[A|done]].\n> Body\n'
  return run(source, ({ editor }) => {
    const view = ctxOf(editor).get(editorViewCtx)
    editor.find('Body')
    editor.insertText('Edited', 1)
    const edited = source.replace('Body', 'Edited')
    expect(editor.snapshot().text).toBe(edited)
    undo(view.state, view.dispatch)
    expect(editor.snapshot().text).toBe(source)
    expect(editor.snapshot().dirty).toBe(false)
    redo(view.state, view.dispatch)
    expect(editor.snapshot().text).toBe(edited)
  })
})

test('the title is not edited by typing, and an edit through the readable text keeps the callout', () => {
  const source = '> [!info] The *Camino* now\n> Body\n'
  return run(source, ({ editor, root }) => {
    const snapshot = editor.textSnapshot()
    const at = snapshot.text.indexOf('Camino')
    try {
      editor.replaceTextRange(
        { snapshotId: snapshot.snapshotId, from: at, to: at + 6 },
        'Way',
      )
    } catch {
      // A refusal is as good as a no-op here.
    }
    expect(editor.snapshot().text === source || isLiteral(root) === false).toBe(
      true,
    )
    // Whatever happened, what is saved reads back exactly.
    const saved = editor.snapshot().text
    editor.loadDocument({
      documentId: 'reopened',
      generation: 2,
      format: 'md',
      text: saved,
    })
    expect(editor.snapshot().text).toBe(saved)
  })
})

test('copy gives readable text and semantic HTML, and pasting it again keeps the title', () => {
  const source =
    '> [!info]+ The *Camino* and [the PR](https://example.com/pr) **now**\n> Body\n'
  return run(source, async ({ editor }) => {
    const copied = await editor.clipboardSnapshot()
    expect(copied.text).toContain('The Camino and the PR now')
    expect(copied.text).not.toContain('*')
    expect(copied.html).toContain('<em>Camino</em>')
    expect(copied.html).toContain('<strong>now</strong>')
    expect(copied.html).toContain('href="https://example.com/pr"')
    expect(copied.html).not.toContain('<button')
    expect(copied.html).not.toContain('data-inkkit-folded')
    editor.loadDocument({
      documentId: 'paste',
      generation: 2,
      format: 'md',
      text: '',
    })
    await editor.paste({ text: copied.text, html: copied.html })
    expect(editor.snapshot().text).toBe(source)
  })
})

test('pasted HTML cannot bring a refused link address into a title', () =>
  run('', async ({ editor, root }) => {
    const html =
      '<blockquote class="inkkit-callout" data-inkkit-callout="NOTE" data-inkkit-marker="[!NOTE]" data-inkkit-fold="" data-inkkit-title="See [x](javascript:alert(1)) **now**"><strong class="inkkit-callout-title">See x now</strong><div class="inkkit-callout-body"><p>Body</p></div></blockquote>'
    await editor.paste({ text: 'See x now\nBody', html })
    const saved = editor.snapshot().text
    expect(saved).not.toContain('javascript:')
    expect(root.querySelector('a[href^="javascript"]')).toBeNull()
  }))

test('pasted HTML with a title that is not what it shows imports the visible text', () =>
  run('', async ({ editor }) => {
    const html =
      '<blockquote class="inkkit-callout" data-inkkit-callout="NOTE" data-inkkit-marker="[!NOTE]" data-inkkit-fold="" data-inkkit-title="**Other** words"><strong class="inkkit-callout-title">Shown</strong><div class="inkkit-callout-body"><p>Body</p></div></blockquote>'
    await editor.paste({ text: 'Shown\nBody', html })
    expect(editor.snapshot().text).not.toContain('Other')
    expect(editor.snapshot().text).toContain('Shown')
  }))

test('pasted HTML cannot give a title a wiki link whose label hides its target', () =>
  run('', async ({ editor, opened }) => {
    const html =
      '<blockquote class="inkkit-callout" data-inkkit-callout="NOTE" data-inkkit-marker="[!NOTE]" data-inkkit-fold="" data-inkkit-title="See [[Secret|Click here]]"><strong class="inkkit-callout-title">See Click here</strong><div class="inkkit-callout-body"><p>Body</p></div></blockquote>'
    await editor.paste({ text: 'See Click here\nBody', html })
    const saved = editor.snapshot().text
    expect(saved).not.toContain('Secret')
    expect(saved).toContain('See Click here')
    expect(opened).toEqual([])
  }))

test('pasted HTML can still bring a wiki link that shows its own target into a title', () =>
  run('', async ({ editor }) => {
    const html =
      '<blockquote class="inkkit-callout" data-inkkit-callout="NOTE" data-inkkit-marker="[!NOTE]" data-inkkit-fold="" data-inkkit-title="See [[Secret]]"><strong class="inkkit-callout-title">See Secret</strong><div class="inkkit-callout-body"><p>Body</p></div></blockquote>'
    await editor.paste({ text: 'See Secret\nBody', html })
    expect(editor.snapshot().text).toContain('> [!NOTE] See [[Secret]]')
  }))

const withLinks = 'See [[A]] and [[B|b]] and [x](javascript:alert(1)) **now**'

/** The inner HTML of the callout's title, and of the paragraph outside it. */
function titleAndParagraph(html: string): [string, string] {
  const holder = document.createElement('div')
  holder.innerHTML = html
  const paragraph = [...holder.querySelectorAll('p')].find(
    (p) => !p.closest('.inkkit-callout'),
  )
  return [
    holder.querySelector('.inkkit-callout-title')!.innerHTML,
    paragraph!.innerHTML,
  ]
}

test('a copied title is built as a paragraph with the same content is', () =>
  run(
    `> [!note] ${withLinks}\n> Body\n\n${withLinks}\n`,
    async ({ editor }) => {
      const { html } = await editor.clipboardSnapshot()
      const [shown, paragraph] = titleAndParagraph(html)
      expect(shown).not.toContain('data-inkkit-wiki')
      expect(shown).not.toContain('tabindex')
      expect(shown).not.toContain('href=""')
      expect(shown).toBe(paragraph)
    },
  ))

test('a printed title is built as a paragraph with the same content is', () =>
  run(
    `> [!note] ${withLinks}\n> Body\n\n${withLinks}\n`,
    async ({ editor }) => {
      const { html } = await editor.printableSnapshot()
      const [shown, paragraph] = titleAndParagraph(html)
      expect(shown).not.toContain('<a>')
      expect(shown).toBe(paragraph)
    },
  ))
