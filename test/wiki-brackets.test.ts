import { afterEach, expect, test } from 'vitest'
import { InkKitEditor, type WikiLinkReference } from '../src/core'

const editors: InkKitEditor[] = []
afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy()
  document.body.replaceChildren()
})

async function open(text: string) {
  const root = document.createElement('div')
  document.body.append(root)
  const resolved: WikiLinkReference[] = []
  const editor = await InkKitEditor.mount(
    root,
    { changed() {} },
    {
      wikiLinks: {
        resolve: (reference) => {
          resolved.push({ ...reference })
          return undefined
        },
        open() {},
      },
    },
  )
  editors.push(editor)
  editor.loadDocument({ documentId: 'w', generation: 1, format: 'md', text })
  const links = () =>
    [...root.querySelectorAll('.inkkit-wiki-link')].map(
      (node) => node.textContent,
    )
  return { editor, resolved, links }
}

const forms: [string, string, string, string][] = [
  ['[[a]b]]', 'a]b', 'a]b', '[[a]b]]'],
  ['[[a[b]]', 'a[b', 'a[b', '[[a[b]]'],
  ['[[a\\[b]]', 'a\\[b', 'a\\[b', '[[a\\[b]]'],
  ['[[a\\]b]]', 'a\\]b', 'a\\]b', '[[a\\]b]]'],
  ['[[id|A|B]]', 'id', 'A|B', '[[id|A|B]]'],
  ['[[a|b|c]]', 'a', 'b|c', '[[a|b|c]]'],
  ['[[id\\|A\\|B]]', 'id\\', 'A\\|B', '[[id\\|A\\|B]]'],
]

for (const [source, target, label, raw] of forms)
  test(`${source} draws one link named ${target} and keeps its source`, async () => {
    const text = `See ${source} here\n`
    const { editor, resolved, links } = await open(text)
    expect(links()).toEqual([label])
    expect(resolved.map((r) => [r.target, r.label, r.raw])).toEqual([
      [target, label, raw],
    ])
    expect(editor.snapshot().text).toBe(text)
  })

for (const [cell, target, label] of [
  ['[[id\\|A\\|B]]', 'id', 'A|B'],
  ['[[a\\|b\\|c]]', 'a', 'b|c'],
  ['[[a]b]]', 'a]b', 'a]b'],
]) {
  test(`${cell} in a table cell draws one link named ${target}`, async () => {
    const text = `| h |\n| - |\n| ${cell} |\n`
    const { editor, resolved } = await open(text)
    expect(resolved.map((r) => [r.target, r.label])).toEqual([[target, label]])
    expect(editor.snapshot().text).toBe(text)
  })
}

test('a lone bracket in a name is text and two links on a line stay two', async () => {
  const text = 'a [[x]y]] b [[p]] c\n'
  const { editor, resolved } = await open(text)
  expect(resolved.map((r) => r.target)).toEqual(['x]y', 'p'])
  expect(editor.snapshot().text).toBe(text)
})
