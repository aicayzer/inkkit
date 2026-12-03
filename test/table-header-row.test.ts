import { describe, expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { TableMap } from '@milkdown/kit/prose/tables'
import { ctxOf } from './editor-access'
import { input, withEditor } from './formats/harness'
import type { InkKitEditor, TableCommand } from '../src/core'

const commands: readonly TableCommand[] = [
  'insert',
  'addRowBefore',
  'addRowAfter',
  'addColumnBefore',
  'addColumnAfter',
  'deleteRow',
  'deleteColumn',
  'deleteTable',
  'alignLeft',
  'alignCenter',
  'alignRight',
  'moveRowUp',
  'moveRowDown',
  'moveColumnLeft',
  'moveColumnRight',
  'sortRows',
  'exit',
]

const aligned = '| a | b |\n|:--|--:|\n| 1 | 2 |\n| 3 | 4 |\n'
const plain = '| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n'

function caret(editor: InkKitEditor, row: number, column: number) {
  const view = ctxOf(editor).get(editorViewCtx)
  let pos = -1
  view.state.doc.descendants((node, offset) => {
    if (node.type.name === 'table' && pos < 0) pos = offset
    return pos < 0
  })
  const map = TableMap.get(view.state.doc.nodeAt(pos)!)
  const cell = pos + 1 + map.map[row * map.width + column]!
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, cell + 2)),
  )
}

const load = (editor: InkKitEditor, text: string) =>
  editor.loadDocument(input('md', text))
const available = (editor: InkKitEditor, command: TableCommand) =>
  editor.commandState().commands.table[command]

test.each([
  ['with alignment', aligned],
  ['without alignment', plain],
])(
  'in the header row, addRowBefore and deleteRow are unavailable and change nothing (%s)',
  (_name, text) =>
    withEditor(undefined, ({ editor }) => {
      for (const column of [0, 1]) {
        load(editor, text)
        caret(editor, 0, column)
        const before = editor.snapshot()
        for (const command of ['addRowBefore', 'deleteRow'] as const) {
          expect(available(editor, command), command).toBe(false)
          expect(editor.table(command), command).toBe(false)
        }
        expect(editor.snapshot()).toEqual(before)
        for (const command of ['addRowAfter', 'addColumnBefore'] as const) {
          expect(available(editor, command), command).toBe(true)
        }
      }
    }),
)

test('a selection of rows that includes the header cannot delete rows or add before it', () =>
  withEditor(undefined, ({ editor }) => {
    load(editor, aligned)
    const view = ctxOf(editor).get(editorViewCtx)
    let pos = -1
    view.state.doc.descendants((node, offset) => {
      if (node.type.name === 'table' && pos < 0) pos = offset
      return pos < 0
    })
    const table = view.state.doc.nodeAt(pos)!
    const map = TableMap.get(table)
    return import('@milkdown/kit/prose/tables').then(({ CellSelection }) => {
      view.dispatch(
        view.state.tr.setSelection(
          CellSelection.create(
            view.state.doc,
            pos + 1 + map.map[0]!,
            pos + 1 + map.map[map.width * 1 + 1]!,
          ),
        ),
      )
      const before = editor.snapshot()
      expect(available(editor, 'deleteRow')).toBe(false)
      expect(editor.table('deleteRow')).toBe(false)
      expect(available(editor, 'addRowBefore')).toBe(false)
      expect(editor.table('addRowBefore')).toBe(false)
      expect(editor.snapshot()).toEqual(before)
    })
  }))

test.each([
  ['with alignment', aligned],
  ['without alignment', plain],
])(
  'every command at every caret reports what table() does, and a saved result reopens (%s)',
  (_name, text) =>
    withEditor(undefined, ({ editor }) => {
      const carets = [
        [0, 0],
        [0, 1],
        [1, 0],
        [2, 1],
      ] as const
      for (const [row, column] of carets)
        for (const command of commands) {
          load(editor, text)
          caret(editor, row, column)
          const before = editor.snapshot()
          const label = `${command} at row ${row}, column ${column}`
          const offered = available(editor, command)
          const applied = editor.table(command)
          expect(applied, label).toBe(offered)
          if (!applied) {
            expect(editor.snapshot().text, label).toBe(before.text)
            continue
          }
          const saved = editor.snapshot().text
          load(editor, saved)
          expect(editor.snapshot().text, label).toBe(saved)
        }
    }),
)

test.each([
  ['with alignment', aligned, ':--', '--:'],
  ['without alignment', plain, '-', '-'],
])(
  'addRowBefore in a body row keeps the column alignment and the delimiter row (%s)',
  (_name, text, left, right) =>
    withEditor(undefined, ({ editor }) => {
      load(editor, text)
      caret(editor, 2, 1)
      expect(available(editor, 'addRowBefore')).toBe(true)
      expect(editor.table('addRowBefore')).toBe(true)
      const written = editor.snapshot().text
      const lines = written.split('\n')
      expect(lines).toHaveLength(6)
      expect(lines[0]).toBe('| a | b |')
      expect(lines[1]).toBe(text.split('\n')[1])
      expect(lines[1]).toContain(left)
      expect(lines[1]).toContain(right)
      expect(lines[2]).toBe('| 1 | 2 |')
      expect(lines[3]).toMatch(/^\| +\| +\|$/)
      expect(lines[4]).toBe('| 3 | 4 |')
      load(editor, written)
      expect(editor.snapshot().text).toBe(written)
      load(editor, text)
      caret(editor, 1, 0)
      expect(editor.table('addRowBefore')).toBe(true)
      const first = editor.snapshot().text.split('\n')
      expect(first.slice(0, 2)).toEqual(text.split('\n').slice(0, 2))
      expect(first[2]).toMatch(/^\| +\| +\|$/)
      expect(first[3]).toBe('| 1 | 2 |')
    }),
)

test.each([
  ['without alignment', '| a | b |\n| - | - |\n'],
  ['with alignment', '| a | b |\n| :-: | -: |\n'],
])(
  'addColumnAfter and addColumnBefore in a header-only table add a header cell (%s)',
  (_name, text) =>
    withEditor(undefined, ({ editor }) => {
      for (const [command, column] of [
        ['addColumnAfter', 1],
        ['addColumnAfter', 0],
        ['addColumnBefore', 0],
        ['addColumnBefore', 1],
      ] as const) {
        load(editor, text)
        caret(editor, 0, column)
        expect(available(editor, command), command).toBe(true)
        expect(editor.table(command), command).toBe(true)
        const written = editor.snapshot().text
        const lines = written.trimEnd().split('\n')
        expect(lines, command).toHaveLength(2)
        for (const line of lines)
          expect(line.split('|'), command).toHaveLength(5)
        load(editor, written)
        expect(editor.snapshot().text).toBe(written)
      }
    }),
)

describe.each([
  ['a header-only table', plain.split('\n').slice(0, 2).join('\n') + '\n'],
  [
    'a header-only aligned table',
    aligned.split('\n').slice(0, 2).join('\n') + '\n',
  ],
  ['an aligned table', aligned],
  ['a plain table', plain],
])('table commands in %s agree with commandState', (_name, text) => {
  const grid = (source: string) =>
    source
      .trimEnd()
      .split('\n')
      .filter((_line, index) => index !== 1)
      .map((line) => line.split('|').length - 2)
  const rows = text.trimEnd().split('\n').length - 1
  for (const command of commands)
    for (let row = 0; row < rows; row++)
      for (const column of [0, 1])
        test(`${command} at row ${row}, column ${column}`, () =>
          withEditor(undefined, ({ editor }) => {
            load(editor, text)
            caret(editor, row, column)
            const reported = available(editor, command)
            const before = editor.snapshot().text
            let applied: boolean | undefined
            let failure: unknown
            try {
              applied = editor.table(command)
            } catch (error) {
              failure = error
            }
            expect(failure).toBeUndefined()
            expect(applied).toBe(reported)
            const after = editor.snapshot().text
            if (!applied) return expect(after).toBe(before)
            const was = grid(before)
            const now = grid(after)
            if (command.startsWith('addRow'))
              expect(now).toEqual([...was, was[0]])
            if (command.startsWith('addColumn'))
              expect(now).toEqual(was.map((count) => count + 1))
            load(editor, after)
            expect(editor.snapshot().text).toBe(after)
          }))
})
