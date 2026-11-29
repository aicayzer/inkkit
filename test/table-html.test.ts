import { literals, note } from './note-harness'
import { expect, test } from 'vitest'

// Inline HTML in a table cell is shown as source and saved as written, as it
// is in a paragraph, so the table stays a table.

const tables = [
  ['a tag pair', '| A | B |\n| - | - |\n| <kbd>x</kbd> | d |\n\nEnd.\n'],
  ['tags around text', '| A | B |\n| - | - |\n| a <b>bold</b> c | d |\n'],
  ['an unknown element', '| A | B |\n| - | - |\n| <Tip>x</Tip> | <i>d</i> |\n'],
  [
    'a pipe in an attribute',
    '| A | B |\n| - | - |\n| <a title="a\\|b">x</a> | d |\n',
  ],
  [
    'a break beside a tag',
    '| A | B |\n| - | - |\n| x<br>y <kbd>k</kbd> | d |\n',
  ],
  ['a comment', '| A | B |\n| - | - |\n| <!-- c --> | d |\n'],
  ['CRLF', '| A | B |\r\n| - | - |\r\n| <kbd>x</kbd> | d |\r\n\r\nEnd.\r\n'],
  ['a header cell', '| <b>A</b> | B |\n| - | - |\n| x | d |\n'],
  ['an aligned table', '| A | B |\n| :- | -: |\n| <kbd>x</kbd> | `d` |\n'],
] as const

for (const [name, source] of tables)
  test(`a table with ${name} is not literal and saves unchanged`, () =>
    note(source, ({ editor, root, reopen, errors }) => {
      expect(literals(root)).toBe(0)
      expect(root.querySelectorAll('table')).toHaveLength(1)
      expect(editor.snapshot().text).toBe(source)
      expect(editor.snapshot().dirty).toBe(false)
      expect(reopen()).toBe(source)
      expect(errors).toEqual([])
      expect(root.querySelector('kbd, b, i, a, Tip')).toBeNull()
    }))

test('edits beside the tags keep their bytes', () =>
  note(
    '| A | B |\n| - | - |\n| <kbd>x</kbd> | d |\n| <a title="a\\|b">y</a> text | e |\n\nEnd.\n',
    ({ editor, caretAfter, reopen, root }) => {
      caretAfter('End.')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toContain('\n\nEnd.!\n')
      caretAfter('text')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toContain(
        '| <a title="a\\|b">y</a> text! | e |',
      )
      caretAfter('d')
      editor.insertText('?', 1)
      expect(editor.snapshot().text).toBe(
        '| A | B |\n| - | - |\n| <kbd>x</kbd> | d? |\n| <a title="a\\|b">y</a> text! | e |\n\nEnd.!\n',
      )
      expect(reopen()).toBe(editor.snapshot().text)
      expect(literals(root)).toBe(0)
    },
  ))

test('typing in a cell that holds a tag with a pipe keeps the pipe escaped', () =>
  note(
    '| A | B |\n| - | - |\n| t <a title="a\\|b">y</a> | e |\n',
    ({ editor, caretAfter, reopen, root }) => {
      caretAfter('t ')
      editor.insertText('!', 1)
      const text = editor.snapshot().text
      expect(text).toContain('<a title="a\\|b">y</a>')
      expect(reopen()).toBe(text)
      expect(literals(root)).toBe(0)
    },
  ))

test('a table row added beside a tag row, with undo and redo', () =>
  note(
    '| A | B |\n| - | - |\n| <kbd>x</kbd> | d |\n',
    ({ editor, caretAfter }) => {
      const source = editor.snapshot().text
      caretAfter('d')
      editor.insertText('!', 1)
      const edited = editor.snapshot().text
      expect(edited).toBe(source.replace('d |', 'd! |'))
      editor.undo(1)
      expect(editor.snapshot().text).toBe(source)
      editor.redo(1)
      expect(editor.snapshot().text).toBe(edited)
    },
  ))

test('a table with a row longer than its header stays literal', () =>
  note('| A | B |\n| - | - |\n| x | y | z |\n', ({ editor, root, reopen }) => {
    expect(literals(root)).toBe(1)
    expect(reopen()).toBe(editor.snapshot().text)
  }))

const moved = [
  [
    'moveRowDown',
    '| A | B |\n| - | - |\n| <kbd>x</kbd> | a\\|b |\n| <a title="a\\|b">y</a> | e |\n',
    '| A | B |\n| - | - |\n| <a title="a\\|b">y</a> | e |\n| <kbd>x</kbd> | a\\|b |\n',
  ],
  [
    'moveColumnRight',
    '| A | B |\n| - | - |\n| <kbd>x</kbd> | <a title="a\\|b">y</a> |\n',
    '| B | A |\n| - | - |\n| <a title="a\\|b">y</a> | <kbd>x</kbd> |\n',
  ],
] as const

for (const [command, source, expected] of moved)
  test(`${command} writes cells with tags as authored`, () =>
    note(source, ({ editor, caretAfter, reopen, root }) => {
      caretAfter('x')
      expect(editor.table(command)).toBe(true)
      expect(editor.snapshot().text).toBe(expected)
      expect(reopen()).toBe(expected)
      expect(literals(root)).toBe(0)
    }))
