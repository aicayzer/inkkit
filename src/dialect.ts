import {
  SerializerReady,
  editorViewCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/kit/core'
import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import {
  commonmark,
  docSchema,
  hardbreakClearMarkPlugin,
  hardbreakSchema,
  hardbreakKeymap,
  headingSchema,
  htmlSchema,
  imageSchema,
  paragraphSchema,
  remarkInlineLinkPlugin,
  remarkLineBreak,
  syncHeadingIdPlugin,
  createCodeBlockInputRule,
  textSchema,
} from '@milkdown/kit/preset/commonmark'
import {
  extendListItemSchemaForTask,
  strikethroughAttr,
  strikethroughInputRule,
  strikethroughKeymap,
  strikethroughSchema,
  toggleStrikethroughCommand,
  wrapInTaskListInputRule,
  tableSchema,
  tableHeaderRowSchema,
  tableHeaderSchema,
  tableRowSchema,
  tableCellSchema,
  tableEditingPlugin,
  tableKeymap,
  goToNextTableCellCommand,
  goToPrevTableCellCommand,
  insertTableCommand,
  addRowBeforeCommand,
  addRowAfterCommand,
  addColBeforeCommand,
  addColAfterCommand,
  selectRowCommand,
  selectColCommand,
  deleteSelectedCellsCommand,
  setAlignCommand,
  exitTable,
} from '@milkdown/kit/preset/gfm'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { closeHistory } from '@milkdown/kit/prose/history'
import { $node, $prose, $remark } from '@milkdown/kit/utils'
import { keymap } from '@milkdown/kit/prose/keymap'
import { autolinkLiterals } from './autolink'
import { storedInlineCode } from './inline-code'
import { followsText, remarkLinkForms, type LinkForm } from './link-form'
import { isScriptAddress } from './link-safety'
import { sourceAttribute } from './source'
import { htmlBreakAt } from './hard-break'
import { ownStarts } from './source-tree'
import {
  linkedSyntax,
  wikiLinkComposition,
  referenceTableContext,
  wikiLinkInputRule,
  wikiLinkSchema,
  namedFileMarkdown,
  fileFields,
  authoredFileSource,
  remarkFileSources,
  setImageWriter,
} from './linked-syntax'
import {
  normalizeTableAlignment,
  normalizeTableColumnAlignment,
} from './table-alignment'
import {
  preservingCodeBlocks,
  remarkCodeFences,
  fencedCodeHandler,
} from './code-fences'
import { literalBlock, createLiteralPreservation } from './literals'
import { checkedParser } from './parser'
import {
  imageAttrs,
  imageBlockName,
  imageBlocks,
  markdownImageAttrs,
  readParagraph,
} from './image-blocks'
import { references, remarkReferencesPlugin } from './references'
import { plainBrackets, writingTree } from './plain-brackets'
import { callouts, remarkCalloutsPlugin } from './callouts'
import { inlineHighlight } from './inline-highlight'
import { htmlMarks, htmlMarkTypes } from './inline-html-marks'
import { smartPunctuation } from './smart-punctuation'
import { comments, remarkCommentsPlugin } from './comments'
import { hiddenCommentEditing } from './hidden-comments'
import {
  codeBlockInputRule,
  authoredSourcesCtx,
  joinKeepingSourceKeymap,
} from './block-conversion'
import { gfmTableFromMarkdown, gfmTableToMarkdown } from 'mdast-util-gfm-table'
import { gfmTable } from 'micromark-extension-gfm-table'
import type { Link, Nodes, Parents, PhrasingContent } from 'mdast'
import {
  defaultHandlers,
  type Options as StringifyOptions,
} from 'mdast-util-to-markdown'
import {
  gfmAutolinkLiteralFromMarkdown,
  gfmAutolinkLiteralToMarkdown,
} from 'mdast-util-gfm-autolink-literal'
import {
  gfmStrikethroughFromMarkdown,
  gfmStrikethroughToMarkdown,
} from 'mdast-util-gfm-strikethrough'
import {
  gfmTaskListItemFromMarkdown,
  gfmTaskListItemToMarkdown,
} from 'mdast-util-gfm-task-list-item'
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import type { Processor } from 'unified'

// The literal form stops at these, so an address ending in one would come back shorter than it went out.
const endsInPunctuation = /[.,;:!?*_~]$/
// What may sit against a bare address without the reader running the two together.
// GFM reads an address after a space or any punctuation but `/`.
const beforeURL = /(^|[\s\p{P}\p{S}])$/u
// Text GFM leaves off the end of an address and the writer does not escape:
// what follows an address up to a space must be only these.
const trailing = /^["'.,;:!?)\]]*$/

function balanced(url: string): boolean {
  let open = 0
  for (const character of url) {
    if (character === '(') open += 1
    else if (character === ')') open -= 1
    if (open < 0) return false
  }
  return open === 0
}

// Formatting a bare address can sit inside. Its delimiters are punctuation,
// which may come before an address, and those of emphasis and strikethrough
// are also characters an address does not end with, so what follows them
// decides whether the address runs on. An address always ends at the `<` of
// an HTML tag, so nothing beyond one can run into it.
const wrappers = new Set([
  'emphasis',
  'strong',
  'delete',
  'highlight',
  ...htmlMarkTypes,
])
const transparent = new Set(['emphasis', 'strong', 'delete'])
const blocks = new Set(['paragraph', 'heading', 'tableCell'])

/** A bare address is written bare only where reading it back gives the same link: nothing may run into it at
 *  either end. `ancestors` runs from the root to the link's parent. */
function writesBare(node: Link, index: number, ancestors: Parents[]): boolean {
  const [child, ...rest] = node.children
  if (
    node.title ||
    rest.length > 0 ||
    child?.type !== 'text' ||
    !followsText(child.value, node.url) ||
    /[\s<>]/.test(child.value) ||
    endsInPunctuation.test(child.value) ||
    !balanced(child.value)
  )
    return false
  // Spaces at either end of a block are written as character references,
  // which a bare address would run into or follow without a space.
  const edge = (parent: Parents, text: PhrasingContent, at: 0 | -1) =>
    blocks.has(parent.type) &&
    text.type === 'text' &&
    /^[ \t]+$/.test(text.value) &&
    parent.children.at(at) === text
  const follows = (parent: Parents, text: PhrasingContent): boolean => {
    if (text.type !== 'text') return false
    // A soft line break is a text node of its own, so read on through the
    // text nodes that follow.
    const siblings = parent.children as PhrasingContent[]
    let value = '',
      at = siblings.indexOf(text)
    for (let sibling = siblings[at]; sibling?.type === 'text';) {
      value += sibling.value
      sibling = siblings[++at]
    }
    const last = blocks.has(parent.type) && at === siblings.length
    const run = /^\S*/.exec(value)![0]
    const rest = value.slice(run.length)
    // Spaces at the end of a block, and a space or tab directly before a line
    // ending, become character references even after punctuation. The reader
    // would then include that punctuation and the reference in a bare
    // address. An email address stops at the reference, so it stays bare.
    if (
      !node.url.startsWith('mailto:') &&
      ((last && /^[ \t]+$/.test(rest)) || /^[ \t][\r\n]/.test(rest))
    )
      return false
    return trailing.test(run) && (rest !== '' || last)
  }
  const side = (step: -1 | 1): boolean => {
    let current: Parents | Link = node
    for (let level = ancestors.length - 1; level >= 0; level--) {
      const parent = ancestors[level]!
      const children = parent.children as PhrasingContent[]
      const at =
        current === node ? index : children.indexOf(current as PhrasingContent)
      const sibling = children[at + step]
      if (sibling)
        return (
          sibling.type === 'text' &&
          !edge(parent, sibling, step < 0 ? 0 : -1) &&
          (step < 0
            ? beforeURL.test(sibling.value) && !sibling.value.endsWith('/')
            : follows(parent, sibling))
        )
      if (blocks.has(parent.type) || htmlMarkTypes.has(parent.type)) return true
      if (!wrappers.has(parent.type)) return false
      if (step < 0 || !transparent.has(parent.type)) return step < 0
      current = parent
    }
    return false
  }
  return side(-1) && side(1)
}

// Literal links that can be written bare, found once per document because
// what runs into an address can sit outside the formatting around it.
let bareLinks = new WeakSet<Link>()

type Wrapper = PhrasingContent & { children: PhrasingContent[] }

// The formatting a bare address can sit inside, since it ends before `*`,
// `_`, `~` and the `<` of a tag but would run into other delimiters.
const outsideLiteral: ReadonlySet<string> = new Set([
  'emphasis',
  'strong',
  'delete',
  ...htmlMarkTypes,
])

// The formatting a link wraps as its only child, from the outside in. A
// collapsed or shortcut reference is left alone, since its label names its
// definition.
function linkFormatting(node: PhrasingContent): Wrapper[] {
  const chain: Wrapper[] = []
  if (
    node.type !== 'link' &&
    !(node.type === 'linkReference' && node.referenceType === 'full')
  )
    return chain
  let current = node as Wrapper
  while (current.children.length === 1) {
    const inner = current.children[0]!
    if (
      !wrappers.has(inner.type) ||
      (node.type === 'link' &&
        formOf(node) === 'literal' &&
        !outsideLiteral.has(inner.type))
    )
      break
    chain.push(inner as Wrapper)
    current = inner as Wrapper
  }
  return chain
}

function sameFormatting(left: PhrasingContent, right: PhrasingContent) {
  const { children: _left, position: _a, ...leftRest } = left as Wrapper
  const { children: _right, position: _b, ...rightRest } = right as Wrapper
  return JSON.stringify(leftRest) === JSON.stringify(rightRest)
}

// The writer opens a link outside the formatting in it, so formatting that
// runs on past a link would close and reopen at the link's end, as in
// `[**a**](u)**b**`. Formatting that a link shares with the text beside it is
// written once around both instead, as `**[a](u)b**`, and the link keeps the
// rest of its formatting.
function shareFormatting(children: PhrasingContent[]): void {
  for (let index = 0; index < children.length; index++) {
    const child = children[index]!
    const previous = children[index - 1]
    const next = children[index + 1]
    // Booleans, since the count of nodes replaced below is computed from them: with no node on
    // one side, `undefined` would make it NaN, remove nothing and write the content twice.
    let before = false
    let after = false
    const shared = linkFormatting(child).find((formatting) => {
      before = Boolean(previous && sameFormatting(previous, formatting))
      after = Boolean(next && sameFormatting(next, formatting))
      return before || after
    })
    if (!shared) continue
    const without = (node: Wrapper): PhrasingContent[] =>
      node.children[0] === shared
        ? shared.children
        : [
            {
              ...node.children[0]!,
              children: without(node.children[0] as Wrapper),
            } as PhrasingContent,
          ]
    const link = {
      ...child,
      children: without(child as Wrapper),
    } as PhrasingContent
    const merged = {
      ...shared,
      children: [
        ...(before ? (previous as Wrapper).children : []),
        link,
        ...(after ? (next as Wrapper).children : []),
      ],
    } as PhrasingContent
    const from = before ? index - 1 : index
    children.splice(from, 1 + Number(before) + Number(after), merged)
    // The merged formatting can meet another link that shares it.
    index = from - 1
  }
}

// Spaces at the edges of formatting or a link are written outside it, since
// the writer would turn them into character references. Milkdown's serializer
// moves them out as it builds the tree, before formatting a link shares with
// the text beside it is written once around both, so formatting that runs on
// past a link after a space would close and reopen there. `edgeSpacesKept`
// keeps them in place until then, and this moves them out afterwards, from
// the innermost formatting outwards, as Milkdown does.
function settleFormatting(current: Parents): void {
  for (const child of current.children)
    if ('children' in child) settleFormatting(child)
  const children = current.children as PhrasingContent[]
  shareFormatting(children)
  current.children = children.flatMap((child) => {
    if (!(child as { isMark?: boolean }).isMark || !('children' in child))
      return [child]
    const inner = child.children as PhrasingContent[]
    // Empty text keeps Milkdown from moving the spaces beside it.
    const edge = (at: number, step: 1 | -1) => {
      let found = inner[at]
      while (found?.type === 'text' && found.value === '')
        found = inner[(at += step)]
      return found
    }
    let before = ''
    let after = ''
    const last = edge(inner.length - 1, -1)
    if (last?.type === 'text' && last.value.endsWith(' ')) {
      const trimmed = last.value.trimEnd()
      after = last.value.slice(trimmed.length)
      last.value = trimmed
    }
    const first = edge(0, 1)
    if (first?.type === 'text' && first.value.startsWith(' ')) {
      const trimmed = first.value.trimStart()
      before = first.value.slice(0, first.value.length - trimmed.length)
      first.value = trimmed
    }
    return [
      ...(before ? [{ type: 'text', value: before } as PhrasingContent] : []),
      child,
      ...(after ? [{ type: 'text', value: after } as PhrasingContent] : []),
    ]
  }) as typeof current.children
}

const root: (typeof defaultHandlers)['root'] = (node, parent, state, info) => {
  bareLinks = new WeakSet()
  settleFormatting(node)
  // Moving spaces out of formatting can leave empty text, and formatting
  // with nothing in it, written as bare delimiters that would join their
  // neighbours.
  const empty = (child: PhrasingContent): boolean =>
    (child.type === 'text' && child.value === '') ||
    (wrappers.has(child.type) &&
      'children' in child &&
      child.children.every(empty))
  const visit = (current: Parents, ancestors: Parents[]) => {
    if (current.children.some((child) => empty(child as PhrasingContent)))
      current.children = current.children.filter(
        (child) => !empty(child as PhrasingContent),
      ) as typeof current.children
    const children = current.children as PhrasingContent[]
    shareFormatting(children)
    children.forEach((child, index) => {
      if (child.type === 'link' && formOf(child)) {
        const outside = formattedOutside(child)
        if (outside) child = children[index] = outside
      }
      if (
        child.type === 'link' &&
        formOf(child) === 'literal' &&
        writesBare(child, index, [...ancestors, current])
      )
        bareLinks.add(child)
      if ('children' in child) visit(child, [...ancestors, current])
    })
  }
  visit(node, [])
  bracketLinks = new WeakSet()
  keepFormattingClosed(node, true)
  return writingTree(node, () =>
    defaultHandlers.root(node, parent, state, info),
  )
}

// Links written with brackets although written bare or in angle brackets
// elsewhere, because formatting around them could not close.
let bracketLinks = new WeakSet<Link>()

const spaceOrPunctuation = /^[\s\p{P}\p{S}]$/u

// Formatting written around a link in angle brackets opens before `<` and
// closes after `>`, which Markdown allows only beside a space or punctuation.
// Where a letter sits there instead, the formatting goes inside a link
// written with brackets.
function keepFormattingClosed(current: Parents, block: boolean): void {
  const children = current.children as PhrasingContent[]
  children.forEach((child, index) => {
    const chain: Array<PhrasingContent & { children: PhrasingContent[] }> = []
    let inner: PhrasingContent = child
    while (
      wrappers.has(inner.type) &&
      'children' in inner &&
      inner.children.length === 1
    ) {
      chain.push(inner as PhrasingContent & { children: PhrasingContent[] })
      inner = inner.children[0]!
    }
    if (chain.length && inner.type === 'link' && formOf(inner)) {
      const link = inner
      if (!bareLinks.has(link)) {
        // Beyond the block is a line end; other nodes end in punctuation.
        const outside = block ? ' ' : '.'
        const previous = children[index - 1]
        const next = children[index + 1]
        const before = !previous
          ? outside
          : previous.type === 'text'
            ? (previous.value.at(-1) ?? outside)
            : '.'
        const after = !next
          ? outside
          : next.type === 'text'
            ? (next.value[0] ?? outside)
            : '.'
        if (
          !spaceOrPunctuation.test(before) ||
          !spaceOrPunctuation.test(after)
        ) {
          let content: PhrasingContent[] = link.children
          for (const wrapper of [...chain].reverse())
            content = [{ ...wrapper, children: content } as PhrasingContent]
          const written: Link = {
            ...link,
            children: content as Link['children'],
          }
          bracketLinks.add(written)
          children[index] = written
          return
        }
      }
    }
    if ('children' in child) keepFormattingClosed(child, blocks.has(child.type))
  })
}

const formOf = (node: Link): LinkForm =>
  (node.data as { inkkitLinkForm?: LinkForm } | undefined)?.inkkitLinkForm ??
  null

// Formatting around a whole address is written outside it, as `*https://…*`,
// so that the address stays bare or in angle brackets. A bare address ends
// before `*`, `_`, `~` and the `<` of a tag, but would run into other
// delimiters such as `==`.
function formattedOutside(node: Link): PhrasingContent | undefined {
  const literal = formOf(node) === 'literal'
  const wrappers: Array<PhrasingContent & { children: PhrasingContent[] }> = []
  let inner: PhrasingContent | undefined = node.children[0]
  while (
    node.children.length === 1 &&
    inner &&
    'children' in inner &&
    inner.type !== 'link' &&
    inner.children.length === 1 &&
    (!literal || outsideLiteral.has(inner.type))
  ) {
    wrappers.push(inner as PhrasingContent & { children: PhrasingContent[] })
    inner = inner.children[0]
  }
  if (!wrappers.length || inner?.type !== 'text') return undefined
  let result: PhrasingContent = { ...node, children: [inner] }
  for (const wrapper of wrappers.reverse())
    result = { ...wrapper, children: [result] } as PhrasingContent
  return result
}

type Written = 'bare' | 'angle' | 'brackets'

function written(node: Link, inTable = false): Written {
  // A table pipe must be escaped. Bare and angle addresses read that escape
  // as part of the URL; explicit link labels and destinations decode it.
  if (inTable && node.url.includes('|')) return 'brackets'
  if (bracketLinks.has(node)) return 'brackets'
  const form = formOf(node)
  if (form === 'literal' && bareLinks.has(node)) return 'bare'
  // A link written with brackets keeps them, even when its label is its address.
  return form ? 'angle' : 'brackets'
}

// mdast-util-to-markdown writes a link whose label is its address in angle
// brackets unless `resourceLink` is set; an address that cannot be one, such
// as `www.` text, still gets brackets.
function withResourceLink<T>(
  state: { options: { resourceLink?: boolean | null } },
  resourceLink: boolean,
  write: () => T,
): T {
  const previous = state.options.resourceLink
  state.options.resourceLink = resourceLink
  try {
    return write()
  } finally {
    state.options.resourceLink = previous
  }
}

const link: (typeof defaultHandlers)['link'] = (node, parent, state, info) => {
  const form = written(node, state.stack.includes('tableCell'))
  if (form === 'bare') return (node.children[0] as { value: string }).value
  return withResourceLink(state, form === 'brackets', () =>
    defaultHandlers.link(node, parent, state, info),
  )
}
link.peek = (node, parent, state) => {
  const form = written(node, state.stack.includes('tableCell'))
  if (form === 'bare') return (node.children[0] as { value: string }).value[0]!
  return withResourceLink(state, form === 'brackets', () =>
    defaultHandlers.link.peek!(node, parent, state),
  )
}

function remarkDialect(this: Processor) {
  const data = this.data() as Record<string, unknown[] | undefined>
  const add = (key: string, value: unknown) => {
    const list = (data[key] ??= [])
    list.push(value)
  }
  add('micromarkExtensions', gfmStrikethrough())
  add('micromarkExtensions', gfmTaskListItem())
  add('micromarkExtensions', gfmAutolinkLiteral())
  add('micromarkExtensions', gfmTable())
  add('fromMarkdownExtensions', gfmStrikethroughFromMarkdown())
  add('fromMarkdownExtensions', gfmTaskListItemFromMarkdown())
  add('fromMarkdownExtensions', gfmAutolinkLiteralFromMarkdown())
  add('fromMarkdownExtensions', gfmTableFromMarkdown())
  add('fromMarkdownExtensions', { transforms: [ownStarts] })
  add('toMarkdownExtensions', gfmStrikethroughToMarkdown())
  add('toMarkdownExtensions', gfmTaskListItemToMarkdown())
  add('toMarkdownExtensions', gfmAutolinkLiteralToMarkdown())
  add('toMarkdownExtensions', gfmTableToMarkdown())
  add('toMarkdownExtensions', {
    // Without these, a bare destination that starts with `<` reads back as a
    // bracketed one, and an entity in a definition, which is not phrasing,
    // reads back as the character it stands for.
    unsafe: [
      { character: '<', inConstruct: 'destinationRaw' },
      {
        character: '&',
        after: '[#A-Za-z]',
        inConstruct: [
          'destinationRaw',
          'destinationLiteral',
          'titleQuote',
          'titleApostrophe',
        ],
      },
    ],
    handlers: {
      break(node, parent, state, info) {
        const next = parent?.children[parent.children.indexOf(node) + 1]
        // A newline would promote the following inline HTML comment to a block.
        return next?.type === 'inkkitCommentInline' && next.syntax === 'html'
          ? '<br />'
          : defaultHandlers.break(node, parent, state, info)
      },
      text(node, parent, state, info) {
        const value = plainBrackets(
          defaultHandlers.text(node, parent, state, info),
          node.value,
          info,
          state.stack,
        )
        // GFM trims spaces and tabs at the edges of a cell on reopening, so
        // only the start of its first node and the end of its last need
        // encoding. Inside a mark or link, delimiters stand before the pipe.
        if (
          !state.stack.includes('tableCell') ||
          (parent?.type !== 'paragraph' && parent?.type !== 'tableCell')
        )
          return value
        const siblings = parent.children
        const encode = (spaces: string) =>
          spaces.replaceAll(' ', '&#x20;').replaceAll('\t', '&#x9;')
        return value
          .replace(/^[ \t]+/, (spaces) =>
            siblings[0] === node ? encode(spaces) : spaces,
          )
          .replace(/[ \t]+$/, (spaces) =>
            siblings.at(-1) === node ? encode(spaces) : spaces,
          )
      },
      thematicBreak(node, parent, state) {
        const value = defaultHandlers.thematicBreak(node, parent, state)
        // A list's bullet must differ from its rule; dashes can also attach
        // to preceding task text or a callout marker as a setext underline.
        if (parent && parent.type !== 'root') return value.replaceAll('-', '_')
        // A document opening with `---` reads back as front matter when
        // another `---` line follows.
        return parent?.type === 'root' &&
          parent.children.length > 1 &&
          parent.children[0] === node
          ? value.replaceAll('-', '*')
          : value
      },
    },
  } satisfies StringifyOptions)
  add('toMarkdownExtensions', {
    handlers: { link, root, code: fencedCodeHandler },
  })
  return padShortRows
}

// GFM reads a row with fewer cells than its header as ending in empty cells.
// The editor holds them from the start; otherwise table editing adds them
// after the first edit, and again after every Undo.
function padShortRows(node: Nodes): void {
  if (node.type === 'table') {
    const width = node.children[0]?.children.length ?? 0
    for (const row of node.children)
      while (row.children.length < width)
        row.children.push({ type: 'tableCell', children: [] })
  }
  if ('children' in node) node.children.forEach(padShortRows)
}

const remarkDialectPlugin = $remark('remarkDialect', () => remarkDialect)

// Split only line endings: decoded character references beside a soft break
// are document text, so the preset must not trim their spaces or tabs.
const preservingSoftBreaks = $remark(
  'preservingSoftBreaks',
  () => () => (tree) => {
    const walk = (parent: Parents) => {
      parent.children = parent.children.flatMap((child) => {
        if ('children' in child) walk(child)
        if (child.type !== 'text' || !/[\r\n]/.test(child.value)) return [child]
        return child.value.split(/(\r?\n|\r)/).flatMap((value) =>
          !value
            ? []
            : /^(?:\r?\n|\r)$/.test(value)
              ? [
                  {
                    type: 'break',
                    data: { isInline: true },
                  } as PhrasingContent,
                ]
              : [{ type: 'text', value } as PhrasingContent],
        )
      }) as typeof parent.children
    }
    walk(tree as Parents)
  },
)

// Reference links retain their authored form instead of expanding to inline links. The preset's
// heading ID plugin follows every heading edit with a second transaction that only rewrites the
// ID attribute, so one edit would count as two revisions; the heading schema's own ID fallback
// still names headings in the DOM, and saved Markdown never carries the attribute. InkKit's own
// rule makes code blocks from typed fences.
const commonmarkWithLiteralReferences = commonmark.filter(
  (plugin) =>
    !remarkInlineLinkPlugin.includes(plugin) &&
    !(htmlSchema as readonly MilkdownPlugin[]).includes(plugin) &&
    !remarkLineBreak.includes(plugin) &&
    plugin !== hardbreakClearMarkPlugin &&
    !hardbreakKeymap.some((part) => part === plugin) &&
    plugin !== syncHeadingIdPlugin &&
    plugin !== createCodeBlockInputRule,
)

// Inline HTML in formatted text shows its source and is never rendered. Its
// text counts as the document's, so find, selection and copy read it.
const inlineSource = htmlSchema.extendSchema((previous) => (ctx) => {
  const schema = previous(ctx)
  return {
    ...schema,
    leafText: (node) => String(node.attrs.value),
    toDOM: (node) => [
      'span',
      {
        class: 'inkkit-inline-source',
        'data-type': 'html',
        'data-value': String(node.attrs.value),
      },
      String(node.attrs.value),
    ],
  }
})

// No line break takes inline code, which cannot hold one. This replaces the
// preset's plugin, which also cleared the marks of breaks inside newly
// formatted text and, doing so, reset their attributes, turning a soft break
// into a hard one, at positions read from the first step against the final
// document.
const breaksWithoutMarks = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey('inkkitBreaksWithoutMarks'),
      appendTransaction(transactions, oldState, newState) {
        if (!transactions.some((tr) => tr.docChanged)) return null
        const start = oldState.doc.content.findDiffStart(newState.doc.content)
        if (start == null) return null
        const end = oldState.doc.content.findDiffEnd(newState.doc.content)!.b
        const type = hardbreakSchema.type(ctx)
        const tr = newState.tr
        const isBreak = (node: ProseNode | null | undefined) =>
          node?.type === type
        const soft = (node: ProseNode | null | undefined) =>
          isBreak(node) && node!.attrs.isInline && !node!.attrs.isHTML
        // A break that ends its line in the source. An HTML break can share
        // its line with the text after it.
        const endsLine = (node: ProseNode | null | undefined) =>
          isBreak(node) && !node!.attrs.isHTML
        // Where the break at `at` in the new document stood before the edit.
        const origin = (at: number) => {
          for (let index = transactions.length - 1; index >= 0; index--)
            at = transactions[index]!.mapping.invert().map(at, 1)
          return at
        }
        // The old node at a mapped position, or undefined when the edit
        // replaced the content around it and the position no longer lies in
        // the old document.
        const oldNode = (at: number) =>
          at >= 0 && at < oldState.doc.content.size
            ? oldState.doc.nodeAt(at)
            : undefined
        // A line ending exposed by deleting the text of its line goes with
        // that text, in the same history event. No line ending can start a
        // Markdown paragraph as written: trailing spaces and a <br> on its own
        // line read differently there. A soft ending also cannot end a
        // paragraph, and two endings with nothing between them read
        // differently unless both are backslashes; a hard ending at the end is
        // a pending break and stays. Newly inserted breaks belong to the edit,
        // and a break that already stood there was not exposed.
        newState.doc.nodesBetween(start, Math.max(start, end), (node, pos) => {
          if (!node.isTextblock || !node.firstChild) return
          const removed: [number, number][] = []
          let leading = 0
          let scanned = 0
          let first = 0
          for (let index = 0; index < node.childCount; index++) {
            const child = node.child(index)
            if (!isBreak(child)) break
            const previous = origin(pos + 1 + scanned)
            if (
              !isBreak(oldNode(previous)) ||
              oldState.doc.resolve(previous).parentOffset === 0
            )
              break
            scanned += child.nodeSize
            if (endsLine(child)) {
              leading = scanned
              first = index + 1
            }
          }
          if (leading) removed.push([pos + 1, pos + 1 + leading])
          // From the end, a break with no text after it before the paragraph
          // ends or the next kept break. Its line's text was deleted when that
          // text still follows it in the document before the edit.
          let offset = node.content.size
          let open = true
          for (let index = node.childCount - 1; index >= first; index--) {
            const child = node.child(index)
            offset -= child.nodeSize
            if (!soft(child)) {
              open = false
              continue
            }
            const previous = origin(pos + 1 + offset)
            const before = oldNode(previous)
            const next = soft(before)
              ? oldState.doc.resolve(previous + before!.nodeSize).nodeAfter
              : null
            if (open && soft(before) && next && !soft(next))
              removed.push([
                pos + 1 + offset,
                pos + 1 + offset + child.nodeSize,
              ])
            else open = true
          }
          // Two line endings left side by side, at least one of them hard,
          // after the text between them was deleted: the second ended the
          // emptied line. Two soft endings are handled above.
          let at = 0
          for (let index = 0; index < node.childCount; index++) {
            const child = node.child(index)
            const previous = index > first ? node.child(index - 1) : null
            if (
              endsLine(previous) &&
              endsLine(child) &&
              !(soft(previous) && soft(child)) &&
              !removed.some(([from]) => from === pos + 1 + at)
            ) {
              const was = origin(pos + 1 + at - previous!.nodeSize)
              const before = oldNode(was)
              const next = isBreak(before)
                ? oldState.doc.resolve(was + before!.nodeSize).nodeAfter
                : null
              if (next && !isBreak(next))
                removed.push([pos + 1 + at, pos + 1 + at + child.nodeSize])
            }
            at += child.nodeSize
          }
          for (const [from, to] of removed)
            tr.delete(tr.mapping.map(from), tr.mapping.map(to))
          return false
        })
        newState.doc.nodesBetween(start, Math.max(start, end), (node, pos) => {
          if (node.type !== type) return
          for (const mark of node.marks)
            if (mark.type.spec.code)
              tr.removeMark(
                tr.mapping.map(pos),
                tr.mapping.map(pos + 1),
                mark.type,
              )
        })
        return tr.steps.length ? tr : null
      },
    }),
)

const remarkLinkFormsPlugin = $remark('inkkitLinkForms', () => remarkLinkForms)

const remarkFileSourcesPlugin = $remark(
  'inkkitFileSources',
  () => remarkFileSources,
)

// An image with no authored text is written as InkKit writes it alone.
const imageWriter: MilkdownPlugin = (ctx) => async () => {
  await ctx.wait(SerializerReady)
  const schema = ctx.get(schemaCtx)
  setImageWriter(schema, (node) => {
    // Reference raw is the image token; enclosing marks belong to the document.
    node = node.mark([])
    const block = node.isBlock
      ? node
      : schema.nodes.paragraph!.create(null, node)
    return ctx
      .get(serializerCtx)(schema.topNodeType.create(null, block))
      .replace(/\n+$/, '')
  })
}

// The preset drops the final empty paragraph, which makes trailing spacers shrink on each reload.
// `align` belongs to RTF documents. Markdown has no syntax for it: nothing that reads Markdown or
// HTML sets it, and the writer ignores it, so a Markdown paragraph always has the default.
const preserveSpacerParagraphs = paragraphSchema.extendSchema(
  (base) => (ctx) => {
    const schema = base(ctx)
    return {
      ...schema,
      attrs: { ...schema.attrs, align: { default: null } },
      // The preset's rule reads no attributes, so pasted alignment never reaches Markdown.
      parseDOM: [{ tag: 'p' }],
      toDOM: (node) => {
        const [tag, attrs, hole] = schema.toDOM!(node) as [
          string,
          Record<string, string>,
          0,
        ]
        return node.attrs.align
          ? [
              tag,
              {
                ...attrs,
                style: `text-align: ${String(node.attrs.align)}`,
              },
              hole,
            ]
          : [tag, attrs, hole]
      },
      parseMarkdown: {
        ...schema.parseMarkdown,
        runner(state, node, type) {
          readParagraph(state, node, type)
        },
      },
      toMarkdown: {
        ...schema.toMarkdown,
        runner(state, node) {
          if (node.lastChild?.type.name === 'hardbreak') {
            state.openNode('paragraph')
            state.next(
              node.content.cut(0, node.content.size - node.lastChild.nodeSize),
            )
            state.addNode('html', undefined, '<br />')
            state.closeNode()
            return
          }
          if (node.content.size > 0)
            return schema.toMarkdown.runner(state, node)
          state.openNode('paragraph')
          state.addNode('html', undefined, '<br />')
          state.closeNode()
        },
      },
    }
  },
)

// The preset drops a terminal heading break, including an explicit HTML
// break that can reopen. Keep the content and each break's own source form.
const headingsWithBreaks = headingSchema.extendSchema((base) => (ctx) => {
  const schema = base(ctx)
  return {
    ...schema,
    attrs: { ...schema.attrs, form: { default: 'atx' } },
    parseMarkdown: {
      ...schema.parseMarkdown,
      runner(state, node, type) {
        // ATX headings occupy one source line; setext headings include an underline.
        const position = node.position
        state.openNode(type, {
          level: node.depth,
          form:
            position && position.end.line > position.start.line
              ? 'setext'
              : 'atx',
        })
        state.next(node.children)
        state.closeNode()
      },
    },
    toMarkdown: {
      ...schema.toMarkdown,
      runner(state, node) {
        state.openNode('heading', undefined, {
          depth: node.attrs.level,
        })
        state.next(node.content)
        state.closeNode()
      },
    },
  }
})

// Milkdown moves spaces out of formatting only from text at its edge, so empty
// text beside formatted text that starts or ends with a space keeps them in
// place for `settleFormatting`.
const edgeSpacesKept = $node('text', () => ({
  ...textSchema.schema,
  toMarkdown: {
    match: (node) => node.type.name === 'text',
    runner(state, node) {
      const text = node.text ?? ''
      const kept = node.marks.length > 0
      // Milkdown leaves out a node's value when it is empty.
      const empty = () =>
        state.addNode('text', undefined, undefined, { value: '' })
      if (kept && text.startsWith(' ')) empty()
      state.addNode('text', undefined, text)
      if (kept && text.endsWith(' ')) empty()
    },
  },
}))

// Soft Markdown breaks still serialize as a single newline. Display the actual
// line boundary rather than a space, so changing editor mode never joins lines.
const visibleSoftbreaks = hardbreakSchema.extendSchema((base) => (ctx) => {
  const schema = base(ctx)
  return {
    ...schema,
    attrs: { ...schema.attrs, isHTML: { default: false } },
    parseDOM: [
      {
        tag: 'br[data-type="softbreak"]',
        getAttrs: () => ({ isInline: true }),
      },
      {
        tag: 'br[data-type="hardbreak"]',
        getAttrs: () => ({ isInline: false }),
      },
      { tag: 'br', getAttrs: () => ({ isInline: false, isHTML: true }) },
    ],
    parseMarkdown: {
      ...schema.parseMarkdown,
      runner(state, node, type) {
        if (
          (node.data as { inkkitHTMLBreak?: boolean } | undefined)
            ?.inkkitHTMLBreak
        )
          state.addNode(type, { isInline: false, isHTML: true })
        else schema.parseMarkdown.runner(state, node, type)
      },
    },
    toMarkdown: {
      ...schema.toMarkdown,
      runner(state, node) {
        if (node.attrs.isHTML) state.addNode('html', undefined, '<br />')
        else schema.toMarkdown.runner(state, node)
      },
    },
    toDOM: (node) =>
      node.attrs.isInline
        ? ['br', { 'data-type': 'softbreak' }]
        : [
            'br',
            { 'data-type': node.attrs.isHTML ? 'htmlbreak' : 'hardbreak' },
          ],
  }
})

const normalizedImages = imageSchema.extendSchema((base) => (ctx) => {
  const schema = base(ctx)
  return {
    ...schema,
    attrs: imageAttrs,
    parseDOM: [
      {
        tag: 'img[src]',
        getAttrs(dom) {
          const src = dom.getAttribute('src') ?? ''
          if (isScriptAddress(src)) return false
          return {
            src,
            alt: dom.getAttribute('alt') ?? '',
            title: dom.getAttribute('title') ?? '',
          }
        },
      },
    ],
    parseMarkdown: {
      ...schema.parseMarkdown,
      runner(state, node, type) {
        state.addNode(type, markdownImageAttrs(node))
      },
    },
    toMarkdown: {
      ...schema.toMarkdown,
      runner(state, node) {
        const raw = namedFileMarkdown(
          node,
          Boolean(node.attrs.inkkitFileInTable),
        )
        if (raw == null) {
          state.addNode('image', undefined, undefined, {
            url: node.attrs.src,
            alt: node.attrs.alt,
            title: node.attrs.title || null,
            inkkitFileSource: authoredFileSource(node),
            inkkitFileInTable: node.attrs.inkkitFileInTable,
          })
          return
        }
        state.addNode('image', undefined, undefined, {
          url: node.attrs.src,
          alt: node.attrs.alt,
          title: node.attrs.title || null,
          inkkitFileRaw: raw,
          inkkitFileTarget: node.attrs.inkkitFileTarget,
          inkkitFileFragment: node.attrs.inkkitFileFragment,
          inkkitFileWidth: fileFields(node).width ?? null,
          inkkitFileInTable: node.attrs.inkkitFileInTable,
        })
      },
    },
  }
})

type CellToMarkdown = ReturnType<
  ReturnType<Parameters<typeof tableCellSchema.extendSchema>[0]>
>['toMarkdown']

// The preset drops a cell's final break, and a paragraph writes an empty one as
// the spacer `<br />`; either reads back differently, so a cell writes its
// paragraph's content directly.
function cellToMarkdown(base: CellToMarkdown): CellToMarkdown {
  return {
    ...base,
    runner(state, node) {
      if (node.childCount === 1 && node.firstChild!.type.name === 'paragraph')
        state.openNode('tableCell').next(node.firstChild!.content).closeNode()
      else base.runner(state, node)
    },
  }
}

// Each break is its own undo step. Never replace an earlier break with a
// paragraph, as the preset does on the second press (even away from its end).
const breakKeymap = $prose(() =>
  keymap({
    'Shift-Enter': (state, dispatch, view) => {
      const { $from } = state.selection
      if (
        !(state.selection instanceof TextSelection) ||
        $from.parent.type.spec.code
      )
        return false
      const isHTML = htmlBreakAt($from)
      if (dispatch) {
        dispatch(
          closeHistory(state.tr)
            .replaceSelectionWith(
              state.schema.nodes.hardbreak!.create({ isHTML }),
              false,
            )
            .scrollIntoView(),
        )
        // Keep subsequent typing out of this break's history event too.
        if (view)
          dispatch(closeHistory(view.state.tr).setMeta('addToHistory', false))
      }
      return true
    },
  }),
)

// A list item that opens with a block, such as a code fence, is held with the
// empty first paragraph the schema requires. Written out, that paragraph would
// be a spacer `<br />` line; without it the item reads back the same.
const listItems = extendListItemSchemaForTask.extendSchema(
  (previous) => (ctx) => {
    const schema = previous(ctx)
    return {
      ...schema,
      toMarkdown: {
        ...schema.toMarkdown,
        runner(state, node) {
          const [first, second] = [node.firstChild, node.maybeChild(1)]
          // A task item's checkbox is written on its first line.
          if (
            node.attrs.checked == null &&
            first?.type.name === 'paragraph' &&
            first.content.size === 0 &&
            second &&
            second.type.name !== 'paragraph' &&
            // An image block reads back as a paragraph in that position.
            second.type.name !== imageBlockName
          )
            node = node.copy(node.content.cut(first.nodeSize))
          schema.toMarkdown.runner(state, node)
        },
      },
    }
  },
)

// Replaces the preset's table schema, so a node view for tables keys on this
// one's node; the preset's own id is never set.
export const tableNode = tableSchema.extendSchema((previous) => (ctx) => ({
  ...previous(ctx),
  content: 'table_header_row table_row*',
}))

export const tables: MilkdownPlugin[] = [
  tableNode,
  tableHeaderRowSchema,
  tableHeaderSchema.extendSchema((previous) => (ctx) => {
    const schema = previous(ctx)
    return {
      ...schema,
      attrs: { ...schema.attrs, alignment: { default: null } },
      toMarkdown: cellToMarkdown(schema.toMarkdown),
      parseDOM: schema.parseDOM?.map((rule) =>
        'tag' in rule
          ? {
              ...rule,
              getAttrs(dom) {
                const attrs = rule.getAttrs?.(dom)
                if (attrs === false) return false
                return {
                  ...attrs,
                  alignment: normalizeTableAlignment(dom),
                }
              },
            }
          : rule,
      ),
    }
  }),
  tableRowSchema,
  tableCellSchema.extendSchema((previous) => (ctx) => {
    const schema = previous(ctx)
    return {
      ...schema,
      attrs: { ...schema.attrs, alignment: { default: null } },
      toMarkdown: cellToMarkdown(schema.toMarkdown),
      parseDOM: schema.parseDOM?.map((rule) =>
        'tag' in rule
          ? {
              ...rule,
              getAttrs(dom) {
                const attrs = rule.getAttrs?.(dom)
                if (attrs === false) return false
                return {
                  ...attrs,
                  alignment: normalizeTableColumnAlignment(dom),
                }
              },
            }
          : rule,
      ),
    }
  }),
  tableEditingPlugin,
  tableKeymap,
  goToNextTableCellCommand,
  goToPrevTableCellCommand,
  insertTableCommand,
  addRowBeforeCommand,
  addRowAfterCommand,
  addColBeforeCommand,
  addColAfterCommand,
  selectRowCommand,
  selectColCommand,
  deleteSelectedCellsCommand,
  setAlignCommand,
  exitTable,
].flat()

export function createDialect(
  images: boolean,
  wikiLinks = false,
  files = false,
): MilkdownPlugin[] {
  return [
    breakKeymap,
    remarkCodeFences,
    remarkReferencesPlugin,
    remarkLinkFormsPlugin,
    remarkFileSourcesPlugin,
    remarkCalloutsPlugin,
    remarkCommentsPlugin,
    wikiLinks || files ? linkedSyntax(wikiLinks, files) : [],
    // Protect unsupported inline HTML before the empty-line plugin consumes break nodes.
    createLiteralPreservation(images || files),
    commonmarkWithLiteralReferences,
    inlineSource,
    preservingSoftBreaks,
    $node('doc', () => ({
      ...docSchema.schema,
      attrs: {
        ...docSchema.schema.attrs,
        [sourceAttribute]: { default: null },
      },
    })),
    references,
    wikiLinks ? [wikiLinkSchema, wikiLinkComposition, wikiLinkInputRule] : [],
    wikiLinks || files ? referenceTableContext : [],
    callouts,
    comments,
    hiddenCommentEditing,
    inlineHighlight,
    htmlMarks,
    preservingCodeBlocks,
    authoredSourcesCtx,
    codeBlockInputRule,
    joinKeepingSourceKeymap,
    preserveSpacerParagraphs,
    edgeSpacesKept,
    visibleSoftbreaks,
    headingsWithBreaks,
    normalizedImages,
    imageBlocks,
    autolinkLiterals,
    storedInlineCode,
    breaksWithoutMarks,
    listItems,
    strikethroughAttr,
    strikethroughSchema,
    strikethroughInputRule,
    strikethroughKeymap,
    toggleStrikethroughCommand,
    wrapInTaskListInputRule,
    smartPunctuation,
    remarkDialectPlugin,
    tables,
    literalBlock,
    checkedParser,
    imageWriter,
  ].flat()
}

export const dialect = createDialect(false)

// One output form, so a document written back unchanged is byte-stable.
export const stringifyOptions: StringifyOptions = {
  bullet: '-',
  emphasis: '*',
  strong: '*',
  fences: true,
  listItemIndent: 'one',
  rule: '-',
}

// Milkdown preserves authored spacer paragraphs with standalone Markdown HTML breaks.
export function serialize(
  ctx: Ctx,
  doc: ProseNode = ctx.get(editorViewCtx).state.doc,
): string {
  if (
    doc.childCount === 1 &&
    doc.firstChild?.type.name === 'paragraph' &&
    doc.firstChild.content.size === 0
  )
    return ''
  return ctx.get(serializerCtx)(doc)
}
