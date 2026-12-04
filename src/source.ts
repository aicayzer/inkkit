import { closesInMark, inMarkPair } from './inline-html-marks'
import { matchingTextEdges } from './text-edges'
import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model'
import { literalCommentSpans } from './comments'
import type { DocumentFormat } from './types'
import type { SourceChange } from './source-typing'

export const sourceAttribute = 'inkkitSource'
export interface SourceProvenance {
  readonly text: string
  readonly format: DocumentFormat
  readonly from: number
  readonly to: number
}

// Transient trailing breaks stay in the editing document and history, but preservation is not asked to save a boundary CommonMark cannot reopen.
const completedLines = new WeakMap<ProseNode, WeakMap<ProseNode, ProseNode>>()
const noBaseline = {} as ProseNode
const loadedBreaks = new WeakMap<ProseNode, WeakSet<ProseNode>>()

// A break that ends a loaded paragraph inside a mark pair came from the source, so it is kept where an edit could not write one.
function authoredBreaks(baseline: ProseNode): WeakSet<ProseNode> {
  let breaks = loadedBreaks.get(baseline)
  if (!breaks) {
    breaks = new WeakSet()
    baseline.descendants((node) => {
      if (!node.isTextblock) return true
      const last = node.lastChild
      if (last && inMarkPair(last)) breaks!.add(last)
      return false
    })
    loadedBreaks.set(baseline, breaks)
  }
  return breaks
}

function completedSource(node: ProseNode, baseline?: ProseNode): ProseNode {
  let cache = completedLines.get(baseline ?? noBaseline)
  if (!cache)
    completedLines.set(baseline ?? noBaseline, (cache = new WeakMap()))
  const cached = cache.get(node)
  if (cached) return cached
  let result = node
  if (
    node.type.name === 'paragraph' ||
    (node.type.name === 'heading' && node.attrs.form === 'setext')
  ) {
    let end = node.content.size
    for (let index = node.childCount - 1; index >= 0; index--) {
      const child = node.child(index)
      if (
        child.type.name !== 'hardbreak' ||
        child.attrs.isInline ||
        child.attrs.isHTML ||
        closesInMark(child) ||
        (baseline && authoredBreaks(baseline).has(child))
      )
        break
      end -= child.nodeSize
    }
    if (end !== node.content.size) result = node.copy(node.content.cut(0, end))
  } else if (!node.isLeaf && !node.isTextblock) {
    const children: ProseNode[] = []
    node.forEach((child) => children.push(completedSource(child, baseline)))
    if (children.some((child, index) => child !== node.child(index)))
      result = node.copy(Fragment.fromArray(children))
  }
  cache.set(node, result)
  return result
}

// Markdown trims trailing spaces and tabs, so saving them takes `&#x20;`, which other apps show as text. A block of only spaces keeps them, and so do spaces after a soft break, or the block would end in a line ending Markdown drops.
function withoutEndBlanks(node: ProseNode): ProseNode {
  if (node.type.name !== 'paragraph' && node.type.name !== 'heading')
    return node
  let end = node.content.size,
    blanks = false
  for (let index = node.childCount - 1; index >= 0; index--) {
    const child = node.child(index)
    if (child.type.name === 'hardbreak' && !child.attrs.isHTML) {
      if (child.attrs.isInline || inMarkPair(child)) return node
      end -= child.nodeSize
      continue
    }
    if (child.isText && !child.marks.some((mark) => mark.type.spec.code)) {
      const kept = child.text!.replace(/[ \t]+$/, '').length
      blanks ||= kept < child.nodeSize
      end -= child.nodeSize - kept
      if (!kept) continue
    }
    return blanks ? node.copy(node.content.cut(0, end)) : node
  }
  return node
}

interface LoadedEnds {
  readonly spaced: Map<string, ProseNode[]>
  readonly results: WeakMap<ProseNode, ProseNode>
}
const loadedEnds = new WeakMap<ProseNode, LoadedEnds>()
const endKey = (node: ProseNode) => `${node.type.name}\0${node.textContent}`

/** Typed text usually ends in a space: iOS predictive text adds one after each word. A block that reads as one of `baseline`'s keeps its own, so an unedited document saves its bytes. */
export function withoutTypedEndBlanks(
  doc: ProseNode,
  baseline: ProseNode,
): ProseNode {
  let loaded = loadedEnds.get(baseline)
  if (!loaded) {
    const spaced = new Map<string, ProseNode[]>()
    baseline.descendants((node) => {
      if (!node.isTextblock) return true
      if (withoutEndBlanks(node) !== node) {
        const key = endKey(node)
        spaced.set(key, [...(spaced.get(key) ?? []), node])
      }
      return false
    })
    loaded = { spaced, results: new WeakMap() }
    loadedEnds.set(baseline, loaded)
  }
  const { spaced, results } = loaded
  const visit = (node: ProseNode): ProseNode => {
    const cached = results.get(node)
    if (cached) return cached
    let result = node
    if (node.isTextblock) {
      const trimmed = withoutEndBlanks(node)
      if (
        trimmed !== node &&
        !spaced.get(endKey(node))?.some((loaded) => loaded.eq(node))
      )
        result = trimmed
    } else if (!node.isLeaf) {
      const children: ProseNode[] = []
      node.forEach((child) => children.push(visit(child)))
      if (children.some((child, index) => child !== node.child(index)))
        result = node.copy(Fragment.fromArray(children))
    }
    results.set(node, result)
    return result
  }
  return visit(doc)
}

export function cleanSourceDoc(
  doc: ProseNode,
  baseline?: ProseNode,
): ProseNode {
  doc = completedSource(doc, baseline)
  return doc.attrs[sourceAttribute] == null
    ? doc
    : doc.type.create({ ...doc.attrs, [sourceAttribute]: null }, doc.content)
}

export function rawOffset(source: string, normalized: number): number {
  let position = 0,
    count = 0
  while (position < source.length && count < normalized) {
    if (source[position] === '\r' && source[position + 1] === '\n') position++
    position++
    count++
  }
  return position
}

export function normalizedOffset(source: string, raw: number): number {
  return source.slice(0, raw).replace(/\r\n?/g, '\n').length
}

export function editedPlainSource(previous: string, value: string): string {
  const normalized = previous.replace(/\r\n?/g, '\n')
  if (normalized === value) return previous
  const { prefix, suffix } = matchingTextEdges(normalized, value)
  const ending = /\r\n|\r|\n/.exec(previous)?.[0] ?? '\n'
  return (
    previous.slice(0, rawOffset(previous, prefix)) +
    value
      .slice(prefix, value.length - suffix)
      .replace(/\r\n?/g, '\n')
      .replaceAll('\n', ending) +
    previous.slice(rawOffset(previous, normalized.length - suffix))
  )
}

/** Offsets are of the `\n` form the surface shows; each change lands where it falls, so untouched line endings, including mixed ones, stay. New endings take the document's first. */
export function changedSource(
  previous: string,
  changes: readonly SourceChange[],
): string {
  if (!changes.length) return previous
  const ending = /\r\n|\r|\n/.exec(previous)?.[0] ?? '\n'
  let result = ''
  let cursor = 0
  let raw = 0
  let count = 0
  const rawAt = (normalized: number) => {
    while (raw < previous.length && count < normalized) {
      if (previous[raw] === '\r' && previous[raw + 1] === '\n') raw++
      raw++
      count++
    }
    return raw
  }
  for (const { from, to, text } of changes) {
    const start = rawAt(from)
    const stop = rawAt(to)
    result +=
      previous.slice(cursor, start) +
      text.replace(/\r\n?/g, '\n').replaceAll('\n', ending)
    cursor = stop
  }
  return result + previous.slice(cursor)
}

export function sourceSelection(
  source: string,
  start: number,
  end: number,
): { markdown: string; shareable: string } {
  const from = rawOffset(source, start),
    to = rawOffset(source, end)
  let shareable = '',
    cursor = from
  for (const span of literalCommentSpans(source)) {
    if (span.end <= from || span.start >= to) continue
    if (span.start > cursor)
      shareable += source.slice(cursor, Math.min(span.start, to))
    cursor = Math.max(cursor, Math.min(span.end, to))
  }
  shareable += source.slice(cursor, to)
  return { markdown: source.slice(from, to), shareable }
}
