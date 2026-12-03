import { expect, test } from 'vitest'
import { input, withEditor } from '../harness'

for (const source of [
  '~~[x](https://a.example/)b~~',
  '**[x](https://a.example/) b**',
  '<sup>[x](https://a.example/)b</sup>',
])
  test(`a copy of ${source} writes it once`, () =>
    withEditor(undefined, async ({ editor }) => {
      editor.loadDocument(input('md', `${source}\n`))
      const readable = editor.textSnapshot()
      editor.selectTextRange({
        snapshotId: readable.snapshotId,
        from: 0,
        to: readable.text.length,
      })
      const { markdown } = await editor.clipboardSnapshot('selection')
      expect(markdown.split('https://a.example/')).toHaveLength(2)
      expect(markdown.match(/b/g)).toHaveLength(1)
    }))
