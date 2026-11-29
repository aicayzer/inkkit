import { literals, note } from './note-harness'
import { expect, test } from 'vitest'

// Text in plain brackets keeps its spelling when its block is rewritten, as
// long as the brackets read back as the same text. Where they would turn into
// a link, a definition, a footnote or a task box, they stay escaped.

// A split encodes the space that starts its second half, which is separate
// behaviour; these tests compare everything else.
const withoutEncodedSpace = (text: string) => text.replaceAll('&#x20;', '')

interface Split {
  name: string
  source: string
  after: string
  saved: string
}

const splits: Split[] = [
  {
    name: 'a paragraph with brackets at its start',
    source: '[S1] starts the note and goes on.\n\nEnd.\n',
    after: 'starts',
    saved: '[S1] starts\n\nthe note and goes on.\n\nEnd.\n',
  },
  {
    name: 'a paragraph with brackets inside',
    source: 'Text [S1] then more words here.\n\nEnd.\n',
    after: 'then',
    saved: 'Text [S1] then\n\nmore words here.\n\nEnd.\n',
  },
  {
    name: 'a list item',
    source: '- [S1] item text\n- other\n',
    after: 'item',
    saved: '- [S1] item\n- text\n- other\n',
  },
  {
    name: 'adjacent citations',
    source: '[H][D] start of citations.\n\nEnd.\n',
    after: 'start',
    saved: '[H][D] start\n\nof citations.\n\nEnd.\n',
  },
  {
    name: 'brackets with a comma and a date',
    source: 'Intro [gh, 21 Nov] and a long tail of words after it.\n\nEnd.\n',
    after: 'Intro [gh, 21 Nov]',
    saved: 'Intro [gh, 21 Nov]\n\nand a long tail of words after it.\n\nEnd.\n',
  },
  {
    name: 'a nested list in a quote',
    source: '> - [S1] item text\n> - other\n\nEnd.\n',
    after: 'item',
    saved: '> - [S1] item\n> - text\n> - other\n\nEnd.\n',
  },
  {
    name: 'a nested list item',
    source: '1. One\n   - [S1] nested item text\n   - two\n',
    after: 'nested',
    saved: '1. One\n   - [S1] nested\n   - item text\n   - two\n',
  },
  {
    name: 'a task item with brackets after its box',
    source: '- [ ] [S1] task text here\n- other\n',
    after: 'task',
    saved: '- [ ] [S1] task\n- [ ] text here\n- other\n',
  },
  {
    name: 'CRLF line endings',
    source: '[S1] starts the note and goes on.\r\n\r\nEnd.\r\n',
    after: 'starts',
    saved: '[S1] starts\r\n\r\nthe note and goes on.\r\n\r\nEnd.\r\n',
  },
]

for (const { name, source, after, saved } of splits)
  test(`splitting ${name} keeps the brackets as written`, () =>
    note(source, ({ editor, caretAfter, reopen, root }) => {
      expect(literals(root)).toBe(0)
      caretAfter(after)
      editor.keyDown({ key: 'Enter' }, 1)
      const text = editor.snapshot().text
      expect(withoutEncodedSpace(text)).toBe(withoutEncodedSpace(saved))
      expect(reopen()).toBe(text)
      expect(literals(root)).toBe(0)
      expect(root.querySelector('a')).toBeNull()
    }))

// The second half of each split starts with the brackets, so the editor
// writes them anew, where a definition, link, footnote or task box could form.
const escaped: Array<[string, string, string, string]> = [
  [
    'a definition',
    'Intro \\[S1]: /x and more text to follow.\n\nEnd.\n',
    'Intro ',
    'Intro\n\n\\[S1]: /x and more text to follow.\n\nEnd.\n',
  ],
  [
    'a link',
    'Intro \\[S1](/x) and more text to follow.\n\nEnd.\n',
    'Intro ',
    'Intro\n\n\\[S1](/x) and more text to follow.\n\nEnd.\n',
  ],
  [
    'a footnote',
    'Intro \\[^1] and more text to follow.\n\nEnd.\n',
    'Intro ',
    'Intro\n\n\\[^1] and more text to follow.\n\nEnd.\n',
  ],
  [
    'a task box',
    '- Intro \\[x] and more text to follow.\n- other\n',
    'Intro ',
    '- Intro\n- \\[x] and more text to follow.\n- other\n',
  ],
  [
    'a callout',
    '> Intro \\[!note] and more text to follow.\n',
    'Intro ',
    '> Intro\n>\n> \\[!note] and more text to follow.\n',
  ],
  [
    'a wiki link',
    'Intro \\[[S1]] and more text to follow.\n\nEnd.\n',
    'Intro ',
    'Intro\n\n\\[[S1]] and more text to follow.\n\nEnd.\n',
  ],
]

for (const [name, source, after, saved] of escaped)
  test(`splitting before brackets that would read as ${name} keeps them escaped`, () =>
    note(source, ({ editor, caretAfter, reopen, root }) => {
      caretAfter(after)
      editor.keyDown({ key: 'Enter' }, 1)
      const text = editor.snapshot().text
      expect(withoutEncodedSpace(text)).toBe(withoutEncodedSpace(saved))
      expect(reopen()).toBe(text)
      expect(root.querySelector('a, input')).toBeNull()
      expect(root.querySelector('.inkkit-reference-definition')).toBeNull()
    }))

test('brackets with a definition of the same label stay escaped when rewritten', () =>
  note(
    '\\[S1] starts the note and goes on.\n\nSee [s1] there.\n\n[S1]: /x\n',
    ({ editor, caretAfter, reopen, root }) => {
      caretAfter('starts')
      editor.keyDown({ key: 'Enter' }, 1)
      const text = editor.snapshot().text
      expect(withoutEncodedSpace(text)).toBe(
        '\\[S1] starts\n\nthe note and goes on.\n\nSee [s1] there.\n\n[S1]: /x\n',
      )
      expect(reopen()).toBe(text)
      expect(root.querySelectorAll('a')).toHaveLength(1)
    },
  ))

test('an edit outside the brackets leaves their bytes alone, and so does saving unedited', () =>
  note(
    '[S1] starts [review: added. More] *here*.\r\n\r\n- Two [gh, 21 Nov]\n\nOther [H][D] end.\r\n',
    ({ editor, caretAfter }) => {
      const source = editor.snapshot().text
      expect(editor.snapshot().dirty).toBe(false)
      caretAfter('Other')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toBe(source.replace('Other', 'Other!'))
    },
  ))

test('undo and redo of a split restore the same bytes', () =>
  note(
    '[S1] starts the note and goes on.\n\nEnd.\n',
    ({ editor, caretAfter }) => {
      const source = editor.snapshot().text
      caretAfter('starts')
      editor.keyDown({ key: 'Enter' }, 1)
      const split = editor.snapshot().text
      expect(split.startsWith('[S1] starts\n\n')).toBe(true)
      editor.undo(1)
      expect(editor.snapshot().text).toBe(source)
      editor.redo(1)
      expect(editor.snapshot().text).toBe(split)
    },
  ))

// A definition inside a block InkKit keeps as source still gives its label a
// meaning when the document is read again, so the brackets stay escaped.
const insideLiterals: Array<[string, string]> = [
  ['a quote', 'Intro then \\[S1] more words.\n\n> [S1]: /x\n> <div>y</div>\n'],
  [
    'a list item',
    'Intro then \\[S1] more words.\n\n- [S1]: /x\n  <div>y</div>\n',
  ],
  ['a list', 'Intro then \\[S1] more words.\n\n- [S1]: /x\n- <div>y</div>\n'],
  [
    'a quote with an indent and different case',
    'Intro then \\[S1] more words.\n\n>   [s1]: /x\n> <div>y</div>\n',
  ],
]

for (const [name, source] of insideLiterals)
  test(`brackets with a definition of the same label inside ${name} kept as source stay escaped`, () =>
    note(source, ({ editor, caretAfter, reopen, errors }) => {
      caretAfter('then')
      editor.keyDown({ key: 'Enter' }, 1)
      expect(errors).toEqual([])
      const text = editor.snapshot().text
      expect(text.startsWith('Intro then\n\n')).toBe(true)
      expect(text).toContain('\\[S1]')
      expect(text.endsWith(source.slice(source.indexOf('\n\n') + 2))).toBe(true)
      expect(reopen()).toBe(text)
    }))

const insideQuote = '> [S2]: /x\n> <div>y</div>\n'

test('brackets stay plain beside a block kept as source that defines another label', () =>
  note(
    `Intro then [S1] more words.\n\n${insideQuote}`,
    ({ editor, caretAfter, reopen, errors }) => {
      caretAfter('then')
      editor.keyDown({ key: 'Enter' }, 1)
      expect(errors).toEqual([])
      const text = editor.snapshot().text
      expect(withoutEncodedSpace(text)).toBe(
        `Intro then\n\n[S1] more words.\n\n${insideQuote}`,
      )
      expect(reopen()).toBe(text)
    },
  ))
