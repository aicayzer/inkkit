import { ctxOf } from './editor-access'
import { expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { InkKitEditor } from '../src/editor'
import { crossCheck } from '../src/preserve'

// Many inline nodes with no space between them: the cost of an edit must not grow with the cube of the node count.

async function fastestEdit(unit: string, count: number, samples = 3) {
  const root = document.createElement('div')
  document.body.append(root)
  const errors: Error[] = []
  // The whole-document check would dominate what is measured here.
  const checking = crossCheck.enabled
  crossCheck.enabled = false
  const editor = await InkKitEditor.mount(root, {
    changed() {},
    copy() {},
    openLink() {},
    error: (error) => errors.push(error),
  })
  try {
    const source = unit.repeat(count)
    editor.loadDocument({
      documentId: 'inline',
      generation: 1,
      format: 'md',
      text: `${source}\n`,
    })
    const view = ctxOf(editor).get(editorViewCtx)
    let fastest = Infinity
    for (let sample = 0; sample < samples; sample++) {
      view.dispatch(
        view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)),
      )
      const started = performance.now()
      expect(editor.insertText(' typed', 1)).toBe(true)
      fastest = Math.min(fastest, performance.now() - started)
    }
    expect(errors).toEqual([])
    expect(editor.snapshot().text.endsWith(' typed\n')).toBe(true)
    return fastest
  } finally {
    crossCheck.enabled = checking
    await editor.destroy()
    root.remove()
  }
}

// Each node still reads the rest of the block once, so the cost is near quadratic; reading the whole block for every junction made it near cubic. The limits sit between, with room for a loaded runner.
for (const [name, unit, small, large, limit] of [
  ['emphasis and commas', '*a*,', 125, 2000, 160],
  ['addresses', 'a@b.', 500, 4000, 80],
] as const)
  test(`typing beside ${name} with no spaces between them stays near quadratic`, async () => {
    await fastestEdit(unit, small, 1)
    const few = await fastestEdit(unit, small)
    const many = await fastestEdit(unit, large)
    expect(many / few).toBeLessThan(limit)
  }, 300_000)
