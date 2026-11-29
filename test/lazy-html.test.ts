import { literals, note } from './note-harness'
import { expect, test } from 'vitest'

// A closing tag alone on the line after a list item or quote is part of that
// item's paragraph, as inline HTML is anywhere else. It no longer makes the
// whole list or quote literal, and its bytes are saved as written.

const shown: Array<[string, string]> = [
  ['a list item', '- <Tip>Remember this\n</Tip>\n- other\n'],
  ['a quote', '> <Tip>Remember this\n</Tip>\n'],
  ['a tag closed on the next line', '- item <kbd>x\n</kbd>\n'],
  ['a list item after a quote', '> - <Tip>one\n> </Tip>\n> - two\n'],
  ['a nested list', '1. One\n   - <Tip>nested\n   </Tip>\n   - two\n'],
  ['a lazy line', '- item\n</Tip>\n'],
  ['a quote lazy line', '> note\n</Tip>\n'],
  ['a lazy line with text after it', '- item\n</Tip>\nmore text\n'],
]

for (const [name, source] of shown)
  test(`inline HTML on the next line of ${name} is not literal and saves unchanged`, () =>
    note(source, ({ editor, root, reopen, errors }) => {
      expect(literals(root)).toBe(0)
      expect(editor.snapshot().text).toBe(source)
      expect(editor.snapshot().dirty).toBe(false)
      expect(reopen()).toBe(source)
      expect(errors).toEqual([])
      expect(root.querySelector('Tip, kbd, p > kbd')).toBeNull()
    }))

test('the tag keeps its bytes when text beside it is edited', () =>
  note(
    '- <Tip>Remember this\n</Tip>\n- other\n\nEnd.\n',
    ({ editor, caretAfter, root, reopen }) => {
      caretAfter('Remember')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toBe(
        '- <Tip>Remember! this\n</Tip>\n- other\n\nEnd.\n',
      )
      caretAfter('End.')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toBe(
        '- <Tip>Remember! this\n</Tip>\n- other\n\nEnd.!\n',
      )
      expect(reopen()).toBe(editor.snapshot().text)
      expect(literals(root)).toBe(0)
    },
  ))

test('CRLF sources save byte for byte', () =>
  note(
    '- <Tip>Remember this\r\n</Tip>\r\n- other\r\n\r\n> a <b>\r\n</b>\r\n',
    ({ editor, root, caretAfter }) => {
      const source = editor.snapshot().text
      expect(literals(root)).toBe(0)
      caretAfter('other')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toBe(source.replace('other', 'other!'))
    },
  ))

test('a split before the tag line keeps the tag and undo restores the bytes', () =>
  note(
    '- <Tip>Remember this\n</Tip>\n',
    ({ editor, caretAfter, reopen, root }) => {
      const source = editor.snapshot().text
      caretAfter('Remember')
      editor.keyDown({ key: 'Enter' }, 1)
      const text = editor.snapshot().text
      expect(text).toContain('</Tip>')
      expect(literals(root)).toBe(0)
      editor.undo(1)
      expect(editor.snapshot().text).toBe(source)
      editor.redo(1)
      expect(editor.snapshot().text).toBe(text)
      expect(reopen()).toBe(text)
      expect(literals(root)).toBe(0)
    },
  ))

test('real HTML blocks stay literal', () => {
  const blocks = [
    '- item\n\n  <div>\n  text\n  </div>\n',
    '> note\n\n</Tip>\n',
    '- item\n<div>x</div>\n',
  ]
  return blocks.reduce(
    (previous, source) =>
      previous.then(() =>
        note(source, ({ editor, root, reopen }) => {
          expect(editor.snapshot().text).toBe(source)
          expect(reopen()).toBe(source)
          expect(literals(root)).toBeGreaterThan(0)
        }),
      ),
    Promise.resolve(),
  )
})

test('HTML is shown as text and never becomes elements', () =>
  note('- <img src=x onerror=alert(1)>a\n</Tip>\n', ({ root }) => {
    expect(root.querySelector('img:not(.ProseMirror-separator)')).toBeNull()
  }))
