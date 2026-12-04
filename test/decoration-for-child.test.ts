import { expect, test } from 'vitest'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { Schema } from '@milkdown/kit/prose/model'

test('forChild does not read node decorations for every child', () => {
  const schema = new Schema({
    nodes: {
      doc: { content: 'paragraph+' },
      paragraph: { content: 'text*' },
      text: {},
    },
  })
  const paragraphs = Array.from({ length: 3000 }, () =>
    schema.node('paragraph', null, [schema.text('x')]),
  )
  const doc = schema.node('doc', null, paragraphs)
  let reads = 0
  const decorations = paragraphs.map((_, index) => {
    const decoration = Decoration.node(index * 3, index * 3 + 3, {
      class: 'folded',
    })
    Object.defineProperty(decoration, 'from', {
      get: () => {
        reads++
        return index * 3
      },
    })
    return decoration
  })
  const set = new (
    DecorationSet as unknown as new (
      local: Decoration[],
      children: unknown[],
    ) => DecorationSet
  )(decorations, [])
  expect(set.forChild).toBeTypeOf('function')
  doc.forEach((child, offset) => {
    set.forChild(offset, child)
  })
  expect(reads).toBe(0)
})
