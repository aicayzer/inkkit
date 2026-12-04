import { editorViewCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import {
  Fragment,
  Slice,
  type Node as ProseNode,
} from '@milkdown/kit/prose/model'
import {
  formatHandlers,
  type FormatHandler,
  type FormatSource,
} from './formats'
import {
  sourceAttribute,
  cleanSourceDoc,
  withoutTypedEndBlanks,
  type SourceProvenance,
} from './source'
import { assertCommentsEndWhereWritten } from './comments'
import { coded } from './errors'
import type { DocumentFormat } from './types'

interface DocumentRuntime {
  ctx(): Ctx
  literal(): boolean
  pending(): string | undefined
}

export class EditorDocument {
  handler: FormatHandler = formatHandlers.md
  original = ''
  private sourcePreservations = new WeakMap<SourceProvenance, FormatSource>()
  private sourceTexts = new WeakMap<ProseNode, string>()
  private preservation?: FormatSource
  private carried?: WeakSet<ProseNode>

  constructor(private readonly runtime: DocumentRuntime) {}

  get format(): DocumentFormat {
    return this.handler.format
  }

  resetCaches(): void {
    this.sourcePreservations = new WeakMap()
    this.sourceTexts = new WeakMap()
  }

  loaded(source: FormatSource): void {
    this.preservation = source
    this.carried = undefined
  }

  carry(nodes: readonly ProseNode[]): void {
    for (const node of nodes) (this.carried ??= new WeakSet()).add(node)
  }

  remember(doc: ProseNode, text: string): void {
    this.sourceTexts.set(doc, text)
  }

  parseSource(text: string, provenance: SourceProvenance): ProseNode {
    try {
      const source = this.handler.parse(this.runtime.ctx(), text)
      if (source.serialize) this.sourcePreservations.set(provenance, source)
      return source.baseline
    } catch (error) {
      throw coded(error, 'preservation')
    }
  }

  currentText(doc?: ProseNode): string {
    const pending = this.runtime.pending()
    if (!doc && pending !== undefined) return pending
    doc ??= this.runtime.ctx().get(editorViewCtx).state.doc
    const cached = this.sourceTexts.get(doc)
    if (cached !== undefined) return cached
    const provenance = doc.attrs[sourceAttribute] as SourceProvenance | null
    if (this.handler.literalOnly) return provenance?.text ?? this.original
    let text: string
    try {
      const preservation = this.preservationOf(doc)
      text = preservation.serialize!(
        this.savedDocument(doc, preservation),
        this.carried,
      )
    } catch (error) {
      throw coded(error, 'preservation')
    }
    this.sourceTexts.set(doc, text)
    return text
  }

  private preservationOf(doc: ProseNode): FormatSource {
    const provenance = doc.attrs[sourceAttribute] as SourceProvenance | null
    if (!provenance) return this.preservation!
    let preservation = this.sourcePreservations.get(provenance)
    if (!preservation) {
      preservation = this.handler.parse(this.runtime.ctx(), provenance.text)
      this.sourcePreservations.set(provenance, preservation)
    }
    return preservation
  }

  /** A Markdown line is complete only at its end, so a block the edit reached saves without a pending break or trailing spaces. An RTF break or space is content. */
  savedDocument(
    doc: ProseNode,
    preservation = this.preservationOf(doc),
  ): ProseNode {
    if (this.handler.richText || this.handler.literalOnly) return doc
    return withoutTypedEndBlanks(
      cleanSourceDoc(doc, preservation.baseline),
      preservation.baseline,
    )
  }

  // Typed source is read from the text, since replacing the formatted document would merge its undo steps.
  exportDocument(text: string): ProseNode {
    const { doc } = this.runtime.ctx().get(editorViewCtx).state
    if (this.runtime.pending() === undefined) return doc
    return this.handler.pendingExport(this.runtime.ctx(), text) ?? doc
  }

  sameDocument(after: ProseNode, before: ProseNode): boolean {
    if (after === before) return true
    if (!after.eq(before)) return false
    if (!this.carried || !this.preservation) return true
    try {
      return this.currentText(after) === this.currentText(before)
    } catch {
      return false
    }
  }

  /** `written` is false for history steps and source replacement, which may restore a document holding comment text the formatted editor would refuse typed. */
  assertPreserved(before: ProseNode, after: ProseNode, written = true): void {
    if (this.runtime.literal() || this.sameDocument(after, before)) return
    if (written) assertCommentsEndWhereWritten(before, after)
    if (this.preservation) this.currentText(after)
  }

  authoredSources(
    doc: ProseNode,
    positions: readonly number[],
  ): Map<number, string> {
    const none = new Map<number, string>()
    if (this.runtime.literal() || this.handler.richText || !positions.length)
      return none
    try {
      let marked = doc
      // Marking the last position first leaves the earlier ones where they are.
      for (let index = positions.length - 1; index >= 0; index--) {
        const pos = positions[index]!
        const node = doc.nodeAt(pos)
        if (!node?.isTextblock) return none
        marked = marked.replace(
          pos + 1,
          pos + node.nodeSize - 1,
          new Slice(
            Fragment.from(doc.type.schema.text(`\uE000${index}\uE001`)),
            0,
            0,
          ),
        )
      }
      const text = this.currentText(doc)
      const pieces = this.currentText(marked).split(/\uE000(\d+)\uE001/)
      if (pieces.length !== positions.length * 2 + 1) return none
      for (let index = 0; index < positions.length; index++)
        if (pieces[index * 2 + 1] !== String(index)) return none
      const first = pieces[0]!
      const last = pieces.at(-1)!
      if (!text.startsWith(first) || !text.endsWith(last)) return none
      const found = new Map<number, string>()
      let cursor = first.length
      const end = text.length - last.length
      for (let index = 0; index < positions.length; index++) {
        const lastBlock = index + 1 === positions.length
        const next = lastBlock ? '' : pieces[index * 2 + 2]!
        if (!lastBlock && !next) return none
        const at = lastBlock ? end : text.indexOf(next, cursor)
        if (at < 0 || at > end) return none
        found.set(positions[index]!, text.slice(cursor, at))
        cursor = at + next.length
      }
      return cursor === end ? found : none
    } catch {
      return none
    }
  }
}
