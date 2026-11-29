import {
  Editor,
  defaultValueCtx,
  editorStateOptionsCtx,
  schemaCtx,
  prosePluginsCtx,
  editorViewOptionsCtx,
  remarkStringifyOptionsCtx,
  rootCtx,
  inputRulesCtx,
} from '@milkdown/kit/core'
import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'
import {
  EditorState,
  Plugin,
  PluginKey,
  type Transaction,
} from '@milkdown/kit/prose/state'
import type { InputRule } from '@milkdown/kit/prose/inputrules'
import { formatInput, formatInputCtx, type FormatInput } from './format-input'
import { formatNeutralRules } from './smart-punctuation'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { SearchQuery, setSearchState } from 'prosemirror-search'
import { terminalSelection } from './editor-selection'
import type { EditorView } from '@milkdown/kit/prose/view'
import { $prose, type $UserKeymap } from '@milkdown/kit/utils'
import {
  blockquoteKeymap,
  bulletListKeymap,
  codeBlockKeymap,
  emphasisKeymap,
  headingKeymap,
  inlineCodeKeymap,
  listItemKeymap,
  orderedListKeymap,
  paragraphKeymap,
  strongKeymap,
} from '@milkdown/kit/preset/commonmark'
import { strikethroughKeymap, tableKeymap } from '@milkdown/kit/preset/gfm'
import { history, historyKeymap } from '@milkdown/kit/plugin/history'
import { clipboard } from '@milkdown/kit/plugin/clipboard'
import { authoredSourcesCtx, type AuthoredSources } from './block-conversion'
import { smartPunctuationCtx } from './smart-punctuation'
import { pairBracketsCtx, pairEpochCtx, pairing } from './pairing'
import { linkSchemesCtx } from './link-safety'
import { labelsCtx, defaultLabels } from './labels'
import { codeControlCtx, codeControlsPlugin } from './code-controls'
import { codeLineNumbers, setLineNumbers } from './code-line-numbers'
import { frontMatter, setFrontMatterDisplay } from './front-matter'
import { displayCtx, type DisplayState } from './display'
import { headingFold, setHeadingFolding } from './heading-fold'
import { tableControlCtx, tableBlock } from './table-block'
import { createDialect, stringifyOptions } from './dialect'
import { tablePlugins } from './tables'
import { cursor } from './cursor'
import { visibleClipboard } from './clipboard'
import { highlightKeymap } from './inline-highlight'
import { taskListPlugin } from './tasks'
import { literalEnter, literalReread } from './literal-edits'
import { htmlSourceBlocks } from './html-source-blocks'
import { codeCopyPlugin, placeholderPlugin } from './decorations'
import { diagramsAvailable, mermaidPreview, type DiagramStore } from './mermaid'
import { selectionPlugin } from './selection'
import { drawnCaretPlugin, drawsOverlays } from './drawn-caret'
import { search } from './search'
import { wikiLinkView } from './wiki-view'
import { imageView } from './images'
import {
  undoTypedRule,
  quoteBackspace,
  calloutEnter,
  lazyTagEnter,
  taskItemEnter,
  listItemEnter,
  listItemBackspace,
  nestedItemEnter,
  rejoinLists,
  movedListItems,
  textInputPolicy,
} from './editor-input'
import type { EditorOptions } from './editor'
import type { DocumentContext } from './types'

interface MilkdownRuntime {
  diagrams: DiagramStore
  plugins: {
    indent: Plugin
    paste: MilkdownPlugin
    suggestions: MilkdownPlugin
    keymap: MilkdownPlugin
    change: MilkdownPlugin
    historyInput: MilkdownPlugin
    policy: MilkdownPlugin
  }
  authoredSources: AuthoredSources
  format: FormatInput
  smartPunctuation(): boolean
  pairBrackets(): boolean
  pairEpoch(): number
  continueLists(): boolean
  display(): DisplayState
  linkSchemes: ReadonlySet<string>
  mutate(operation: () => boolean): boolean
  dispatchTransaction(view: EditorView, transaction: Transaction): void
  revealSelection(): void
  visibleRect: Parameters<typeof codeControlsPlugin>[0]
  capture(): { context: DocumentContext; isCurrent(): boolean }
  active(): boolean
  editable(): boolean
  canMutate(): boolean
  report(error: unknown): void
  copy?(text: string): void
  openLink?(href: string): void
}

/** Assemble plugins in their input and transaction precedence order. The facade owns mutation guards. */
export async function createMilkdownEditor(
  root: HTMLElement,
  options: EditorOptions,
  runtime: MilkdownRuntime,
): Promise<Editor> {
  const drawn =
    options.rendering?.drawnSelection !== false &&
    drawsOverlays(root.ownerDocument.defaultView)
  return Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root)
      ctx.set(authoredSourcesCtx.key, (doc, positions) =>
        runtime.authoredSources(doc, positions),
      )
      ctx.set(smartPunctuationCtx.key, () => runtime.smartPunctuation())
      ctx.set(pairBracketsCtx.key, () => runtime.pairBrackets())
      ctx.set(pairEpochCtx.key, () => runtime.pairEpoch())
      ctx.set(displayCtx.key, () => runtime.display())
      ctx.set(formatInputCtx.key, runtime.format)
      ctx.set(linkSchemesCtx.key, runtime.linkSchemes)
      ctx.update(labelsCtx.key, () => ({
        ...defaultLabels,
        ...options.labels,
      }))
      ctx.set(codeControlCtx.key, (operation) => runtime.mutate(operation))
      ctx.set(tableControlCtx.key, (operation) => runtime.mutate(operation))
      ctx.set(defaultValueCtx, '')
      ctx.set(remarkStringifyOptionsCtx, stringifyOptions)
      ctx.update(editorStateOptionsCtx, (override) => (options) => {
        const next = override(options)
        return {
          ...next,
          plugins: [...(next.plugins ?? []), runtime.plugins.indent],
        }
      })
      // The preset binds Tab, Shift-Tab, Mod-[ and Mod-] to list indentation. The keymap's
      // `indent` and `outdent` bind it instead.
      ctx.update(listItemKeymap.key, (keys) => ({
        ...keys,
        SinkListItem: { shortcuts: [] },
        LiftListItem: { shortcuts: [] },
      }))
      // Formatting keys are the app's to set, through setKeymap; the presets' own go.
      const unbind = <K extends string>(
        keymap: $UserKeymap<string, K>,
        keep: K[] = [],
      ) =>
        ctx.update(keymap.key, (keys) => {
          const cleared = { ...keys }
          for (const name of Object.keys(cleared) as K[]) {
            if (!keep.includes(name)) cleared[name] = { shortcuts: [] }
          }
          return cleared
        })
      unbind(tableKeymap, ['NextCell', 'PrevCell'])
      unbind(historyKeymap)
      unbind(strongKeymap)
      unbind(emphasisKeymap)
      unbind(inlineCodeKeymap)
      unbind(strikethroughKeymap)
      unbind(highlightKeymap)
      unbind(headingKeymap, ['DowngradeHeading'])
      unbind(paragraphKeymap)
      unbind(blockquoteKeymap)
      unbind(codeBlockKeymap)
      unbind(bulletListKeymap)
      unbind(orderedListKeymap)
      ctx.update(editorViewOptionsCtx, (options) => ({
        ...options,
        dispatchTransaction: function (this: EditorView, tr) {
          runtime.dispatchTransaction(this, tr)
        },
        handleScrollToSelection: () => {
          runtime.revealSelection()
          return true
        },
      }))
    })
    .use(labelsCtx)
    .use(displayCtx)
    .use(linkSchemesCtx)
    .use(formatInputCtx)
    .use(richTextGuard)
    .use(pairing)
    .use(runtime.plugins.paste)
    .use(visibleClipboard)
    .use(runtime.plugins.suggestions)
    .use(runtime.plugins.keymap)
    .use(
      createDialect(
        Boolean(options.images || options.files),
        Boolean(options.wikiLinks),
        Boolean(options.files),
      ),
    )
    .use(codeControlCtx)
    .use(codeControlsPlugin(() => runtime.visibleRect()))
    .use(tablePlugins)
    .use(tableBlock)
    .use(runtime.plugins.change)
    .use(runtime.plugins.historyInput)
    .use(history)
    .use(clipboard)
    .use(cursor)
    .use(taskListPlugin((operation) => runtime.mutate(operation)))
    .use(undoTypedRule)
    .use(quoteBackspace)
    .use(lazyTagEnter)
    .use(calloutEnter)
    .use(literalEnter)
    .use(htmlSourceBlocks)
    .use(literalReread)
    .use(listItemEnter(() => runtime.continueLists()))
    .use(taskItemEnter)
    .use(listItemBackspace)
    .use(nestedItemEnter)
    .use(rejoinLists)
    .use(movedListItems)
    .use(textInputPolicy)
    .use(runtime.copy ? codeCopyPlugin((text) => runtime.copy?.(text)) : [])
    .use(placeholderPlugin)
    .use(headingFold)
    .use(codeLineNumbers)
    .use(
      frontMatter({
        openLink: runtime.openLink,
        wikiLinks: options.wikiLinks,
        capture: () => runtime.capture(),
        active: () => runtime.active(),
        report: (error) => runtime.report(error),
      }),
    )
    .use(
      options.rendering?.codeHighlighting === false
        ? []
        : (await import('./highlight.js')).highlightPlugin,
    )
    .use(
      options.rendering?.diagramPreview === false || !diagramsAvailable()
        ? []
        : mermaidPreview(runtime.diagrams, (error) => runtime.report(error)),
    )
    .use(selectionPlugin(drawn))
    .use(drawn ? drawnCaretPlugin : [])
    .use($prose(() => search()))
    .use(runtime.plugins.policy)
    .use(
      options.wikiLinks
        ? wikiLinkView(options.wikiLinks, {
            capture: () => runtime.capture(),
            active: () => runtime.active(),
            editable: () => runtime.editable(),
            labels: { ...defaultLabels, ...options.labels },
            error: (error) => runtime.report(error),
          })
        : [],
    )
    .use(
      options.images || options.files
        ? imageView(
            options.images,
            {
              capture: () => runtime.capture(),
              active: () => runtime.active(),
              labels: { ...defaultLabels, ...options.labels },
              error: (error) => runtime.report(error),
            },
            options.files,
            runtime.canMutate,
          )
        : [],
    )
    .create()
    .then((editor) => {
      markdownInputRules(editor.ctx)
      return editor
    })
}

type RuleHandler = Exclude<ConstructorParameters<typeof InputRule>[1], string>

/** Markdown input rules, such as `# ` for a heading, do nothing in a format that is not Markdown.
 *  Rules that are not Markdown syntax, such as smart punctuation, keep applying. */
function markdownInputRules(ctx: Ctx): void {
  for (const rule of ctx.get(inputRulesCtx)) {
    if (formatNeutralRules.has(rule)) continue
    const held = rule as InputRule & { handler: RuleHandler }
    const handler = held.handler
    held.handler = (state, match, start, end) =>
      formatInput(ctx).markdownInput()
        ? handler(state, match, start, end)
        : null
  }
}

/**
 * In a format that holds less than Markdown, such as RTF, refuses any transaction that would bring
 * in a node, mark or structure the format cannot hold, so a disallowed edit changes nothing. A
 * link's underline, which RTF does not keep, is removed in the same step.
 */
const richTextGuard = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey('inkkitRichTextGuard'),
      filterTransaction(tr, state) {
        const rich = formatInput(ctx).richText()
        return !rich || rich.allows(tr, state)
      },
      appendTransaction(transactions, oldState, newState) {
        const rich = formatInput(ctx).richText()
        if (!rich || !transactions.some((tr) => tr.docChanged)) return null
        const start = oldState.doc.content.findDiffStart(newState.doc.content)
        if (start == null) return null
        const end = oldState.doc.content.findDiffEnd(newState.doc.content)!.b
        const ranges = rich.linkedUnderlines(
          newState.doc,
          start,
          Math.max(start, end),
        )
        if (!ranges.length) return null
        const tr = newState.tr
        for (const { from, to } of ranges)
          tr.removeMark(from, to, newState.schema.marks.underline!)
        if (newState.storedMarks) tr.setStoredMarks(newState.storedMarks)
        return tr
      },
    }),
)

export function createDocumentState(ctx: Ctx, doc: ProseNode): EditorState {
  return EditorState.create(
    ctx.get(editorStateOptionsCtx)({
      schema: ctx.get(schemaCtx),
      doc,
      plugins: ctx.get(prosePluginsCtx),
    }),
  )
}

export function initialDocumentSelection(state: EditorState): Transaction {
  const end = terminalSelection(state.doc)
  return setSearchState(
    state.tr.setSelection(end),
    new SearchQuery({ search: '' }),
  )
}

/** Applies the display preferences to the loaded document in one transaction outside the history. */
export function applyDisplay(view: EditorView, display: DisplayState): void {
  const tr = view.state.tr.setMeta('addToHistory', false)
  setHeadingFolding(tr, display.foldHeadings)
  setLineNumbers(tr, display.codeLineNumbers)
  setFrontMatterDisplay(tr, display.frontMatter)
  view.dispatch(tr)
}
