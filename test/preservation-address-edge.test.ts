import { expect, test } from 'vitest'
import { rewrittenAddress } from '../src/preserve-inline'
import { linkForm } from '../src/link-form'
import { htmlMarkTypes } from '../src/inline-html-marks'
import {
  formatting,
  inlineParents,
  inlineText,
  signature,
} from '../src/preserve-shape'
import type { SourceNode } from '../src/preserve-types'

// The decision as it was made before the text beside each node was read once: the text to the next whitespace on each side is built and compared as strings.
const reversed = (text: string) => [...text].reverse().join('')

function edge(text: string): string {
  const run = /^\S*/.exec(text)![0]
  const rest = text.slice(run.length)
  return `${run}|${rest === '' ? 'end' : /^\s+$/.test(rest) ? 'space' : /^[ \t][\r\n]/.test(rest) ? 'line' : rest[0]}`
}

function referenceRewrittenAddress(
  parent: string,
  before: readonly SourceNode[],
  beforeIndex: number,
  after: readonly SourceNode[],
  afterIndex: number,
  source: string,
  canonical: string,
): boolean {
  const old = before[beforeIndex]
  const now = after[afterIndex]
  if (!old || !now || !inlineParents.has(parent)) return false
  const links = (node: SourceNode, found: SourceNode[] = []) => {
    if (node.type === 'link') found.push(node)
    node.children?.forEach((child) => links(child, found))
    return found
  }
  const oldLinks = links(old)
  const address = oldLinks.some((link) => linkForm(link, source) !== null)
  if (!address && !formatting.has(old.type)) return false
  if (now.position?.start.offset == null) return false
  const beside = (nodes: readonly SourceNode[], from: number, step: 1 | -1) => {
    let text = ''
    let last = ''
    for (let index = from; index >= 0 && index < nodes.length; index += step) {
      const part = inlineText(nodes[index]!)
      const piece = step > 0 ? part : reversed(part)
      const found = /\s\S/.test(last + piece)
      text += piece
      if (piece) last = piece.slice(-1)
      if (found) break
    }
    return text
  }
  if (old.type !== 'link' && signature(old) !== signature(now)) return false
  const following = [
    beside(before, beforeIndex + 1, 1),
    beside(after, afterIndex + 1, 1),
  ]
  const preceding = [
    beside(before, beforeIndex - 1, -1),
    beside(after, afterIndex - 1, -1),
  ]
  const slice = (node: SourceNode, from: string) => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    return start == null || end == null ? undefined : from.slice(start, end)
  }
  const kind = (text: string) => text === '' || /^[\s\p{P}\p{S}]/u.test(text)
  if (
    formatting.has(old.type) &&
    !htmlMarkTypes.has(old.type) &&
    (kind(following[0]!) !== kind(following[1]!) ||
      kind(preceding[0]!) !== kind(preceding[1]!)) &&
    slice(old, source) !== slice(now, canonical)
  )
    return true
  if (
    !address ||
    (signature(old) === signature(now) &&
      edge(following[0]!) === edge(following[1]!) &&
      edge(preceding[0]!) === edge(preceding[1]!))
  )
    return false
  const nowLinks = links(now)
  if (oldLinks.length !== nowLinks.length) return true
  return oldLinks.some((link, index) => {
    if (linkForm(link, source) === null) return false
    const written = slice(link, source)
    return (
      written === undefined || written !== slice(nowLinks[index]!, canonical)
    )
  })
}

function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

// Letters, address pieces and punctuation, an astral character, and whitespace of several kinds, including a line separator, a no-break space and an ideographic space.
const pieces = [
  'a',
  'b',
  'z',
  '_',
  '/',
  '.',
  ',',
  '*',
  'www.Q.com/a_b',
  'x.y',
  ' ',
  ' ',
  '\t',
  '\n',
  '\r\n',
  ' ',
  ' ',
  ' ',
  '　',
  '\u{1F600}',
  '\u{1F600}\u{1F600}',
  'é',
]

type Spec =
  | { type: 'text'; value: string }
  | { type: 'link'; value: string; form: 'literal' | 'angle' | 'label' }
  | { type: 'emphasis'; value: string }
  | { type: 'break' }
  | { type: 'html' }

const bare = (random: () => number, count: number) =>
  Array.from(
    { length: count },
    () => pieces[Math.floor(random() * pieces.length)]!,
  ).join('')

function specs(next: () => number): Spec[] {
  const count = 1 + Math.floor(next() * 7)
  return Array.from({ length: count }, (): Spec => {
    const pick = next()
    if (pick < 0.45)
      return { type: 'text', value: bare(next, 1 + Math.floor(next() * 3)) }
    if (pick < 0.7)
      return {
        type: 'link',
        value: bare(next, 1 + Math.floor(next() * 2)).replace(/\s/g, 'k') + 'a',
        form: (['literal', 'angle', 'label'] as const)[Math.floor(next() * 3)]!,
      }
    if (pick < 0.85)
      return { type: 'emphasis', value: bare(next, 1 + Math.floor(next() * 2)) }
    return next() < 0.5 ? { type: 'break' } : { type: 'html' }
  })
}

// Writes the nodes as a source and gives each node its position in it.
function written(list: readonly Spec[]): { nodes: SourceNode[]; text: string } {
  let text = ''
  const nodes = list.map((spec): SourceNode => {
    const start = text.length
    let node: SourceNode
    switch (spec.type) {
      case 'text':
        text += spec.value
        node = { type: 'text', value: spec.value }
        break
      case 'break':
        text += '\n'
        node = { type: 'break' }
        break
      case 'html':
        text += '<'
        node = { type: 'html', value: '<' }
        break
      case 'emphasis':
        text += `*${spec.value}*`
        node = {
          type: 'emphasis',
          children: [{ type: 'text', value: spec.value }],
        }
        break
      case 'link':
        text +=
          spec.form === 'literal'
            ? spec.value
            : spec.form === 'angle'
              ? `<${spec.value}>`
              : `[${spec.value}](http://${spec.value})`
        node = {
          type: 'link',
          url: `http://${spec.value}`,
          children: [{ type: 'text', value: spec.value }],
        }
    }
    node.position = { start: { offset: start }, end: { offset: text.length } }
    return node
  })
  return { nodes, text }
}

// An edit of one node's text or the loss, split or gain of a node.
function edited(list: readonly Spec[], next: () => number): Spec[] {
  const copy = list.map((spec) => ({ ...spec }))
  const at = Math.floor(next() * copy.length)
  const target = copy[at]!
  const insert = pieces[Math.floor(next() * pieces.length)]!
  const choice = next()
  if (choice < 0.55 && 'value' in target) {
    const offset = Math.floor(next() * (target.value.length + 1))
    const value =
      next() < 0.3
        ? target.value.slice(0, offset) + target.value.slice(offset + 1)
        : target.value.slice(0, offset) + insert + target.value.slice(offset)
    copy[at] = { ...target, value: value || 'a' } as Spec
  } else if (choice < 0.75)
    copy.splice(at + 1, 0, { type: 'text', value: insert })
  else if (choice < 0.85 && copy.length > 1) copy.splice(at, 1)
  else copy.splice(at, 0, { type: 'text', value: insert })
  return copy
}

test('the decision matches the one made by reading the text beside each node whole', () => {
  let rewrites = 0
  let compared = 0
  for (let seed = 1; seed <= 1500; seed++) {
    const next = random(seed)
    const before = specs(next)
    const after = edited(before, next)
    const old = written(before)
    const now = written(after)
    // The canonical form is written differently from the authored one, so that slices of a link can differ.
    const canonical = written(
      after.map((spec) =>
        spec.type === 'link' && next() < 0.5
          ? { ...spec, form: 'label' }
          : spec,
      ),
    )
    const nowNodes = next() < 0.5 ? now.nodes : canonical.nodes
    const nowText = nowNodes === now.nodes ? now.text : canonical.text
    // Each pair is asked in turn about the same two lists, as a document with many nodes asks, so the lengths that were found for one pair are the ones used for the next.
    for (let round = 0; round < 2; round++)
      for (const parent of ['paragraph', 'emphasis'])
        for (let i = 0; i < old.nodes.length; i++)
          for (let j = 0; j < nowNodes.length; j++) {
            const expected = referenceRewrittenAddress(
              parent,
              old.nodes,
              i,
              nowNodes,
              j,
              old.text,
              nowText,
            )
            const actual = rewrittenAddress(
              parent,
              old.nodes,
              i,
              nowNodes,
              j,
              old.text,
              nowText,
            )
            compared++
            if (expected) rewrites++
            expect(
              actual,
              `seed ${seed}, nodes ${i} and ${j}: ${JSON.stringify(old.text)} then ${JSON.stringify(nowText)}`,
            ).toBe(expected)
          }
  }
  // The comparison reaches both outcomes.
  expect(rewrites).toBeGreaterThan(500)
  expect(compared - rewrites).toBeGreaterThan(500)
})
