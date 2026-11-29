import { literals, note } from './note-harness'
import { expect, test } from 'vitest'
import { startsHTMLBlock } from '../src/html-syntax'

// An HTML block is shown as source without the outline other preserved
// Markdown has, and is saved as written.

const quiet = (root: HTMLElement) =>
  root.querySelectorAll('.inkkit-literal-markdown.inkkit-html-source').length

test.each([
  ['<Tip>', true],
  ['</Tip>', true],
  ['<Tip title="x">', true],
  ['<div>x</div>', true],
  ['<Steps>\n\n1. One\n', true],
  ['   <details>', true],
  ['<!-- note -->', true],
  ['<?php', true],
  ['<![CDATA[x]]>', true],
  ['<script>alert(1)</script>', true],
  ['<kbd>x</kbd> and [^x]', false],
  ['<Tip>text after</Tip>', false],
  ['A [^ref] x.', false],
  ['- item\n\n  <div>x</div>', false],
  ['    <div>indented code</div>', false],
  ['> <div>', false],
])('%j starts an HTML block: %s', (text, expected) =>
  expect(startsHTMLBlock(text)).toBe(expected),
)

test('an HTML block is quiet and saves byte for byte', () =>
  note(
    'Intro text.\r\n\r\n<Tip>\r\nRemember *this*\r\n</Tip>\r\n\r\nOutro.\r\n',
    ({ editor, root, reopen, errors }) => {
      const source = editor.snapshot().text
      expect(literals(root)).toBe(1)
      expect(quiet(root)).toBe(1)
      expect(root.querySelector('Tip')).toBeNull()
      expect(root.querySelector('em')).toBeNull()
      expect(editor.snapshot().dirty).toBe(false)
      expect(reopen()).toBe(source)
      expect(errors).toEqual([])
    },
  ))

test('an edit outside an HTML block leaves its bytes alone', () =>
  note(
    'Intro text.\n\n<Steps>\n\n1. One\n\n</Steps>\n\nOutro.\n',
    ({ editor, root, caretAfter, reopen }) => {
      caretAfter('Outro')
      editor.insertText('!', 1)
      expect(editor.snapshot().text).toBe(
        'Intro text.\n\n<Steps>\n\n1. One\n\n</Steps>\n\nOutro!.\n',
      )
      caretAfter('Intro')
      editor.insertText('?', 1)
      expect(reopen()).toBe(
        'Intro? text.\n\n<Steps>\n\n1. One\n\n</Steps>\n\nOutro!.\n',
      )
      expect(quiet(root)).toBe(2)
    },
  ))

test('other preserved Markdown keeps its outline', () =>
  note(
    'Note[^x] here.\n\n| A | B |\n| - | - |\n| x | y | z |\n',
    ({ root }) => {
      expect(literals(root)).toBe(2)
      expect(quiet(root)).toBe(0)
    },
  ))

test('editing the first line reads the block again as formatted text', () =>
  note('<Tip>\nHello\n</Tip>\n', ({ editor, root, caretAfter }) => {
    expect(quiet(root)).toBe(1)
    caretAfter('<Tip>')
    editor.insertText(' text', 1)
    expect(editor.snapshot().text).toBe('<Tip> text\nHello\n</Tip>\n')
    expect(quiet(root)).toBe(0)
    expect(literals(root)).toBe(0)
  }))

test('copying an HTML block gives its source as text', () =>
  note('<Tip onclick="alert(1)">\nHello\n</Tip>\n', async ({ editor }) => {
    const output = await editor.clipboardSnapshot('document')
    expect(output.text).toBe('<Tip onclick="alert(1)">\nHello\n</Tip>')
    const html = document.createElement('div')
    html.innerHTML = output.html
    expect(html.querySelector('Tip')).toBeNull()
    expect(html.textContent).toContain('<Tip onclick="alert(1)">')
  }))

test('an HTML block never becomes elements', () =>
  note(
    '<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n',
    ({ root }) => {
      expect(root.querySelector('img:not(.ProseMirror-separator)')).toBeNull()
      expect(root.querySelector('script')).toBeNull()
      expect(quiet(root)).toBeGreaterThan(0)
    },
  ))

test('the quiet mark follows its block through edits and caret moves', () =>
  note(
    'Intro text.\n\n<Tip>\n\nOutro.\n\n> <div>\n',
    ({ editor, root, caretAfter }) => {
      expect(quiet(root)).toBe(1)
      caretAfter('Outro')
      expect(quiet(root)).toBe(1)
      caretAfter('Intro')
      editor.insertText(' longer', 1)
      expect(quiet(root)).toBe(1)
      expect(root.querySelector('.inkkit-html-source')?.textContent).toBe(
        '<Tip>',
      )
      editor.undo(1)
      expect(quiet(root)).toBe(1)
    },
  ))
