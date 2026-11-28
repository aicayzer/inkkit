import { ctxOf, withFacade } from './editor-access'
import { expectFacadeSave } from './facade-preservation'
import { localEditsOf, withoutLocalEdits } from './preservation-access'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { parserCtx, remarkCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import {
  Fragment,
  Slice,
  type Node as ProseNode,
} from '@milkdown/kit/prose/model'
import { Transform, type Step } from '@milkdown/kit/prose/transform'
import type { Root } from 'mdast'
import { Preservation, PreservationError, crossCheck } from '../src/preserve'
import { withEditor } from './harness'
import { withoutTypedEndBlanks } from '../src/source'
import { blocks, definitions, snippets } from './preservation-documents'

// Saves `doc` twice: as typing does, and with local validation disabled, which
// serializes and reopens the whole document.
function compare(local: Preservation, full: Preservation, doc: ProseNode) {
  const fast = localEditsOf(local, doc)
  let whole: string | Error
  try {
    whole = full.serialize(doc)
  } catch (error) {
    whole = error as Error
  }
  return { fast, whole }
}

// What a reopened document must keep: structure, text, marks and targets.
const reopen = (doc: ProseNode) =>
  JSON.stringify(doc.toJSON(), (key, value) =>
    [
      'id',
      'label',
      'spread',
      'listPlaceholder',
      'marker',
      'authoredFence',
      'referenceContent',
      'referenceType',
    ].includes(key)
      ? undefined
      : value,
  )

function wholeOnly(ctx: Ctx, source: string): Preservation {
  return withoutLocalEdits(new Preservation(ctx, source))
}

test(
  'local validation saves exactly what whole-document preservation saves',
  () =>
    withFacade('x\n', (editor) => {
      const ctx = ctxOf(editor)
      const parse = ctx.get(parserCtx)
      let localSaves = 0
      const kinds = new Map<string, number>()
      for (
        let seed = 1;
        seed <= Number(process.env.PRESERVATION_LOCAL_SEEDS ?? 600);
        seed++
      ) {
        let state = seed
        const random = () =>
          (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
        const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]!
        const ending = random() < 0.3 ? '\r\n' : '\n'
        const parts = Array.from(
          { length: 3 + Math.floor(random() * 10) },
          (_, i) => pick(blocks)(i),
        )
        if (random() < 0.8)
          parts.splice(
            Math.floor(random() * parts.length),
            0,
            pick(definitions),
          )
        if (random() < 0.3) parts.push(...definitions)
        if (random() < 0.1) parts.unshift('---\ntitle: front\n---')
        const source =
          (random() < 0.1 ? '\uFEFF' : '') +
          parts.join('\n\n').replaceAll('\n', ending) +
          (random() < 0.8 ? ending : '')
        const local = new Preservation(ctx, source)
        const full = wholeOnly(ctx, source)
        let doc = parse(source)
        for (let step = 0; step < 4; step++) {
          const textblocks: Array<{
            node: ProseNode
            pos: number
            top: number
          }> = []
          doc.forEach((top, offset, index) => {
            if (top.isTextblock)
              textblocks.push({ node: top, pos: offset, top: index })
            top.descendants((node, pos) => {
              if (node.isTextblock)
                textblocks.push({ node, pos: offset + 1 + pos, top: index })
              return true
            })
          })
          if (!textblocks.length) break
          const target = pick(textblocks)
          const tr = new Transform(doc)
          const from =
            target.pos +
            1 +
            Math.floor(random() * (target.node.content.size + 1))
          const to = Math.min(
            target.pos + 1 + target.node.content.size,
            from + Math.floor(random() * 6),
          )
          const action = random()
          const schema = doc.type.schema
          const $target = doc.resolve(target.pos)
          try {
            if (action < 0.45) {
              const marks = doc.resolve(from).marks()
              tr.insert(from, schema.text(pick(snippets), marks))
            } else if (action < 0.65) tr.delete(from, to)
            else if (action < 0.72) tr.split(from)
            else if (action < 0.79) {
              if (
                $target.index() > 0 &&
                $target.parent.child($target.index() - 1).isTextblock
              )
                tr.join(target.pos)
              else tr.delete(from, to)
            } else if (action < 0.83)
              tr.replace(
                from,
                to,
                new Slice(
                  Fragment.from([
                    schema.nodes.paragraph!.create(null, schema.text('pasted')),
                    schema.nodes.paragraph!.create(
                      null,
                      schema.text('second [x]'),
                    ),
                  ]),
                  1,
                  1,
                ),
              )
            else if (action < 0.88 && to > from) {
              // Formatting commands leave spaces at a mark's edges outside
              // it, and Markdown can't hold them inside one.
              let start = from,
                end = to
              while (start < end && doc.textBetween(start, start + 1) === ' ')
                start++
              while (end > start && doc.textBetween(end - 1, end) === ' ') end--
              if (end > start)
                tr.addMark(
                  start,
                  end,
                  pick(
                    ['strong', 'emphasis', 'inlineCode'].map((name) =>
                      schema.marks[name]!.create(),
                    ),
                  ),
                )
            } else if (action < 0.93 && to > from)
              tr.removeMark(from, to, schema.marks.link!)
            else {
              const item = $target.node(-1)
              if (item?.type.name === 'list_item')
                tr.setNodeAttribute(
                  $target.before(-1),
                  'checked',
                  item.attrs.checked === null ? null : !item.attrs.checked,
                )
              else tr.insert(from, schema.text('y'))
            }
          } catch {
            continue
          }
          const before = doc
          doc = tr.doc
          // The editor saves its document without the spaces an edit leaves
          // at the end of a block; the facade does that itself.
          const saving = withoutTypedEndBlanks(doc, local.baseline)
          const { fast, whole } = compare(local, full, saving)
          if (fast === undefined) continue
          expectFacadeSave(
            editor,
            source,
            doc,
            fast,
            `seed ${seed} step ${step}`,
          )
          localSaves++
          const kind = doc.child(target.top).type.name
          if (!doc.child(target.top).eq(before.child(target.top)))
            kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
          expect(reopen(parse(fast)), `seed ${seed} step ${step}`).toBe(
            reopen(saving),
          )
          expect(
            whole,
            `seed ${seed} step ${step}: ${JSON.stringify(source)}`,
          ).toBe(fast)
        }
      }
      expect(localSaves).toBeGreaterThan(500)
      for (const kind of [
        'paragraph',
        'heading',
        'bullet_list',
        'ordered_list',
        'code_block',
        'table',
      ])
        expect(kinds.get(kind), kind).toBeGreaterThan(10)
    }),
  // Longer runs with more seeds.
  Math.max(120_000, Number(process.env.PRESERVATION_LOCAL_SEEDS ?? 600) * 100),
)

// Applies `edit` to the loaded document and saves it both ways.
function edited(
  ctx: Ctx,
  source: string,
  edit: (doc: ProseNode, tr: Transform) => void,
) {
  const doc = ctx.get(parserCtx)(source)
  const tr = new Transform(doc)
  edit(doc, tr)
  const { fast, whole } = compare(
    new Preservation(ctx, source),
    wholeOnly(ctx, source),
    tr.doc,
  )
  return {
    fast,
    whole,
    saved: () => new Preservation(ctx, source).serialize(tr.doc),
  }
}

// Position just after the first occurrence of `text` in the document.
function after(doc: ProseNode, text: string): number {
  let found = -1
  doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(text))
      found = pos + node.text!.indexOf(text) + text.length
    return found < 0
  })
  if (found < 0) throw Error(`No ${text}`)
  return found
}

const typing =
  (anchor: string, text: string) => (doc: ProseNode, tr: Transform) =>
    tr.insert(
      after(doc, anchor),
      doc.type.schema.text(text, doc.resolve(after(doc, anchor)).marks()),
    )

test.each([
  [
    'an inline link',
    'Intro\n\nSee [link](/t "T") for details.\n\nEnd\n',
    'details',
    'See [link](/t "T") for details!.',
  ],
  [
    'full, collapsed and shortcut references to a later definition',
    'A [full][ref] and [ref][] and [Ref] here.\r\n\r\n[ref]: /target\r\n',
    'here',
    'A [full][ref] and [ref][] and [Ref] here!.',
  ],
  [
    'a footnote definition elsewhere',
    'Text [link](/l) words.\n\n[^1]: Note [ref].\n\n[ref]: /r\n',
    'words',
    'Text [link](/l) words!.',
  ],
  [
    'a heading with a link',
    '# Title [l](/l) end\n\nBody\n',
    'end',
    '# Title [l](/l) end!',
  ],
  [
    'a typed bracket',
    'Words [l](/l) here.\n\n[x]: /x\n',
    'Words',
    'Words\\[x\\]! [l](/l) here.',
  ],
  [
    'a table cell',
    '| A | B |\n| - | - |\n| [c](/c) | d |\n\nEnd\n',
    'd',
    '| A | B |\n| - | - |\n| [c](/c) | d\\|! |',
  ],
  [
    'code that now contains its fence',
    'Intro\n\n```ts\nconst a = "<b>";\n```\n\nEnd\n',
    '"<b>";',
    '````ts\nconst a = "<b>";\n```\n````',
  ],
])('typing beside %s validates the block alone', (_, source, anchor, block) =>
  withEditor('x\n', (editor) => {
    const text =
      _ === 'a typed bracket'
        ? '[x]!'
        : _ === 'a table cell'
          ? '|!'
          : _ === 'code that now contains its fence'
            ? '\n```'
            : '!'
    const { fast, whole } = edited(editor.ctx, source, typing(anchor, text))
    expect(fast).toBeDefined()
    expect(fast).toBe(whole)
    const ending = source.includes('\r\n') ? '\r\n' : '\n'
    expect(fast).toContain(block.replaceAll('\n', ending))
  }),
)

test.each([
  [
    'a definition inside a quote',
    'Text [l](/l) words.\n\n> [q]: /q\n',
    'words',
  ],
  ['inline HTML', 'Text <b>bold</b> [l](/l) words.\n', 'words'],
  ['an HTML comment', 'Text <!-- note --> words.\n', 'words'],
  ['an Obsidian comment', 'Text %%note%% words.\n', 'words'],
  ['an autolink', 'Text <https://example.com> words.\n', 'words'],
])('typing beside %s keeps the whole-document path', (_, source, anchor) =>
  withEditor('x\n', (editor) => {
    const { fast, whole } = edited(editor.ctx, source, typing(anchor, '!'))
    expect(fast).toBeUndefined()
    expect(typeof whole).toBe('string')
  }),
)

// The list must be long for local validation to matter, and the whole-document
// save it is compared with is the slow path, so this takes seconds on a slow
// runner.
test(
  'typing in one item of a long CRLF task list validates that item alone',
  () =>
    withEditor('x\n', (editor) => {
      const items = Array.from(
        { length: 2000 },
        (_, i) => `* [ ] Task ${i} [link](/t/${i})  `,
      )
      const source = items.join('\r\n') + '\r\n'
      const { fast, whole } = edited(
        editor.ctx,
        source,
        typing('Task 1000', ' typed'),
      )
      expect(fast).toBe(source.replace('Task 1000 ', 'Task 1000 typed '))
      expect(whole).toBe(fast)
    }),
  30_000,
)

test.each([
  [
    'an ordered item',
    '1) one\n2) two\n3) three [l](/l)\n',
    'three',
    '3) three! [l](/l)',
  ],
  [
    'an indented item with a lazy line',
    'Intro\n\n  - one\n  - two [l](/l)\nlazy line\n  - three\n',
    'lazy',
    '  - two [l](/l)\nlazy! line',
  ],
  [
    'a nested item',
    '- one\n    + nested [l](/l)\n    + more\n- two\n',
    'nested',
    '    + nested! [l](/l)',
  ],
  [
    'a wide item with a second paragraph',
    '1.  wide [l](/l)\n    more text\n\n    second\n2.  next\n',
    'second',
    '    second!',
  ],
])('typing in %s validates it alone', (_, source, anchor, block) =>
  withEditor('x\n', (editor) => {
    const { fast, whole } = edited(editor.ctx, source, typing(anchor, '!'))
    expect(fast).toBeDefined()
    expect(fast).toBe(whole)
    expect(fast).toContain(block)
  }),
)

test('a deletion that would start a nested list in an item is refused', () =>
  withEditor('x\n', (editor) => {
    const source = '1.  wide [l](/l)\n    b - c\n2.  next\n'
    const { fast, saved } = edited(editor.ctx, source, (doc, tr) =>
      tr.delete(after(doc, 'b - c') - 5, after(doc, 'b - c') - 3),
    )
    expect(fast).toBeUndefined()
    expect(saved).toThrow(PreservationError)
  }))

// The position at the start of the textblock that holds `text`.
function blockStart(doc: ProseNode, text: string): number {
  let found = -1
  doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent.startsWith(text))
      found = pos
    return found < 0
  })
  if (found < 0) throw Error(`No ${text}`)
  return found
}

test.each([
  [
    'two paragraphs of a wide item joined',
    '-   First para [l](/l)\n\n    Second para\n\n  Not in list\n',
    'Second para',
  ],
  [
    'two paragraphs of a tab item joined',
    '-\tFirst [l](/l)\n\n\tSecond\n  - Sibling\n',
    'Second',
  ],
  [
    'two paragraphs of a numbered item joined',
    '1. First [l](/l)\n\n2. Second step\n\n   More detail\n3. Third\n',
    'More detail',
  ],
])('%s keeps the whole-document path', (_, source, second) =>
  withEditor('x\n', (editor) => {
    const { fast, saved } = edited(editor.ctx, source, (doc, tr) =>
      tr.join(blockStart(doc, second)),
    )
    expect(fast).toBeUndefined()
    let text: string | undefined
    try {
      text = saved()
    } catch (error) {
      expect(error).toBeInstanceOf(PreservationError)
    }
    if (text !== undefined) expect(text).toContain(source.slice(0, 4))
  }),
)

test('a paragraph split inside an item keeps the whole-document path', () =>
  withEditor('x\n', (editor) => {
    const source = '-   One [l](/l) two\n\n  Not in list\n'
    const { fast } = edited(editor.ctx, source, (doc, tr) =>
      tr.split(after(doc, 'One')),
    )
    expect(fast).toBeUndefined()
  }))

test('emptying the first line of an item keeps the whole-document path', () =>
  withEditor('x\n', (editor) => {
    const source = '- one [l](/l)\n- two\n\n  Indented\n'
    const { fast } = edited(editor.ctx, source, (doc, tr) =>
      tr.delete(after(doc, 'two') - 3, after(doc, 'two')),
    )
    expect(fast).toBeUndefined()
  }))

test('code that supplies a closing front matter line is not validated alone', () =>
  withEditor('x\n', (editor) => {
    const source = '---\n\nIntro\n\n```\ncode\n```\n'
    const { fast, whole } = edited(editor.ctx, source, typing('code', '\n---'))
    expect(fast).toBeUndefined()
    expect(whole).toBe('***\n\nIntro\n\n```\ncode\n---\n```\n')
  }))

test('adjacent edits that resemble each other’s originals keep whole-document pairing', () =>
  withEditor('x\n', (editor) => {
    const source = 'x [l](/l)\n\nhello world, [l](/l) again\n\nEnd\n'
    const { fast, whole } = edited(editor.ctx, source, (doc, tr) => {
      const second = doc.child(0).nodeSize
      tr.replaceWith(
        second + 1,
        second + doc.child(1).nodeSize - 1,
        doc.type.schema.text('y'),
      )
      tr.replaceWith(1, doc.child(0).nodeSize - 1, doc.child(1).content)
    })
    expect(fast).toBeUndefined()
    expect(typeof whole).toBe('string')
  }))

test('an edit in a CRLF list keeps the continuation lines of other items', () =>
  withEditor('x\n', (editor) => {
    const source =
      '- one [l](/l)\r\n- two\r\n  continued\r\n- three\r\n\r\nEnd\r\n'
    const { whole } = edited(editor.ctx, source, (doc, tr) => {
      typing('one', '!')(doc, tr)
      tr.insert(tr.doc.content.size - 1, doc.type.schema.text('!'))
    })
    expect(whole).toBe(source.replace('one', 'one!').replace('End', 'End!'))
  }))

// The blocks a move reorders among themselves.
const movable = new Set([
  'doc',
  'bullet_list',
  'ordered_list',
  'blockquote',
  'inkkit_callout',
  'footnote_definition',
])

// Swaps two neighbors in the note, a list, a quote, a callout or a footnote,
// as a block move does, and returns the blocks it carried.
function swap(
  doc: ProseNode,
  tr: Transform,
  random: () => number,
): ProseNode[] | undefined {
  const containers: Array<{ node: ProseNode; start: number }> = []
  if (doc.childCount > 1) containers.push({ node: doc, start: 0 })
  doc.descendants((node, pos) => {
    if (movable.has(node.type.name) && node.childCount > 1)
      containers.push({ node, start: pos + 1 })
    return node.type.name !== 'table'
  })
  if (!containers.length) return undefined
  const { node, start } = containers[Math.floor(random() * containers.length)]!
  const index = Math.floor(random() * (node.childCount - 1))
  let from = start
  for (let at = 0; at < index; at++) from += node.child(at).nodeSize
  const carried = [node.child(index + 1), node.child(index)]
  tr.replaceWith(
    from,
    from + carried[0]!.nodeSize + carried[1]!.nodeSize,
    Fragment.from(carried),
  )
  return carried
}

// Each top-level block's source in `text`, when it reads as `count` blocks,
// and the text after the last.
function blockSources(
  ctx: Ctx,
  text: string,
  count: number,
): { blocks: string[]; tail: string } | undefined {
  const body = text.replace(/^\uFEFF/, '')
  const tree = ctx.get(remarkCtx).parse(body) as Root
  if (tree.children.length !== count || !count) return undefined
  return {
    blocks: tree.children.map((node) =>
      body.slice(node.position!.start.offset, node.position!.end.offset),
    ),
    tail: body.slice(tree.children.at(-1)!.position!.end.offset),
  }
}

// The serializer moves are compared with: by default this one without the
// record of moved blocks, which is every other edit's path. Set
// INKKIT_PRESERVE_REFERENCE to a copy of another version's `preserve.ts`,
// such as `main`'s, to compare with that.
const reference = process.env.INKKIT_PRESERVE_REFERENCE
  ? (
      (await import(
        pathToFileURL(process.env.INKKIT_PRESERVE_REFERENCE).href
      )) as {
        Preservation: typeof Preservation
      }
    ).Preservation
  : Preservation

// Each seed saves its note a dozen times, with and without the record of
// moves, so this test has its own smaller default sample.
const seeds = Number(process.env.PRESERVATION_STRUCTURAL_SEEDS ?? 300)

test(
  'block moves save wherever saving without them does, and leave other blocks as it does',
  () =>
    withEditor('x\n', (editor) => {
      const ctx = editor.ctx
      let compared = 0
      let checked = 0
      let carriedBlocks = 0
      let keptSource = 0
      for (let seed = 1; seed <= seeds; seed++) {
        let state = seed
        const random = () =>
          (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
        const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]!
        const ending = random() < 0.3 ? '\r\n' : '\n'
        const parts = Array.from(
          { length: 3 + Math.floor(random() * 10) },
          (_, i) => pick(blocks)(i),
        )
        // Copies of a block, in another spelling or the same.
        if (random() < 0.3)
          parts.push(
            pick(['__same__', '**same**', '   same', '- same', '* same']),
            pick(['__same__', '**same**', '   same', '- same', '* same']),
          )
        if (random() < 0.5) parts.splice(1, 0, pick(definitions))
        if (random() < 0.1) parts.unshift('---\ntitle: front\n---')
        const source =
          parts.join('\n\n').replaceAll('\n', ending) +
          (random() < 0.8 ? ending : '')
        const own = new Preservation(ctx, source)
        const other = new reference(ctx, source)
        const carried = new WeakSet<ProseNode>()
        const original = new Map<ProseNode, number>()
        own.baseline.forEach((node, _, index) => original.set(node, index))
        const authored = blockSources(ctx, source, own.baseline.childCount)
        let doc = own.baseline
        // The last move, which Undo can take back while nothing has changed
        // since. Undo restores the nodes the move took out of place.
        let undo: { after: ProseNode; steps: Step[] } | undefined
        for (let step = 0; step < 6; step++) {
          const tr = new Transform(doc)
          const schema = doc.type.schema
          const action = random()
          let moved = false
          try {
            if (action < 0.12 && undo?.after === doc) {
              for (const inverse of undo.steps) tr.step(inverse)
            } else if (action < 0.55) {
              const nodes = swap(doc, tr, random)
              if (!nodes) continue
              moved = true
              for (const node of nodes) carried.add(node)
              // Sometimes another block goes in the same step.
              if (random() < 0.3 && tr.doc.childCount > 2) {
                const removed = Math.floor(random() * tr.doc.childCount)
                let at = 0
                for (let child = 0; child < removed; child++)
                  at += tr.doc.child(child).nodeSize
                tr.delete(at, at + tr.doc.child(removed).nodeSize)
              }
            } else if (action < 0.7 && doc.childCount > 1) {
              // A whole block deleted, or replaced by a new paragraph.
              const removed = Math.floor(random() * doc.childCount)
              let at = 0
              for (let child = 0; child < removed; child++)
                at += doc.child(child).nodeSize
              const end = at + doc.child(removed).nodeSize
              if (random() < 0.5) tr.delete(at, end)
              else
                tr.replaceWith(
                  at,
                  end,
                  schema.nodes.paragraph!.create(
                    null,
                    schema.text(pick(['New words.', 'Project beta.'])),
                  ),
                )
            } else {
              const textblocks: Array<{ node: ProseNode; pos: number }> = []
              doc.descendants((node, pos) => {
                if (node.isTextblock) textblocks.push({ node, pos })
                return true
              })
              if (!textblocks.length) continue
              const target = pick(textblocks)
              const from =
                target.pos +
                1 +
                Math.floor(random() * (target.node.content.size + 1))
              if (random() < 0.7)
                tr.insert(
                  from,
                  schema.text(pick(snippets), doc.resolve(from).marks()),
                )
              else
                tr.delete(
                  from,
                  Math.min(
                    target.pos + 1 + target.node.content.size,
                    from + 1 + Math.floor(random() * 4),
                  ),
                )
            }
          } catch {
            continue
          }
          undo = moved
            ? {
                after: tr.doc,
                steps: tr.steps
                  .map((step, at) => step.invert(tr.docs[at]!))
                  .reverse(),
              }
            : undefined
          doc = tr.doc
          let saved: string | Error
          try {
            saved = own.serialize(doc, carried)
          } catch (error) {
            saved = error as Error
          }
          let expected: string | Error
          // The reference's own paths are compared by the test above.
          const crossChecking = crossCheck.enabled
          crossCheck.enabled = false
          try {
            expected = other.serialize(doc)
          } catch (error) {
            expected = error as Error
          } finally {
            crossCheck.enabled = crossChecking
          }
          const label = `seed ${seed} step ${step}: ${JSON.stringify(source)}`
          if (typeof expected !== 'string') continue
          compared++
          expect(saved, label).toBeTypeOf('string')
          // A block of the loaded note that no move carried and no edit
          // reached keeps its own source, or is written as saving without
          // moves writes it, such as a list given another marker so that it
          // doesn't join its neighbor.
          const mine = blockSources(ctx, saved as string, doc.childCount)
          const theirs = blockSources(ctx, expected, doc.childCount)
          if (!mine || !theirs || !authored) continue
          checked++
          doc.forEach((node, _, index) => {
            const from = original.get(node)
            if (from === undefined) return
            if (carried.has(node)) {
              // A carried block keeps its source unless that would read
              // differently where it stands.
              carriedBlocks++
              if (mine.blocks[index] === authored.blocks[from]) keptSource++
              return
            }
            if (mine.blocks[index] !== authored.blocks[from])
              expect(mine.blocks[index], `${label}, block ${index}`).toBe(
                theirs.blocks[index],
              )
          })
          // The text after the note's last block stays as it was while that
          // block ends the note, including after Undo puts it back.
          if (
            doc.lastChild === own.baseline.lastChild &&
            mine.tail !== authored.tail
          )
            expect(mine.tail, `${label}, end`).toBe(theirs.tail)
        }
      }
      // About five saves compared and four checked block by block per seed.
      expect(compared).toBeGreaterThan(seeds * 3)
      expect(checked).toBeGreaterThan(seeds * 2.5)
      expect(keptSource / carriedBlocks).toBeGreaterThan(0.9)
    }),
  Math.max(120_000, seeds * 100),
)
