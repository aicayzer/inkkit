import { beforeAll, expect, test } from 'vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { InkKitEditor, type WikiLinkReference } from '../src/core'
import type { EditorOptions } from '../src/core'
import { loadPropertyReader, type PropertyValue } from '../src/front-matter'
import { readProperties } from '../src/front-matter-yaml'
import { ctxOf } from './editor-access'
import { input, withEditor, type Mounted } from './formats/harness'

// These tests read the card at once; test/front-matter-lazy.test.ts covers its arrival.
beforeAll(async () => {
  await loadPropertyReader()
})

const properties: EditorOptions = { display: { frontMatter: 'properties' } }

const recipe =
  '---\n\nlinks: \nmodified: 2024-01-16\nsource: vault-2023-07-to-2025-05\ntags:\n  - personal\n  - draft\n---\nPREP TIME: 10 mins\n\nBody text.\n'

const load = (mounted: Mounted, text: string) =>
  mounted.editor.loadDocument(input('md', text))
const view = (mounted: Mounted) => ctxOf(mounted.editor).get(editorViewCtx)
const generation = (mounted: Mounted) => mounted.editor.snapshot().generation
const card = (mounted: Mounted) =>
  mounted.root.querySelector<HTMLElement>('.inkkit-front-matter')
const keys = (mounted: Mounted) =>
  [...mounted.root.querySelectorAll('.inkkit-property > dt')].map(
    (key) => key.textContent,
  )

test('properties keep their written order and read each kind of value', () => {
  const read = readProperties(
    [
      'title: "262c Marfa for Mac"',
      'starts_at: 2026-11-25T05:49:00Z',
      'day: 2024-01-16',
      'not_a_day: 2024-02-30',
      'site: https://example.com/a?b=1',
      'mail: mailto:a@example.com',
      'script: javascript:alert(1)',
      'child-of: "[[Marfa for Mac]]"',
      'about: ["[[262 Building|the build]]"]',
      'done: true',
      'version: 1.0',
      '2: numeric key',
      'empty:',
      'tags: [a, b]',
      'nested:',
      '  inner: x',
      'base: &base hello',
      'copy: *base',
    ].join('\n'),
    true,
  )!
  const byKey = Object.fromEntries(read.map((p) => [p.key, p.value]))
  expect(read.map((p) => p.key)).toEqual([
    'title',
    'starts_at',
    'day',
    'not_a_day',
    'site',
    'mail',
    'script',
    'child-of',
    'about',
    'done',
    'version',
    '2',
    'empty',
    'tags',
    'nested',
    'base',
    'copy',
  ])
  expect(byKey.title).toEqual({ kind: 'text', text: '262c Marfa for Mac' })
  expect(byKey.starts_at).toMatchObject({ kind: 'date', time: true })
  expect(byKey.day).toMatchObject({ kind: 'date', time: false })
  expect(byKey.not_a_day).toEqual({ kind: 'text', text: '2024-02-30' })
  expect(byKey.site).toEqual({
    kind: 'link',
    href: 'https://example.com/a?b=1',
  })
  expect(byKey.mail).toEqual({ kind: 'link', href: 'mailto:a@example.com' })
  expect(byKey.script).toEqual({ kind: 'text', text: 'javascript:alert(1)' })
  expect(byKey['child-of']).toMatchObject({
    kind: 'wiki',
    reference: { target: 'Marfa for Mac', label: 'Marfa for Mac' },
  })
  expect(byKey.about).toMatchObject({
    kind: 'list',
    items: [{ kind: 'wiki', reference: { label: 'the build' } }],
  })
  expect(byKey.done).toEqual({ kind: 'boolean', value: true })
  expect(byKey.version).toEqual({ kind: 'text', text: '1.0' })
  expect(byKey.empty).toEqual({ kind: 'empty' })
  expect(
    (byKey.tags as Extract<PropertyValue, { kind: 'list' }>).items,
  ).toEqual([
    { kind: 'text', text: 'a' },
    { kind: 'text', text: 'b' },
  ])
  expect(byKey.nested).toEqual({
    kind: 'map',
    entries: [{ key: 'inner', value: { kind: 'text', text: 'x' } }],
  })
  expect(byKey.copy).toEqual({ kind: 'text', text: 'hello' })
})

test('wiki links read as text when the editor has no wiki link adapter', () => {
  expect(readProperties('up: "[[Home]]"', false)).toEqual([
    { key: 'up', value: { kind: 'text', text: '[[Home]]' } },
  ])
})

test('YAML that is not a readable mapping has no properties', () => {
  for (const body of ['a: [', 'a: 1\na: 2', '- one\n- two', 'just text', ''])
    expect(readProperties(body, false), body).toBeUndefined()
})

/** About 400 bytes of chained aliases that expand to 9^9 values. */
const aliasBomb = [
  'a: &a [x, x, x, x, x, x, x, x, x]',
  ...'bcdefghi'.split('').map((name, index) => {
    const before = 'abcdefgh'[index]
    return `${name}: &${name} [${Array(9).fill(`*${before}`).join(', ')}]`
  }),
].join('\n')

test('YAML that expands to too many values has no properties, and is read quickly', () => {
  expect(aliasBomb.length).toBeLessThan(600)
  const started = performance.now()
  expect(readProperties(aliasBomb, false)).toBeUndefined()
  expect(performance.now() - started).toBeLessThan(1000)
  // A long list without aliases, well inside the budget, still reads.
  const many = Array.from(
    { length: 300 },
    (_, index) => `key${index}: ${index}`,
  )
  expect(readProperties(many.join('\n'), false)).toHaveLength(300)
})

test('front matter that expands too far shows as source and the editor stays usable', () =>
  withEditor(properties, (mounted) => {
    const started = performance.now()
    load(mounted, `---\n${aliasBomb}\n---\n\nBody\n`)
    expect(performance.now() - started).toBeLessThan(2000)
    expect(card(mounted)).toBeNull()
    expect(
      mounted.root.querySelector('.inkkit-literal-markdown')?.textContent,
    ).toContain('a: &a [x, x')
    mounted.editor.insertText('!', mounted.editor.snapshot().generation)
    expect(mounted.editor.snapshot().text).toContain('!')
  }))

test('front matter shows as source unless properties are asked for', () =>
  withEditor(undefined, (mounted) => {
    load(mounted, recipe)
    expect(card(mounted)).toBeNull()
    expect(
      mounted.root.querySelector('.inkkit-literal-markdown')?.textContent,
    ).toContain('modified: 2024-01-16')
  }))

test('properties show in place of the YAML and change nothing in the document', () =>
  withEditor(properties, (mounted) => {
    load(mounted, recipe)
    expect(card(mounted)?.dataset.state).toBe('properties')
    expect(keys(mounted)).toEqual(['links', 'modified', 'source', 'tags'])
    expect(
      [...mounted.root.querySelectorAll('.inkkit-property-chip')].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(['personal', 'draft'])
    expect(mounted.root.querySelector('time')?.dateTime).toBe('2024-01-16')
    expect(mounted.editor.snapshot()).toMatchObject({
      text: recipe,
      dirty: false,
    })
    expect(mounted.changes).toEqual([])
  }))

test('the preference switches a loaded document both ways', () =>
  withEditor(undefined, (mounted) => {
    load(mounted, recipe)
    const revision = mounted.editor.snapshot().revision
    mounted.editor.setDisplayPreferences({ frontMatter: 'properties' })
    expect(card(mounted)?.dataset.state).toBe('properties')
    mounted.editor.setDisplayPreferences({})
    expect(card(mounted)).toBeNull()
    expect(mounted.editor.snapshot()).toMatchObject({
      text: recipe,
      revision,
      dirty: false,
    })
    expect(() =>
      mounted.editor.setDisplayPreferences({
        frontMatter: 'hidden' as 'source',
      }),
    ).toThrow(/frontMatter/)
  }))

test('the caret in the front matter shows its YAML, and edits save as typed', () =>
  withEditor(properties, (mounted) => {
    load(mounted, recipe)
    const editor = view(mounted)
    const start = recipe.indexOf('draft') + 'draft'.length
    // The block's text starts one position into the document.
    editor.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, 1 + start),
      ),
    )
    expect(card(mounted)?.dataset.state).toBe('editing')
    mounted.editor.insertText('\n  - baking', generation(mounted))
    expect(mounted.editor.snapshot().text).toBe(
      recipe.replace('  - draft\n', '  - draft\n  - baking\n'),
    )
    // Escape leaves for the text after it, and the list shows the new tag.
    expect(mounted.editor.keyDown({ key: 'Escape' }, generation(mounted))).toBe(
      true,
    )
    expect(card(mounted)?.dataset.state).toBe('properties')
    expect(
      [...mounted.root.querySelectorAll('.inkkit-property-chip')].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(['personal', 'draft', 'baking'])
    expect(editor.state.selection.$from.parent.textContent).toBe(
      'PREP TIME: 10 mins',
    )
  }))

test('Up at the start of the note moves into the front matter', () =>
  withEditor(properties, (mounted) => {
    load(mounted, recipe)
    const editor = view(mounted)
    const first = editor.state.doc.firstChild!.nodeSize + 1
    editor.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, first),
      ),
    )
    expect(card(mounted)?.dataset.state).toBe('properties')
    expect(
      mounted.editor.keyDown({ key: 'ArrowUp' }, generation(mounted)),
    ).toBe(true)
    expect(card(mounted)?.dataset.state).toBe('editing')
    // Backspace there would join the paragraph to the YAML out of sight.
    editor.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, first),
      ),
    )
    mounted.editor.keyDown({ key: 'Backspace' }, generation(mounted))
    expect(mounted.editor.snapshot().text).toBe(recipe)
  }))

test('clicking the properties starts editing at the last line', () =>
  withEditor(properties, (mounted) => {
    load(mounted, recipe)
    const panel = mounted.root.querySelector('.inkkit-front-matter-panel')!
    panel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(card(mounted)?.dataset.state).toBe('editing')
    const { $from } = view(mounted).state.selection
    expect($from.parent.type.name).toBe('literal_markdown')
    expect($from.parent.textContent.slice(0, $from.parentOffset)).toMatch(
      /- draft$/,
    )
  }))

test('front matter that is not readable YAML shows as source', () =>
  withEditor(properties, (mounted) => {
    load(mounted, '---\ntitle: [unclosed\n---\n\nBody\n')
    expect(card(mounted)).toBeNull()
    load(mounted, '+++\ntitle = "toml"\n+++\n\nBody\n')
    expect(card(mounted)).toBeNull()
  }))

test('a property link opens through the host, and a wiki link through its adapter', async () => {
  const root = document.createElement('div')
  document.body.append(root)
  const opened: string[] = []
  const wiki: WikiLinkReference[] = []
  const editor = await InkKitEditor.mount(
    root,
    { changed() {}, openLink: (href) => opened.push(href) },
    {
      display: { frontMatter: 'properties' },
      wikiLinks: {
        open: (reference) => wiki.push(reference),
        resolve: () => undefined,
      },
    },
  )
  try {
    editor.loadDocument(
      input(
        'md',
        '---\nsite: https://example.com\nup: "[[Home#Top|home]]"\n---\n\nBody\n',
      ),
    )
    const links = root.querySelectorAll<HTMLElement>('.inkkit-property-link')
    links[0]!.click()
    links[1]!.click()
    expect(opened).toEqual(['https://example.com'])
    expect(wiki).toEqual([
      expect.objectContaining({
        target: 'Home',
        fragment: 'Top',
        label: 'home',
      }),
    ])
    expect(editor.snapshot().dirty).toBe(false)
  } finally {
    await editor.destroy()
    root.remove()
  }
})
