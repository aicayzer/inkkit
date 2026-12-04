import { ctxOf, withFacade } from './editor-access'
import { expect, test } from 'vitest'
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { toggleInlineCodeCommand } from '@milkdown/kit/preset/commonmark'
import {
  AllSelection,
  NodeSelection,
  TextSelection,
  type Selection,
} from '@milkdown/kit/prose/state'

const source = [
  '# Title',
  'Plain *emphasis* and `code` here.',
  '- item **bold**\n- [link](https://example.com) text',
  '```js\nconst a = 1\n```',
  '| a | b |\n| - | - |\n| 1 | 2 |',
  '![alt](pic.png)',
  '<u>under</u> <sup>up</sup> <sub>down</sub> ==marked== ~~struck~~',
  'Last paragraph.',
].join('\n\n')

const markNames = [
  ['strong', 'bold'],
  ['emphasis', 'italic'],
  ['strike_through', 'strikethrough'],
  ['highlight', 'highlight'],
  ['underline', 'underline'],
  ['superscript', 'superscript'],
  ['subscript', 'subscript'],
  ['inlineCode', 'code'],
  ['link', 'link'],
] as const

test('command state matches the editor commands for every kind of selection', () =>
  withFacade(source, (editor) => {
    const ctx = ctxOf(editor)
    const view = ctx.get(editorViewCtx)
    const toggle = ctx.get(commandsCtx).get(toggleInlineCodeCommand.key)
    const { doc } = view.state
    const selections: Selection[] = [
      new AllSelection(doc),
      TextSelection.create(doc, 1),
      TextSelection.create(doc, doc.content.size - 1),
    ]
    doc.descendants((node, pos) => {
      if (node.isText)
        selections.push(
          TextSelection.create(doc, pos, pos + node.nodeSize),
          TextSelection.create(doc, pos + 1, pos + 2),
        )
      else if (node.isAtom || node.type.name === 'table')
        selections.push(NodeSelection.create(doc, pos))
    })
    selections.push(TextSelection.create(doc, 1, doc.content.size - 1))
    expect(selections.some((selection) => selection.empty)).toBe(true)
    expect(selections.some((selection) => !selection.empty)).toBe(true)
    const seen = new Set<string>()
    for (const selection of selections) {
      view.dispatch(view.state.tr.setSelection(selection))
      const { state } = view
      const { parent } = state.selection.$from
      const expected = selection.empty
        ? parent.inlineContent &&
          parent.type.allowsMarkType(state.schema.marks.inlineCode!)
        : toggle()(state)
      const reported = editor.commandState()
      expect(reported.commands.format.code, selection.toString()).toBe(expected)
      const marks = selection.empty
        ? undefined
        : markNames
            .filter(([name]) =>
              state.doc.rangeHasMark(
                selection.from,
                selection.to,
                state.schema.marks[name]!,
              ),
            )
            .map(([, mark]) => mark)
      marks?.forEach((mark) => seen.add(mark))
      if (marks)
        expect(reported.caret.marks, selection.toString()).toEqual(marks)
    }
    expect(seen.size).toBe(markNames.length)
  }))
