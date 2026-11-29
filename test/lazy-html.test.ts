import { literals, note } from './note-harness'
import { expect, test } from 'vitest'
import { TextSelection } from '@milkdown/kit/prose/state'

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

// CommonMark keeps a line of text after the tag line in the same paragraph. micromark reads it
// outside the quote or list, so the tag is not moved and the block stays as it was.
const continued = [
  '> item\n</Tip>\nmore\n',
  '- item\n</Tip>\nmore text\n',
  '> item\n</Tip>\n    code\n',
  '> item\n</Tip>\n[a]: /x\n',
  '> item\n</Tip>\nmore\n===\n',
]

for (const source of continued)
  test(`text after a tag line keeps the block literal and saves unchanged: ${JSON.stringify(source)}`, () =>
    note(source, ({ editor, root, reopen, errors }) => {
      expect(literals(root)).toBeGreaterThan(0)
      expect(editor.snapshot().text).toBe(source)
      expect(editor.snapshot().dirty).toBe(false)
      expect(reopen()).toBe(source)
      expect(errors).toEqual([])
    }))

// A block that interrupts a paragraph, or a blank line, ends it, so the tag stays joined.
for (const source of [
  '> item\n</Tip>\n# Heading\n',
  '> item\n</Tip>\n\nmore\n',
  '- item\n</Tip>\n- two\n',
  '- item\n</Tip>\n---\n',
])
  test(`a tag line before a block that interrupts a paragraph stays inline: ${JSON.stringify(source)}`, () =>
    note(source, ({ editor, root, reopen }) => {
      expect(literals(root)).toBe(0)
      expect(editor.snapshot().text).toBe(source)
      expect(reopen()).toBe(source)
    }))

test('HTML is shown as text and never becomes elements', () =>
  note('- <img src=x onerror=alert(1)>a\n</Tip>\n', ({ root }) => {
    expect(root.querySelector('img:not(.ProseMirror-separator)')).toBeNull()
  }))

// A tag line may be indented, as commonmark.js reads it: the spaces belong to
// the text before the tag, so an indented closing tag still pairs as a mark.
const indented: Array<[string, string, string]> = [
  ['underline', '> a <u>b\n  </u>\n', 'underline'],
  ['superscript', '- a <sup>b\n  </sup>\n- two\n', 'superscript'],
]

for (const [name, source, mark] of indented)
  test(`an indented closing tag pairs as ${name} and saves unchanged`, () =>
    note(source, ({ editor, view, root, reopen, errors }) => {
      expect(literals(root)).toBe(0)
      const marked: string[] = []
      view.state.doc.descendants((node) => {
        if (node.marks.some((m) => m.type.name === mark))
          marked.push(node.isText ? node.text! : node.type.name)
      })
      expect(marked.filter((text) => text.trim() === 'b')).toEqual(['b'])
      expect(editor.snapshot().text).toBe(source)
      expect(reopen()).toBe(source)
      expect(errors).toEqual([])
    }))

// The spaces before a closing tag are not content of the mark. A mark that ends
// at a line break is refused on an edit in its paragraph, indented or not, and
// no edit moves the spaces after the tag.
for (const source of ['> a <u>b\n  </u>\n', '> a <u>b\n</u>\n'])
  test(`an edit before a mark closed on the next line is refused: ${JSON.stringify(source)}`, () =>
    note(source, ({ editor, caretAfter, reopen }) => {
      caretAfter('a ')
      expect(() => editor.insertText('!', 1)).toThrowError(
        expect.objectContaining({ code: 'preservation' }),
      )
      expect(editor.snapshot().text).toBe(source)
      expect(reopen()).toBe(source)
    }))

test('an indented tag keeps its spaces when text beside it is edited', () =>
  note('> a\n  <Tip>\n\nEnd.\n', ({ editor, caretAfter, root }) => {
    expect(literals(root)).toBe(0)
    caretAfter('End.')
    editor.insertText('!', 1)
    expect(editor.snapshot().text).toBe('> a\n  <Tip>\n\nEnd.!\n')
  }))

// Enter at the end of a line that has a tag line after it must not move the
// tag to the new item or quote paragraph, where it would start an HTML block.
// Where the ordinary split already reads back, as in a task item, it is kept.
interface Split {
  name: string
  source: string
  after: string
  // The text after Enter, or undefined where the edit is refused.
  saved?: string
  select?: number
}

const splitAtEnd: Split[] = [
  {
    name: 'a list item',
    source: '- item\n<Tip>\n- two\n',
    after: 'item',
    saved: '- item\n<Tip>\n- <br />\n- two\n',
  },
  {
    name: 'a quote',
    source: '> note\n<Tip>\n',
    after: 'note',
    saved: '> note\n<Tip>\n>\n> <br />\n',
  },
  {
    name: 'a closing tag',
    source: '- item\n</Tip>\n- two\n',
    after: 'item',
    saved: '- item\n</Tip>\n- <br />\n- two\n',
  },
  {
    name: 'CRLF lines',
    source: '- item\r\n<Tip>\r\n- two\r\n',
    after: 'item',
    saved: '- item\r\n<Tip>\r\n- <br />\r\n- two\r\n',
  },
  {
    name: 'lone CR lines',
    source: '- item\r<Tip>\r- two\r',
    after: 'item',
    saved: '- item\r<Tip>\r- <br />\r- two\r',
  },
  {
    name: 'an ordered list',
    source: '1. item\n<Tip>\n2. two\n',
    after: 'item',
    saved: '1. item\n<Tip>\n2. <br />\n2. two\n',
  },
  {
    name: 'a task item, where the ordinary split is kept',
    source: '- [ ] item\n<Tip>\n- [x] two\n',
    after: 'item',
    saved: '- [ ] item\n- [ ] <Tip>\n- [x] two\n',
  },
  {
    name: 'a done task item, where the ordinary split is kept',
    source: '- [x] item\n<Tip>\n- [ ] two\n',
    after: 'item',
    saved: '- [x] item\n- [ ] <Tip>\n- [ ] two\n',
  },
  {
    name: 'a nested list in a quote',
    source: '> - item\n> <Tip>\n> - two\n',
    after: 'item',
    saved: '> - item\n> <Tip>\n> - <br />\n> - two\n',
  },
  {
    name: 'a nested list with a lazy tag line',
    source: '> - item\n<Tip>\n> - two\n',
    after: 'item',
    saved: '> - item\n<Tip>\n> - <br />\n> - two\n',
  },
  {
    name: 'several tag lines',
    source: '- item\n  <Tip>\n  <b>\n- two\n',
    after: 'item',
    saved: '- item\n  <Tip>\n  <b>\n- <br />\n- two\n',
  },
  {
    name: 'a tag with attributes',
    source: '- item\n<Tip kind="a" open>\n- two\n',
    after: 'item',
    saved: '- item\n<Tip kind="a" open>\n- <br />\n- two\n',
  },
  {
    name: 'a caret before the end of the text, which the handler leaves alone',
    source: '- item\n<Tip>\n- two\n',
    after: 'it',
    saved: '- it\n- em\n  <Tip>\n- two\n',
  },
  {
    name: 'a selection, which the handler leaves alone',
    source: '- item\n<Tip>\n- two\n',
    after: 'it',
    select: 2,
  },
]

for (const { name, source, after, saved, select } of splitAtEnd)
  test(`Enter at the end of ${name} keeps the tag with it`, () =>
    note(source, ({ editor, view, caretAfter, reopen, root, errors }) => {
      caretAfter(after)
      if (select) {
        const { from } = view.state.selection
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, from, from + select),
          ),
        )
      }
      if (saved === undefined) {
        expect(() => editor.keyDown({ key: 'Enter' }, 1)).toThrowError(
          expect.objectContaining({ code: 'preservation' }),
        )
        expect(editor.snapshot().text).toBe(source)
        expect(reopen()).toBe(source)
        return
      }
      editor.keyDown({ key: 'Enter' }, 1)
      expect(errors).toEqual([])
      expect(editor.snapshot().text).toBe(saved)
      expect(literals(root)).toBe(0)
      editor.undo(1)
      expect(editor.snapshot().text).toBe(source)
      editor.redo(1)
      expect(reopen()).toBe(saved)
    }))
