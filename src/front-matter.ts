import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import {
  type EditorState,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from '@milkdown/kit/prose/state'
import {
  type Decoration,
  Decoration as Decorations,
  DecorationSet,
  type EditorView,
  type NodeView,
  type ViewMutationRecord,
} from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import { withoutLeadingBOM } from './bom'
import { displayCtx, type FrontMatterDisplay } from './display'
import { editorLabels } from './labels'
import {
  InkKitError,
  type DocumentContext,
  type EditorLabels,
  type WikiLinkAdapter,
  type WikiLinkReference,
} from './types'

/** One property value, as it is shown. */
export type PropertyValue =
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'date'; source: string; date: Date; time: boolean }
  | { kind: 'link'; href: string }
  | { kind: 'wiki'; reference: WikiLinkReference }
  | { kind: 'list'; items: PropertyValue[] }
  | { kind: 'map'; entries: Property[] }

export interface Property {
  key: string
  value: PropertyValue
}

// The YAML between the delimiters of a front matter block, as the literal
// block holds it: the opening `---` line, the body and the closing `---`.
const yamlBlock = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*$/

/** The YAML body of a front matter block, or undefined when the block is not YAML front matter. */
export function frontMatterBody(node: ProseNode): string | undefined {
  if (node.type.name !== 'literal_markdown') return undefined
  // A comment inside front matter is YAML text to readers, but the block
  // would hold it as a node; such a block shows as source.
  let plain = true
  node.forEach((child) => {
    if (!child.isText) plain = false
  })
  if (!plain) return undefined
  return yamlBlock.exec(withoutLeadingBOM(node.textContent))?.[1]
}

/** What the properties view reaches outside the document. */
export interface FrontMatterRuntime {
  openLink?(href: string): void
  wikiLinks?: WikiLinkAdapter
  capture(): { context: DocumentContext; isCurrent(): boolean }
  active(): boolean
  report(error: unknown): void
}

type ViewState = 'properties' | 'editing'

interface FrontMatterState {
  display: FrontMatterDisplay
  /** Whether this state may draw properties: the reader has arrived and the caret was not in the block. */
  ready: boolean
}

type PropertyReader = (
  body: string,
  wikiLinks: boolean,
) => Property[] | undefined

const frontMatterKey = new PluginKey<FrontMatterState>('inkkitFrontMatter')

// The YAML reader is its own chunk, loaded the first time a document with
// front matter needs it. Until it arrives, front matter shows as source, as
// YAML that is not a mapping does.
let reader: PropertyReader | undefined
let loading: Promise<PropertyReader> | undefined

/** Loads the YAML reader once. A failed load can be tried again by the next caller. */
export function loadPropertyReader(): Promise<PropertyReader> {
  loading ??= import('./front-matter-yaml.js').then(
    (module) => (reader = module.readProperties),
    (error: unknown) => {
      loading = undefined
      throw error
    },
  )
  return loading
}

/** Sets how front matter shows, in the transaction that applies the display preferences. */
export function setFrontMatterDisplay(
  tr: Transaction,
  display: FrontMatterDisplay,
): void {
  tr.setMeta(frontMatterKey, { display })
}

// Parsed properties for each front matter node, so a selection change that
// redraws decorations doesn't read the YAML again.
const parsed = new WeakMap<ProseNode, Property[] | null>()

function shownProperties(
  node: ProseNode,
  wikiLinks: boolean,
): Property[] | undefined {
  if (!reader) return undefined
  const cached = parsed.get(node)
  if (cached !== undefined) return cached ?? undefined
  const body = frontMatterBody(node)
  const properties = body == null ? undefined : reader(body, wikiLinks)
  parsed.set(node, properties ?? null)
  return properties
}

/** The front matter block that shows as properties, when the document has one. */
function shownBlock(
  state: EditorState,
  wikiLinks: boolean,
): { node: ProseNode; properties: Property[] } | undefined {
  const plugin = frontMatterKey.getState(state)
  if (plugin?.display !== 'properties' || !plugin.ready) return undefined
  const node = state.doc.firstChild
  if (!node) return undefined
  const properties = shownProperties(node, wikiLinks)
  return properties ? { node, properties } : undefined
}

/** Whether the selection reaches into the block at the start of the document. */
function editing(state: EditorState, node: ProseNode): boolean {
  const { anchor, head } = state.selection
  const inside = (position: number) => position > 0 && position < node.nodeSize
  return inside(anchor) || inside(head)
}

/** The first place after the front matter where the caret can go. */
function afterFrontMatter(state: EditorState, node: ProseNode) {
  return Selection.findFrom(state.doc.resolve(node.nodeSize), 1, true)
}

/** The end of the last line before the closing delimiter, where editing starts. */
function editingPosition(node: ProseNode): number {
  const text = node.textContent
  return 1 + text.lastIndexOf('\n')
}

const pencil =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M11.6 1.6a1.9 1.9 0 0 1 2.8 2.8l-8.3 8.3-3.6.9.9-3.6 8.2-8.4Zm-7.2 8.9-.4 1.5 1.5-.4 6.9-6.9-1.1-1.1-6.9 6.9Z"/></svg>'

class FrontMatterView implements NodeView {
  readonly dom: HTMLElement
  readonly contentDOM: HTMLElement
  private readonly panel?: HTMLElement
  private shown: Property[] | undefined
  private readonly formats = {
    date: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }),
    time: new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  }

  constructor(
    private node: ProseNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    decorations: readonly Decoration[],
    private readonly labels: EditorLabels,
    private readonly runtime: FrontMatterRuntime,
  ) {
    const source = document.createElement('pre')
    source.className = 'inkkit-literal-markdown'
    source.setAttribute('role', 'group')
    source.setAttribute('aria-label', labels.preservedMarkdown)
    this.contentDOM = source
    const shown = FrontMatterView.state(decorations)
    if (!shown) {
      this.dom = source
      return
    }
    source.classList.add('inkkit-front-matter-source')
    const dom = document.createElement('div')
    dom.className = 'inkkit-front-matter'
    const panel = document.createElement('div')
    panel.className = 'inkkit-front-matter-panel'
    panel.contentEditable = 'false'
    panel.setAttribute('role', 'group')
    panel.setAttribute('aria-label', labels.frontMatter)
    panel.addEventListener('mousedown', (event) => {
      // A click on the panel edits the front matter; a link opens instead.
      if ((event.target as Element).closest('a, [role="link"]')) return
      event.preventDefault()
      this.edit()
    })
    dom.append(panel, source)
    this.dom = dom
    this.panel = panel
    this.apply(shown)
  }

  /** The front matter state a block's decorations give it, or undefined for a plain literal block. */
  private static state(
    decorations: readonly Decoration[],
  ): { view: ViewState; properties: Property[] } | undefined {
    for (const decoration of decorations) {
      const spec = decoration.spec as
        { inkkitFrontMatter?: ViewState; properties?: Property[] } | undefined
      if (spec?.inkkitFrontMatter && spec.properties)
        return { view: spec.inkkitFrontMatter, properties: spec.properties }
    }
    return undefined
  }

  update(node: ProseNode, decorations: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    const shown = FrontMatterView.state(decorations)
    // A block that starts or stops being front matter is drawn afresh.
    if (Boolean(shown) !== Boolean(this.panel)) return false
    this.node = node
    if (shown) this.apply(shown)
    return true
  }

  private apply(shown: { view: ViewState; properties: Property[] }): void {
    this.dom.dataset.state = shown.view
    if (shown.properties === this.shown) return
    this.shown = shown.properties
    this.render(shown.properties)
  }

  private edit(): void {
    const position = this.getPos()
    if (position == null || !this.view.editable) return
    const { state } = this.view
    this.view.focus()
    this.view.dispatch(
      state.tr
        .setSelection(
          TextSelection.create(
            state.doc,
            position + editingPosition(this.node),
          ),
        )
        .scrollIntoView(),
    )
  }

  private render(properties: Property[]): void {
    const panel = this.panel!
    const list = this.list(properties)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'inkkit-front-matter-edit'
    button.setAttribute('aria-label', this.labels.editFrontMatter)
    button.title = this.labels.editFrontMatter
    button.innerHTML = pencil
    button.addEventListener('click', (event) => {
      event.preventDefault()
      this.edit()
    })
    panel.replaceChildren(list, button)
  }

  private list(properties: Property[]): HTMLElement {
    const list = document.createElement('dl')
    list.className = 'inkkit-properties'
    for (const property of properties) {
      const row = document.createElement('div')
      row.className = 'inkkit-property'
      const key = document.createElement('dt')
      key.textContent = property.key
      const value = document.createElement('dd')
      value.append(this.value(property.value))
      row.append(key, value)
      list.append(row)
    }
    return list
  }

  private value(value: PropertyValue): Node {
    switch (value.kind) {
      case 'empty': {
        const empty = document.createElement('span')
        empty.className = 'inkkit-property-empty'
        empty.textContent = '—'
        return empty
      }
      case 'text':
        return document.createTextNode(value.text)
      case 'boolean': {
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = value.value
        box.disabled = true
        box.tabIndex = -1
        box.className = 'inkkit-property-check'
        return box
      }
      case 'date': {
        const time = document.createElement('time')
        time.dateTime = value.source
        time.title = value.source
        time.textContent = (
          value.time ? this.formats.time : this.formats.date
        ).format(value.date)
        return time
      }
      case 'link': {
        const link = document.createElement('a')
        link.href = value.href
        link.className = 'inkkit-property-link'
        link.textContent = value.href.replace(/^mailto:/i, '')
        link.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          try {
            this.runtime.openLink?.(value.href)
          } catch (error) {
            this.runtime.report(error)
          }
        })
        return link
      }
      case 'wiki': {
        const link = document.createElement('span')
        link.className = 'inkkit-property-link'
        link.setAttribute('role', 'link')
        link.tabIndex = 0
        link.textContent = value.reference.label
        const open = (event: Event) => {
          event.preventDefault()
          event.stopPropagation()
          const adapter = this.runtime.wikiLinks
          if (!adapter || !this.runtime.active()) return
          const captured = this.runtime.capture()
          try {
            if (captured.isCurrent())
              adapter.open(value.reference, captured.context)
          } catch (error) {
            this.runtime.report(error)
          }
        }
        link.addEventListener('click', open)
        link.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') open(event)
        })
        return link
      }
      case 'list': {
        if (!value.items.length) return this.value({ kind: 'empty' })
        const items = document.createElement('span')
        items.className = 'inkkit-property-list'
        for (const item of value.items) {
          const chip = document.createElement('span')
          chip.className =
            item.kind === 'map'
              ? 'inkkit-property-item'
              : item.kind === 'link' || item.kind === 'wiki'
                ? 'inkkit-property-chip inkkit-property-chip-link'
                : 'inkkit-property-chip'
          chip.append(this.value(item))
          items.append(chip)
        }
        return items
      }
      case 'map':
        return value.entries.length
          ? this.list(value.entries)
          : this.value({ kind: 'empty' })
    }
  }

  stopEvent(event: Event): boolean {
    return Boolean(
      this.panel &&
      event.target instanceof Node &&
      this.panel.contains(event.target),
    )
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return Boolean(
      this.panel &&
      mutation.type !== 'selection' &&
      this.panel.contains(mutation.target),
    )
  }
}

/**
 * With the `frontMatter: 'properties'` display preference, YAML front matter shows as a list of
 * its properties. Clicking the list, or moving the caret into it, shows the YAML to edit as
 * written; the caret leaving shows the list again. Only the drawing changes: the block is the
 * same literal block, saved as typed.
 */
export function frontMatter(runtime: FrontMatterRuntime) {
  return $prose((ctx) => {
    const wikiLinks = Boolean(runtime.wikiLinks)
    const labels = () => editorLabels(ctx)
    // The view while this plugin's view is alive. Redrawing the block under
    // a composition could end it, so nothing is drawn while `composing`.
    let current: EditorView | undefined
    let pending = false
    let failed = false

    /** Reports a failure of the properties view, once, while the editor is alive. */
    const fail = (message: string, cause: unknown) => {
      failed = true
      if (current)
        runtime.report(new InkKitError('internal', message, { cause }))
    }

    /** Asks the plugin to draw the card, if the reader is here and nothing holds it back. */
    const redraw = () => {
      const view = current
      if (!view || view.composing || !reader || !runtime.active()) return
      const plugin = frontMatterKey.getState(view.state)
      if (plugin?.display !== 'properties' || plugin.ready) return
      view.dispatch(
        view.state.tr
          .setMeta(frontMatterKey, {})
          .setMeta('addToHistory', false),
      )
    }

    const request = () => {
      const view = current
      if (!view || pending || failed || reader) return
      const state = view.state
      if (frontMatterKey.getState(state)?.display !== 'properties') return
      const first = state.doc.firstChild
      if (!first || frontMatterBody(first) == null) return
      pending = true
      loadPropertyReader().then(
        () => {
          pending = false
          // Properties are read from the document as it is now, so a document or a
          // preference that changed meanwhile draws nothing for the old one.
          try {
            redraw()
          } catch (error) {
            fail(
              'The front matter could not be shown as properties, so it shows as source',
              error,
            )
          }
        },
        (error: unknown) => {
          pending = false
          fail(
            'The front matter reader could not be loaded, so front matter shows as source',
            error,
          )
        },
      )
    }

    return new Plugin<FrontMatterState>({
      key: frontMatterKey,
      state: {
        init: () => ({
          display: ctx.get(displayCtx.key)().frontMatter,
          ready: reader !== undefined,
        }),
        apply(tr, value) {
          const change = tr.getMeta(frontMatterKey) as
            Partial<FrontMatterState> | undefined
          if (!change) return value
          const next = { ...value, ...change }
          return next.display === value.display && next.ready === value.ready
            ? value
            : next
        },
      },
      // The card appears once the reader is here, and never under a caret that
      // is editing the block or during a composition: redrawing the block then
      // could end the composition. Any later transaction tries again.
      appendTransaction(_transactions, _before, state) {
        const plugin = frontMatterKey.getState(state)
        if (!reader || plugin?.display !== 'properties' || plugin.ready)
          return null
        if (current?.composing) return null
        const first = state.doc.firstChild
        if (first && frontMatterBody(first) != null && editing(state, first))
          return null
        return state.tr
          .setMeta(frontMatterKey, { ready: true })
          .setMeta('addToHistory', false)
      },
      view(view) {
        // ProseMirror makes the plugin view again for each loaded document, which is a
        // new need: a reader that failed to load is tried again.
        current = view
        failed = false
        request()
        return {
          update(updated, previous) {
            // A new display preference makes a new plugin state, which is a new need too.
            if (
              frontMatterKey.getState(previous) !==
              frontMatterKey.getState(updated.state)
            )
              failed = false
            request()
          },
          destroy() {
            current = undefined
          },
        }
      },
      props: {
        handleDOMEvents: {
          // After ProseMirror has ended the composition, the card the composition held back.
          compositionend() {
            setTimeout(redraw)
            return false
          },
        },
        decorations(state) {
          const shown = shownBlock(state, wikiLinks)
          if (!shown) return DecorationSet.empty
          return DecorationSet.create(state.doc, [
            Decorations.node(
              0,
              shown.node.nodeSize,
              {},
              {
                inkkitFrontMatter: editing(state, shown.node)
                  ? 'editing'
                  : 'properties',
                properties: shown.properties,
              },
            ),
          ])
        },
        nodeViews: {
          literal_markdown: (node, view, getPos, decorations) =>
            new FrontMatterView(
              node,
              view,
              getPos,
              decorations,
              labels(),
              runtime,
            ),
        },
        handleKeyDown(view, event) {
          const { state } = view
          const shown = shownBlock(state, wikiLinks)
          if (!shown || event.metaKey || event.ctrlKey || event.altKey)
            return false
          const { selection } = state
          if (editing(state, shown.node)) {
            if (event.key !== 'Escape') return false
            const after = afterFrontMatter(state, shown.node)
            if (!after) return false
            view.dispatch(state.tr.setSelection(after).scrollIntoView())
            return true
          }
          const first = afterFrontMatter(state, shown.node)
          if (!selection.empty || !first || selection.from !== first.from)
            return false
          if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
            view.dispatch(
              state.tr
                .setSelection(
                  TextSelection.create(state.doc, editingPosition(shown.node)),
                )
                .scrollIntoView(),
            )
            return true
          }
          // Joining would put text into front matter that isn't showing.
          if (event.key === 'Backspace')
            return selection.$from.parent.content.size > 0
          return false
        },
      },
    })
  })
}
