import { expect, test } from 'vitest'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { InkKitEditor } from '../src/index'
import { htmlTextComments } from '../src/html-text-comments'

const read = (text: string, bounded: boolean) =>
  JSON.stringify(
    fromMarkdown(text, {
      extensions: [
        ...(bounded ? [htmlTextComments] : []),
        gfmAutolinkLiteral(),
      ],
    }),
  )

test.each([
  'a <!-- b\nc <!-- d --> e',
  'a <!-- b <!-- c --> d <!-- e',
  'a <!-- b\n\nc <!-- d\n',
  '<!-- x\n\ny <!-- z',
  '*a <!-- b* c <!-- d*',
  '[a <!-- b](u) c <!-- d',
  '> a <!-- b\n> c <!-- d',
  '- a <!-- b\n  c <!-- d --> e <!-- f',
  'a <!--> b <!--- c <!---> d <!-- e',
  'a <!-- b -- > c <!-- d --- e --> f <!-- g',
  'a <!-- b\r\nc <!-- d\r\n',
  '| a | b |\n| - | - |\n| <!-- x | y <!-- z |',
  'a <b c="<!-- d" e> f <!-- g',
  'a <!-- b <http://x.y> <!-- c',
])('unclosed comment openers read the same tree: %j', (text) => {
  expect(read(text, true)).toBe(read(text, false))
})

async function load(text: string, generation = 1) {
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await InkKitEditor.mount(root, {
    changed() {},
    copy() {},
    openLink() {},
  })
  const started = performance.now()
  editor.loadDocument({
    documentId: 'comments',
    generation,
    format: 'md',
    text,
  })
  return {
    editor,
    took: performance.now() - started,
    done: async () => {
      await editor.destroy()
      root.remove()
    },
  }
}

test.each(['\n', '\r\n'])(
  'a note with unclosed comment openers saves as loaded and saves an edit elsewhere (%j)',
  async (eol) => {
    const rest = ['a <!-- b', 'c <!-- d', 'e <!-- f', ''].join(eol) + eol
    const source = `Intro${eol}${eol}${rest}${eol}Tail${eol}`
    const { editor, done } = await load(source)
    try {
      expect(editor.snapshot().dirty).toBe(false)
      expect(editor.snapshot().text).toBe(source)
      expect(editor.insertText('X', 1)).toBe(true)
      expect(editor.snapshot().text).toBe(
        `Intro${eol}${eol}${rest}${eol}TailX${eol}`,
      )
    } finally {
      await done()
    }
  },
)

// Every opener read to the end of its paragraph, so the time grew with the square of the count; the allowance is twice the growth in size.
test('loading many unclosed comment openers in one line takes time linear in their number', async () => {
  const time = async (count: number, copies = 3) => {
    let fastest = Infinity
    for (let copy = 0; copy < copies; copy++) {
      const { took, editor, done } = await load(
        `${'a <!-- b '.repeat(count)}${copy}\n`,
        copy + 1,
      )
      expect(editor.snapshot().dirty).toBe(false)
      fastest = Math.min(fastest, took)
      await done()
    }
    return fastest
  }
  await time(100, 1)
  const few = await time(1_000)
  const many = await time(8_000)
  expect(many / few).toBeLessThan(16)
}, 120_000)
