import { expect, test } from 'vitest'
import { InkKitEditor } from '../src/index'

async function mounted(
  text: string,
  run: (editor: InkKitEditor) => Promise<void>,
) {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await InkKitEditor.mount(root, {
    changed() {},
    copy() {},
    openLink() {},
  })
  try {
    editor.loadDocument({
      documentId: 'note',
      generation: 1,
      format: 'md',
      text,
    })
    await run(editor)
  } finally {
    await editor.destroy()
    root.remove()
  }
}

function endCaret(editor: InkKitEditor) {
  const snapshot = editor.textSnapshot()
  const at = snapshot.text.trimEnd().length
  editor.selectTextRange({ snapshotId: snapshot.snapshotId, from: at, to: at })
}

const links = (html: string) => [
  ...new Set([...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1])),
]

async function pastedHTML(html: string, text = 'text') {
  let saved = ''
  let before = ''
  await mounted('Go a\n', async (editor) => {
    endCaret(editor)
    await editor.paste({ text, html })
    saved = editor.snapshot().text
    before = (await editor.clipboardSnapshot('document')).html
  })
  let after = ''
  await mounted(saved, async (reopened) => {
    expect(reopened.snapshot().text).toBe(saved)
    after = (await reopened.clipboardSnapshot('document')).html
  })
  return { saved, before, after }
}

test('pasted link text that equals its address and is partly formatted stays a link', async () => {
  for (const [html, saved, href] of [
    [
      '<a href="http://example.com">http://<b>example.com</b></a>',
      'Go a[http://**example.com**](http://example.com)\n',
      'http://example.com',
    ],
    [
      '<a href="http://example.com">http://<i>example.com</i></a>',
      'Go a[http://*example.com*](http://example.com)\n',
      'http://example.com',
    ],
    [
      '<a href="mailto:a@b.co">a@<b>b.co</b></a>',
      'Go a[a@**b.co**](mailto:a@b.co)\n',
      'mailto:a@b.co',
    ],
    [
      '<a href="http://www.example.com">www.<code>example.com</code></a>',
      'Go a[www.`example.com`](http://www.example.com)\n',
      'http://www.example.com',
    ],
  ] as const) {
    const result = await pastedHTML(html)
    expect(result.saved, html).toBe(saved)
    expect(links(result.before), html).toEqual([href])
    expect(links(result.after), html).toEqual([href])
    expect(result.after, html).toBe(result.before)
  }
})

test('pasted link text that differs from its address and is partly formatted stays a link', async () => {
  for (const html of [
    '<a href="http://example.com">see <i>this</i> page</a>',
    '<a href="http://example.com">http://<b>example.org</b></a>',
  ]) {
    const result = await pastedHTML(html)
    expect(links(result.before), html).toEqual(['http://example.com'])
    expect(links(result.after), html).toEqual(['http://example.com'])
    expect(result.after, html).toBe(result.before)
  }
})

test('pasted link text that equals its address keeps its literal and angle forms', async () => {
  expect(
    (await pastedHTML('<a href="http://example.com">http://example.com</a>'))
      .saved,
  ).toBe('Go a<http://example.com>\n')
  expect(
    (
      await pastedHTML(
        '<a href="http://example.com"><b>http://example.com</b></a>',
      )
    ).saved,
  ).toBe('Go a**http://example.com**\n')
})

test('plain-text and Markdown paste are unchanged', async () => {
  for (const [text, saved] of [
    ['http://example.com', 'Go ahttp://example.com\n'],
    ['**bold** and *italic*', 'Go a**bold** and *italic*\n'],
    [
      '[http://example.com](http://example.com)',
      'Go a[http://example.com](http://example.com)\n',
    ],
  ] as const) {
    await mounted('Go a\n', async (editor) => {
      endCaret(editor)
      await editor.paste({ text })
      expect(editor.snapshot().text, text).toBe(saved)
    })
  }
})

test('two pasted links to one address with different formatting both stay links', async () => {
  const html =
    '<a href="http://example.com">http://<b>example.com</b></a><a href="http://example.com">http://<i>example.com</i></a>'
  const result = await pastedHTML(html)
  expect(result.saved).toBe(
    'Go a[http://**example.com**http://*example.com*](http://example.com)\n',
  )
  expect(links(result.before)).toEqual(['http://example.com'])
  expect(links(result.after)).toEqual(['http://example.com'])
  expect(result.after).toBe(result.before)
})

test('two pasted links to one address with the same formatting stay links', async () => {
  const html =
    '<a href="http://example.com">http://example.com</a><a href="http://example.com">http://example.com</a>'
  const result = await pastedHTML(html)
  expect(links(result.before)).toEqual(['http://example.com'])
  expect(links(result.after)).toEqual(['http://example.com'])
  expect(result.after).toBe(result.before)
})
