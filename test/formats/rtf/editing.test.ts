import { describe, expect, test } from 'vitest'
import type { FormatCommand, RichTextMark } from '../../../src/core'
import {
  doc,
  fixtures,
  para,
  rich,
  richSnapshot,
  select,
  text,
  type,
  withRichEditor,
} from './harness'

const t = (value: string, ...marks: RichTextMark[]) =>
  marks.length
    ? { type: 'text' as const, text: value, marks }
    : { type: 'text' as const, text: value }

describe('typing in an RTF document', () => {
  test('brackets pair when the host turns pairing on, and not when it is off', async () => {
    await withRichEditor(
      { textInput: { pairBrackets: true } },
      ({ editor }) => {
        editor.loadDocument(rich(doc(para('Hello'))))
        select(editor, 'Hello', { caret: 'end' })
        type(editor, ' (')
        expect(richSnapshot(editor).document).toEqual(doc(para('Hello ()')))
        type(editor, 'a [b')
        expect(richSnapshot(editor).document).toEqual(
          doc(para('Hello (a [b])')),
        )
        type(editor, ']) "c"')
        expect(richSnapshot(editor).document).toEqual(
          doc(para('Hello (a [b]) "c"')),
        )
      },
    )
    await withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('Hello'))))
      select(editor, 'Hello', { caret: 'end' })
      type(editor, ' (')
      expect(richSnapshot(editor).document).toEqual(doc(para('Hello (')))
    })
  })

  test('typed text saves, marks the document dirty and counts revisions', () =>
    withRichEditor({}, ({ editor, changes }) => {
      editor.loadDocument(rich(doc(para('Hello'))))
      select(editor, 'Hello', { caret: 'end' })
      type(editor, ' world')
      const snapshot = richSnapshot(editor)
      expect(snapshot.document).toEqual(doc(para('Hello world')))
      expect(snapshot.dirty).toBe(true)
      expect(snapshot.revision).toBe(6)
      expect(changes).toHaveLength(6)
      expect(changes.at(-1)).toEqual(snapshot)
    }))

  test('undo returns to the loaded document, which is clean again, and redo reapplies', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(fixtures['textedit-marks']!))
      select(editor, 'Plain', { caret: 'end' })
      type(editor, '!')
      expect(richSnapshot(editor).dirty).toBe(true)
      expect(editor.undo()).toBe(true)
      expect(richSnapshot(editor)).toMatchObject({
        document: fixtures['textedit-marks'],
        dirty: false,
      })
      expect(editor.redo()).toBe(true)
      expect(richSnapshot(editor).dirty).toBe(true)
    }))

  test('a line break saves as a break', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('ab'))))
      select(editor, 'a', { caret: 'end' })
      const { generation } = editor.commandState()
      expect(editor.keyDown({ key: 'Enter', shiftKey: true }, generation)).toBe(
        true,
      )
      expect(richSnapshot(editor).document).toEqual(
        doc(para('a', { type: 'break' }, 'b')),
      )
    }))

  test('Enter splits the paragraph, keeping its alignment', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(
        rich(doc({ type: 'paragraph', align: 'center', content: [t('ab')] })),
      )
      select(editor, 'a', { caret: 'end' })
      const { generation } = editor.commandState()
      editor.keyDown({ key: 'Enter' }, generation)
      expect(richSnapshot(editor).document).toEqual(
        doc(
          { type: 'paragraph', align: 'center', content: [t('a')] },
          { type: 'paragraph', align: 'center', content: [t('b')] },
        ),
      )
    }))

  test('typed text joins the marks around it, and decomposed input saves as NFC', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para(t('bold', { type: 'bold' })))))
      select(editor, 'bold', { caret: 'end' })
      type(editor, 'é')
      expect(richSnapshot(editor).document).toEqual(
        doc(para(t('boldé', { type: 'bold' }))),
      )
    }))

  test('a read-only document refuses typing and keeps its content', () =>
    withRichEditor({ editable: false }, ({ editor }) => {
      editor.loadDocument(rich(doc(para('Fixed'))))
      expect(() =>
        editor.insertText('x', editor.commandState().generation),
      ).toThrow(expect.objectContaining({ code: 'read-only' }))
      expect(editor.commandState().commands.format.bold).toBe(false)
      expect(richSnapshot(editor).document).toEqual(doc(para('Fixed')))
    }))
})

describe('marks', () => {
  const each: [FormatCommand, RichTextMark][] = [
    ['bold', { type: 'bold' }],
    ['italic', { type: 'italic' }],
    ['underline', { type: 'underline' }],
    ['strikethrough', { type: 'strikethrough' }],
    ['superscript', { type: 'superscript' }],
    ['subscript', { type: 'subscript' }],
    ['code', { type: 'code' }],
  ]
  for (const [command, mark] of each)
    test(`${command} applies and removes`, () =>
      withRichEditor({}, ({ editor }) => {
        editor.loadDocument(rich(doc(para('one two three'))))
        select(editor, 'two')
        expect(editor.commandState().commands.format[command]).toBe(true)
        expect(editor.format(command)).toBe(true)
        expect(richSnapshot(editor).document).toEqual(
          doc(para('one ', t('two', mark), ' three')),
        )
        select(editor, 'two')
        expect(editor.format(command)).toBe(true)
        expect(richSnapshot(editor)).toMatchObject({
          document: doc(para('one two three')),
          dirty: false,
        })
      }))

  test('superscript replaces subscript', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para(t('x', { type: 'subscript' })))))
      select(editor, 'x')
      editor.format('superscript')
      expect(richSnapshot(editor).document).toEqual(
        doc(para(t('x', { type: 'superscript' }))),
      )
    }))

  test('a host key applies underline through the keymap', () =>
    withRichEditor({ keymap: { underline: ['Mod-u'] } }, ({ editor }) => {
      editor.loadDocument(rich(doc(para('under'))))
      select(editor, 'under')
      const { generation } = editor.commandState()
      expect(editor.keyDown({ key: 'u', metaKey: true }, generation)).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc(para(t('under', { type: 'underline' }))),
      )
    }))

  test('a link sets an address and drops underline from its run', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(
        rich(doc(para(t('site', { type: 'underline' }), ' more'))),
      )
      select(editor, 'site')
      expect(
        editor.format('link', { destination: 'https://example.com/' }),
      ).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc(
          para(
            t('site', { type: 'link', href: 'https://example.com/' }),
            ' more',
          ),
        ),
      )
    }))

  test('underline is unavailable on link text and does nothing there', () =>
    withRichEditor({}, ({ editor }) => {
      const loaded = doc(
        para('a ', t('link', { type: 'link', href: 'https://example.com/' })),
      )
      editor.loadDocument(rich(loaded))
      select(editor, 'link')
      expect(editor.commandState().commands.format.underline).toBe(false)
      expect(editor.format('underline')).toBe(false)
      expect(richSnapshot(editor)).toMatchObject({
        document: loaded,
        dirty: false,
      })
    }))

  test('underline over a link and plain text underlines only the plain text', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(
        rich(
          doc(
            para(
              'plain ',
              t('link', { type: 'link', href: 'https://example.com/' }),
            ),
          ),
        ),
      )
      select(editor, 'plain link')
      expect(editor.format('underline')).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc(
          para(
            t('plain ', { type: 'underline' }),
            t('link', { type: 'link', href: 'https://example.com/' }),
          ),
        ),
      )
    }))

  test('an unsafe link address is refused', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('click'))))
      select(editor, 'click')
      expect(() =>
        editor.format('link', { destination: 'javascript:alert(1)' }),
      ).toThrow(expect.objectContaining({ code: 'invalid-argument' }))
      expect(richSnapshot(editor).dirty).toBe(false)
    }))
})

describe('alignment', () => {
  test('each alignment command sets the paragraphs the selection touches', () =>
    withRichEditor({}, ({ editor, states }) => {
      editor.loadDocument(rich(doc(para('one'), para('two'), para('three'))))
      select(editor, 'one\ntwo')
      expect(editor.format('alignCenter')).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc(
          { type: 'paragraph', align: 'center', content: [t('one')] },
          { type: 'paragraph', align: 'center', content: [t('two')] },
          para('three'),
        ),
      )
      expect(states.at(-1)?.caret.align).toBe('center')
      select(editor, 'two')
      expect(editor.format('alignRight')).toBe(true)
      select(editor, 'three')
      expect(editor.format('alignJustify')).toBe(true)
      select(editor, 'one')
      expect(editor.format('alignLeft')).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc(
          para('one'),
          { type: 'paragraph', align: 'right', content: [t('two')] },
          { type: 'paragraph', align: 'justify', content: [t('three')] },
        ),
      )
      expect(editor.format('alignLeft')).toBe(false)
      expect(editor.undo()).toBe(true)
      expect(editor.commandState().caret.align).toBe('center')
    }))

  test('a list item paragraph takes alignment, and a table cell does not', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(fixtures['textedit-table']!))
      select(editor, 'd')
      expect(editor.commandState().commands.format.alignCenter).toBe(false)
      expect(editor.format('alignCenter')).toBe(false)
      editor.loadDocument(rich(fixtures['textedit-lists']!))
      select(editor, 'nested a')
      expect(editor.format('alignRight')).toBe(true)
      const list = richSnapshot(editor).document.blocks[1] as {
        items: { blocks: { items: { blocks: { align?: string }[] }[] }[] }[]
      }
      expect(list.items[1]!.blocks[1]!.items[0]!.blocks[0]!.align).toBe('right')
    }))

  test('alignment is unavailable in Markdown', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument({
        documentId: 'md',
        generation: 1,
        format: 'md',
        text: 'Text\n',
      })
      const { format } = editor.commandState().commands
      expect([
        format.alignLeft,
        format.alignCenter,
        format.alignRight,
        format.alignJustify,
      ]).toEqual([false, false, false, false])
      expect(editor.format('alignCenter')).toBe(false)
      expect(editor.snapshot()).toMatchObject({ text: 'Text\n', dirty: false })
      expect(editor.commandState().caret.align).toBeUndefined()
    }))
})

describe('lists and tables', () => {
  test('Return in an item with continueLists off adds a line break, not a swallowed key', () =>
    withRichEditor({ textInput: { continueLists: false } }, ({ editor }) => {
      editor.loadDocument(rich(doc(para('ab'))))
      select(editor, 'ab')
      expect(editor.format('bulletList')).toBe(true)
      select(editor, 'a', { caret: 'end' })
      const { generation } = editor.commandState()
      expect(editor.keyDown({ key: 'Enter' }, generation)).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc({
          type: 'list',
          ordered: false,
          items: [{ blocks: [para('a', { type: 'break' }, 'b')] }],
        }),
      )
    }))

  test('Return in an item with continueLists on starts the next item', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('ab'))))
      select(editor, 'ab')
      editor.format('bulletList')
      select(editor, 'a', { caret: 'end' })
      const { generation } = editor.commandState()
      expect(editor.keyDown({ key: 'Enter' }, generation)).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc({
          type: 'list',
          ordered: false,
          items: [{ blocks: [para('a')] }, { blocks: [para('b')] }],
        }),
      )
    }))

  test('a bullet list wraps a paragraph, and indent and outdent nest an item', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('one'), para('two'))))
      select(editor, 'one\ntwo')
      expect(editor.format('bulletList')).toBe(true)
      select(editor, 'two', { caret: 'end' })
      const { generation } = editor.commandState()
      expect(editor.keyDown({ key: 'Tab' }, generation)).toBe(true)
      expect(richSnapshot(editor).document).toEqual(
        doc({
          type: 'list',
          ordered: false,
          items: [
            {
              blocks: [
                para('one'),
                {
                  type: 'list',
                  ordered: false,
                  items: [{ blocks: [para('two')] }],
                },
              ],
            },
          ],
        }),
      )
      expect(editor.keyDown({ key: 'Tab', shiftKey: true }, generation)).toBe(
        true,
      )
      expect(richSnapshot(editor).document).toEqual(
        doc({
          type: 'list',
          ordered: false,
          items: [{ blocks: [para('one')] }, { blocks: [para('two')] }],
        }),
      )
    }))

  test('an ordered list keeps its start through edits', () =>
    withRichEditor({}, ({ editor }) => {
      const list = {
        type: 'list' as const,
        ordered: true,
        start: 4,
        items: [{ blocks: [para('four')] }],
      }
      editor.loadDocument(rich(doc(list)))
      select(editor, 'four', { caret: 'end' })
      type(editor, '!')
      expect(richSnapshot(editor).document).toEqual(
        doc({ ...list, items: [{ blocks: [para('four!')] }] }),
      )
    }))

  test('a table row added after the first keeps the first row first', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(fixtures['textedit-table']!))
      select(editor, 'H1', { caret: 'end' })
      expect(editor.table('addRowAfter')).toBe(true)
      expect(editor.commandState().commands.table.alignCenter).toBe(false)
      const table = richSnapshot(editor).document.blocks[1] as {
        rows: unknown[][]
      }
      expect(table.rows).toHaveLength(4)
      expect(table.rows[1]).toEqual([{ content: [] }, { content: [] }])
      select(editor, 'c', { caret: 'end' })
      type(editor, 'ell')
      expect(JSON.stringify(richSnapshot(editor).document)).toContain('"cell"')
    }))

  describe('table commands agree with commandState in a rich-text document', () => {
    const commands = [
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
    ] as const
    const cells = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']
    const sizes: Record<string, string[]> = {
      'the textedit table': ['H1', 'c'],
      'a header-only table': ['a', 'b'],
    }
    const grid = (...rows: string[][]) => ({
      type: 'table' as const,
      rows: rows.map((row) => row.map((value) => ({ content: [t(value)] }))),
    })
    const tables = {
      'the textedit table': () => fixtures['textedit-table']!,
      'a header-only table': () => doc(para('Before'), grid(['a', 'b'])),
      'a plain 3 by 3 table': () =>
        doc(
          para('Before'),
          grid(['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']),
        ),
    }
    test('addColumnBefore in a header-only table adds a header cell and saves', () =>
      withRichEditor({}, ({ editor }) => {
        editor.loadDocument(rich(doc(para('Before'), grid(['a', 'b']))))
        select(editor, 'a', { caret: 'end' })
        expect(editor.table('addColumnBefore')).toBe(true)
        expect(richSnapshot(editor).document).toEqual(
          doc(para('Before'), {
            type: 'table',
            rows: [
              [{ content: [] }, { content: [t('a')] }, { content: [t('b')] }],
            ],
          }),
        )
      }))
    for (const [name, make] of Object.entries(tables))
      for (const command of commands)
        for (const cell of sizes[name] ?? cells)
          test(`${command} in ${name} at ${cell} matches commandState`, () =>
            withRichEditor({}, ({ editor }) => {
              editor.loadDocument(rich(make()))
              select(editor, cell, { caret: 'end' })
              const reported = editor.commandState().commands.table[command]
              const before = JSON.stringify(richSnapshot(editor).document)
              let applied: boolean | undefined
              let failure: unknown
              try {
                applied = editor.table(command)
              } catch (error) {
                failure = error
              }
              expect(failure).toBeUndefined()
              expect(applied).toBe(reported)
              if (!applied)
                expect(JSON.stringify(richSnapshot(editor).document)).toBe(
                  before,
                )
              else {
                const saved = richSnapshot(editor).document
                const shape = (document: unknown) => {
                  const table = (
                    document as {
                      blocks: { type: string; rows?: unknown[][] }[]
                    }
                  ).blocks.find((block) => block.type === 'table')
                  return table?.rows
                    ? [table.rows.length, table.rows[0]!.length]
                    : undefined
                }
                const grown = shape(saved)
                const was = shape(JSON.parse(before))
                if (command.startsWith('addRow'))
                  expect(grown).toEqual([was![0]! + 1, was![1]])
                if (command.startsWith('addColumn'))
                  expect(grown).toEqual([was![0], was![1]! + 1])
                editor.loadDocument(rich(saved))
                expect(richSnapshot(editor).document).toEqual(saved)
              }
            }))
  })

  test('the column menu offers no alignment in a rich-text document', () =>
    withRichEditor({}, ({ editor, root }) => {
      const align = () => [
        ...root.querySelectorAll<HTMLButtonElement>(
          'button[data-inkkit-command^="align"]',
        ),
      ]
      editor.loadDocument(rich(fixtures['textedit-table']!))
      select(editor, 'H1', { caret: 'end' })
      expect(align()).toHaveLength(3)
      expect(align().every((button) => button.hidden)).toBe(true)
      editor.loadDocument(text('md', '| a | b |\n| - | - |\n| 1 | 2 |\n'))
      select(editor, 'a', { caret: 'end' })
      expect(align()).toHaveLength(3)
      expect(align().some((button) => button.hidden)).toBe(false)
    }))

  describe('a table cannot grow past what the host converter reads back', () => {
    const cells = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        content: index ? [] : [{ type: 'text' as const, text: 'first' }],
      }))
    const table = (rows: number, columns: number) =>
      doc({
        type: 'table',
        rows: Array.from({ length: rows }, () => cells(columns)),
      })

    test('columns', () =>
      withRichEditor({}, ({ editor }) => {
        const wide = table(1, 1000)
        editor.loadDocument(rich(wide))
        select(editor, 'first', { caret: 'end' })
        const generation = editor.commandState().generation
        const { table: commands } = editor.commandState().commands
        expect(commands.addColumnAfter).toBe(false)
        expect(commands.addColumnBefore).toBe(false)
        expect(commands.addRowAfter).toBe(true)
        expect(editor.table('addColumnAfter')).toBe(false)
        expect(editor.table('addColumnBefore')).toBe(false)
        expect(richSnapshot(editor).document).toEqual(wide)
        expect(editor.commandState().generation).toBe(generation)
        expect(editor.table('addRowAfter')).toBe(true)
        expect(
          (richSnapshot(editor).document.blocks[0] as { rows: unknown[] }).rows,
        ).toHaveLength(2)
      }))

    test(
      'cells',
      () =>
        withRichEditor({}, ({ editor }) => {
          const full = table(100, 1000)
          editor.loadDocument(rich(full))
          select(editor, 'first', { caret: 'end' })
          const generation = editor.commandState().generation
          const { table: commands } = editor.commandState().commands
          expect(commands.addRowAfter).toBe(false)
          expect(commands.addRowBefore).toBe(false)
          expect(commands.addColumnAfter).toBe(false)
          expect(editor.table('addRowAfter')).toBe(false)
          expect(editor.table('addRowBefore')).toBe(false)
          expect(richSnapshot(editor).document).toEqual(full)
          expect(editor.commandState().generation).toBe(generation)
        }),
      30_000,
    )
  })

  test('a table can be inserted', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('Before'))))
      select(editor, 'Before', { caret: 'end' })
      expect(editor.table('insert', { rows: 2, columns: 2 })).toBe(true)
      const blocks = richSnapshot(editor).document.blocks
      expect(blocks.some((block) => block.type === 'table')).toBe(true)
    }))
})

describe('what works as in Markdown formatted mode', () => {
  test('find and replace', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(
        rich(doc(para(t('cat', { type: 'bold' }), ' and cat'))),
      )
      expect(editor.find('cat')).toBe(true)
      expect(editor.replaceAll('cat', 'dog')).toBe(2)
      expect(richSnapshot(editor).document).toEqual(
        doc(para(t('dog', { type: 'bold' }), ' and dog')),
      )
    }))

  test('textSnapshot reads the text, and headings are empty', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(fixtures['textedit-layout']!))
      const readable = editor.textSnapshot()
      expect(readable.format).toBe('rtf')
      expect(readable.mode).toBe('formatted')
      expect(readable.text).toContain('Big Title')
      expect(editor.headings()).toEqual([])
    }))

  test('there is no source mode', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('a'))))
      expect(editor.setEditingMode('source')).toBe(false)
      expect(editor.editingMode).toBe('formatted')
      expect(editor.commandState().commands.replaceSource).toBe(false)
      expect(() => editor.replaceSource('x')).toThrow(
        expect.objectContaining({ code: 'invalid-argument' }),
      )
    }))

  test('a reload keeps the selection', () =>
    withRichEditor({}, ({ editor }) => {
      const first = rich(doc(para('alpha beta')))
      editor.loadDocument(first)
      select(editor, 'beta')
      editor.reloadDocument(
        rich(doc(para('alpha beta gamma'))),
        first.generation,
      )
      const readable = editor.textSnapshot()
      expect(
        readable.text.slice(readable.selection.from, readable.selection.to),
      ).toBe('beta')
      expect(richSnapshot(editor).dirty).toBe(false)
    }))

  test('a load in another format leaves no RTF behaviour behind', () =>
    withRichEditor({}, ({ editor }) => {
      editor.loadDocument(rich(doc(para('rich'))))
      editor.loadDocument({
        documentId: 'md',
        generation: 5000,
        format: 'md',
        text: '',
      })
      type(editor, '# ')
      expect(editor.snapshot()).toMatchObject({ format: 'md' })
      expect(editor.commandState().caret.block).toEqual({
        type: 'heading',
        level: 1,
      })
    }))
})

describe('the formatted surface names the format', () => {
  test('an RTF document is a rich text editor, and Markdown keeps its name', () =>
    withRichEditor({}, ({ editor, root }) => {
      const label = () =>
        root.querySelector('.ProseMirror')?.getAttribute('aria-label')
      editor.loadDocument(rich(doc(para('a'))))
      expect(label()).toBe('Rich text editor')
      editor.loadDocument({
        documentId: 'md',
        generation: 9000,
        format: 'md',
        text: 'a',
      })
      expect(label()).toBe('Formatted Markdown editor')
    }))

  test('a host label replaces it', () =>
    withRichEditor(
      { labels: { richTextEditor: 'Document' } },
      ({ editor, root }) => {
        editor.loadDocument(rich(doc(para('a'))))
        expect(
          root.querySelector('.ProseMirror')?.getAttribute('aria-label'),
        ).toBe('Document')
      },
    ))
})

test('alignment shortcuts run the command of the same name', () =>
  withRichEditor(
    {
      keymap: {
        alignLeft: ['Mod-Alt-l'],
        alignCenter: ['Mod-Alt-c'],
        alignRight: ['Mod-Alt-r'],
        alignJustify: ['Mod-Alt-j'],
      },
    },
    ({ editor }) => {
      editor.loadDocument(rich(doc(para('Text'))))
      select(editor, 'Text')
      const { generation } = editor.commandState()
      for (const [key, align] of [
        ['c', 'center'],
        ['r', 'right'],
        ['j', 'justify'],
        ['l', undefined],
      ] as const) {
        expect(
          editor.keyDown({ key, metaKey: true, altKey: true }, generation),
        ).toBe(true)
        expect(richSnapshot(editor).document.blocks[0]).toEqual(
          align
            ? { type: 'paragraph', align, content: [t('Text')] }
            : para('Text'),
        )
      }
    },
  ))
