import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  type Document,
} from 'yaml'
import type { Property, PropertyValue } from './front-matter'
import { isSafeLinkTarget } from './link-safety'
import { parseLinkedSyntax } from './linked-syntax'

// The only module that reads YAML. `front-matter.ts` loads it when a document
// with front matter needs it, so the `yaml` package stays out of the core chunk.

const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/
const dateTime =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/

function textValue(text: string, wikiLinks: boolean): PropertyValue {
  const trimmed = text.trim()
  if (!trimmed) return { kind: 'empty' }
  const day = dateOnly.exec(trimmed)
  if (day) {
    const [year, month, date] = day.slice(1).map(Number) as [
      number,
      number,
      number,
    ]
    const value = new Date(year, month - 1, date)
    if (value.getMonth() === month - 1 && value.getDate() === date)
      return { kind: 'date', source: trimmed, date: value, time: false }
  }
  if (dateTime.test(trimmed)) {
    const value = new Date(trimmed.replace(' ', 'T'))
    if (!Number.isNaN(value.getTime()))
      return { kind: 'date', source: trimmed, date: value, time: true }
  }
  if (
    /^(?:https?:\/\/|mailto:)\S+$/i.test(trimmed) &&
    isSafeLinkTarget(trimmed)
  )
    return { kind: 'link', href: trimmed }
  if (wikiLinks && trimmed.startsWith('[[') && trimmed.endsWith(']]')) {
    const parsed = parseLinkedSyntax(trimmed)
    if (parsed && !parsed.embed)
      return {
        kind: 'wiki',
        reference: {
          raw: parsed.raw,
          target: parsed.target,
          ...(parsed.fragment != null ? { fragment: parsed.fragment } : {}),
          label: parsed.label,
        },
      }
  }
  return { kind: 'text', text }
}

// Deep or cyclic aliases show as their source rather than being followed.
const deepest = 8

// Aliases can multiply: a few hundred bytes of chained aliases expand to
// millions of values. Past this many values the block shows as source.
const valueBudget = 5000

class TooLarge extends Error {}

interface Reading {
  document: Document
  body: string
  wikiLinks: boolean
  /** Values still allowed. */
  left: number
}

function propertyValue(
  node: unknown,
  reading: Reading,
  depth: number,
): PropertyValue {
  if (--reading.left < 0) throw new TooLarge()
  const { document, body, wikiLinks } = reading
  if (node == null) return { kind: 'empty' }
  const source = (): PropertyValue => {
    const range = (node as { range?: [number, number] }).range
    return range
      ? { kind: 'text', text: body.slice(range[0], range[1]) }
      : { kind: 'empty' }
  }
  if (depth > deepest) return source()
  if (isAlias(node)) {
    const target = node.resolve(document)
    return target ? propertyValue(target, reading, depth + 1) : source()
  }
  if (isScalar(node)) {
    const value = node.value
    if (value == null) return { kind: 'empty' }
    if (typeof value === 'boolean') return { kind: 'boolean', value }
    // Numbers keep the spelling they were written with, such as `1.0`.
    if (typeof value !== 'string') return source()
    return textValue(value, wikiLinks)
  }
  if (isSeq(node))
    return {
      kind: 'list',
      items: node.items.map((item) => propertyValue(item, reading, depth + 1)),
    }
  if (isMap(node))
    return {
      kind: 'map',
      entries: node.items.map((pair) => ({
        key: isScalar(pair.key)
          ? String(pair.key.value ?? '')
          : String(pair.key ?? ''),
        value: propertyValue(pair.value, reading, depth + 1),
      })),
    }
  return source()
}

/** The properties a YAML body holds, in their written order, or undefined when the YAML can't be
 *  read as a mapping or is too large to show. */
export function readProperties(
  body: string,
  wikiLinks: boolean,
): Property[] | undefined {
  const document = parseDocument(body, {
    schema: 'core',
    uniqueKeys: true,
    prettyErrors: false,
  })
  if (document.errors.length) return undefined
  try {
    const value = propertyValue(
      document.contents,
      { document, body, wikiLinks, left: valueBudget },
      0,
    )
    return value.kind === 'map' ? value.entries : undefined
  } catch (error) {
    if (error instanceof TooLarge) return undefined
    throw error
  }
}
