import type { Nodes } from 'mdast'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { normaliseLabel, referenceDefinitions } from './references'

// The writer escapes every `[` in text, because a pair of brackets can turn
// into a link, a definition, a footnote, a task box or a callout. Most
// brackets in a note, such as `[S1]` or `[review: added]`, are only text, and
// read back as text unescaped, so they are written as they were authored.

// What the writer wrote for one character: an escape, a character reference
// or the character itself.
const pieces = /\\[\s\S]|&#[xX][\da-fA-F]+;|&#\d+;|[\s\S]/g

function decoded(piece: string): string {
  if (piece.length === 2 && piece[0] === '\\') return piece[1]!
  if (piece.startsWith('&#'))
    return String.fromCodePoint(
      piece[2] === 'x' || piece[2] === 'X'
        ? parseInt(piece.slice(3, -1), 16)
        : parseInt(piece.slice(2, -1), 10),
    )
  return piece
}

// Blocks kept as source can hold a definition too, which still gives its label
// a meaning when the document is read again. Their text is scanned for a
// label after any quote marker, list marker or indent; a line that might be a
// definition counts as one, because an escape that is not needed costs less
// than a link that forms.
const containerPrefix =
  /^(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$)))*[ \t]*/
const definitionLabel = /^\[((?:[^[\]\\]|\\[\s\S])+)\]:/gm

function addLiteralLabels(text: string, into: Set<string>) {
  if (!text.includes(']:')) return
  const stripped = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(containerPrefix, ''))
    .join('\n')
  for (const match of stripped.matchAll(definitionLabel))
    into.add(normaliseLabel(match[1]!))
}

// The definitions that can give a label a meaning: those in the tree being
// written and those in the document being saved, which a block written alone
// does not hold. Each is read once something needs it.
let tree: Nodes | undefined
let treeLabels: Set<string> | undefined
let saved: ProseNode | undefined
let savedLabels: ReadonlySet<string> | undefined

function defined(label: string): boolean {
  const key = normaliseLabel(label)
  if (!treeLabels) {
    treeLabels = new Set()
    const visit = (node: Nodes) => {
      if (node.type === 'definition')
        treeLabels!.add(normaliseLabel(node.identifier))
      else if (node.type === 'inkkitLiteral')
        addLiteralLabels(String(node.value ?? ''), treeLabels!)
      else if ('children' in node) node.children.forEach(visit)
    }
    if (tree) visit(tree)
  }
  if (treeLabels.has(key)) return true
  if (!saved) return false
  if (!savedLabels) {
    const labels = new Set(referenceDefinitions(saved).keys())
    saved.descendants((node) => {
      if (node.type.name === 'literal_markdown')
        addLiteralLabels(node.textContent, labels)
      return !node.isTextblock
    })
    savedLabels = labels
  }
  return savedLabels.has(key)
}

/** Runs `write` for a tree, whose definitions then count. */
export function writingTree<T>(root: Nodes, write: () => T): T {
  const outer = [tree, treeLabels] as const
  tree = root
  treeLabels = undefined
  try {
    return write()
  } finally {
    ;[tree, treeLabels] = outer
  }
}

/**
 * Runs `write` for the document being saved, whose definitions count in
 * every block written inside it.
 */
export function savingDocument<T>(doc: ProseNode, write: () => T): T {
  if (saved === doc) return write()
  const outer = [saved, savedLabels] as const
  saved = doc
  savedLabels = undefined
  try {
    return write()
  } finally {
    ;[saved, savedLabels] = outer
  }
}

/**
 * `written`, the text of `value` as the writer wrote it, with the `[` it
 * escaped left plain where its pair of brackets reads as text. A pair stays
 * escaped when it holds a footnote (`[^x]`), a callout marker (`[!x]`) or a
 * task box at the start of the text, when `(` or `:` follows it, which makes a
 * link or a definition, when another bracket touches it, which can make a
 * wiki link or a reference, or when a definition has its label.
 */
export function plainBrackets(
  written: string,
  value: string,
  { before, after }: { before: string; after: string },
  stack: readonly string[],
): string {
  if (
    !tree ||
    !written.includes('\\[') ||
    !stack.includes('phrasing') ||
    stack.includes('label') ||
    stack.includes('reference')
  )
    return written
  const parts = written.match(pieces) ?? []
  if (
    parts.length !== value.length ||
    parts.some((part, at) => decoded(part) !== value[at])
  )
    return written
  let changed = false
  parts.forEach((part, open) => {
    if (part !== '\\[') return
    let close = open + 1
    while (close < value.length && value[close] !== '[' && value[close] !== ']')
      close++
    if (value[close] !== ']') return
    const content = value.slice(open + 1, close)
    if (
      !/\S/.test(content) ||
      /[\\\n]/.test(content) ||
      /^[\^!]/.test(content) ||
      ((open === 0 || value[open - 1] === '\n') && /^[xX]$/.test(content))
    )
      return
    const previous = open > 0 ? value[open - 1] : before.slice(-1)
    const next = close + 1 < value.length ? value[close + 1] : after.slice(0, 1)
    if (
      previous === '[' ||
      (open === 0 && previous === ']') ||
      next === '(' ||
      next === ':' ||
      (next === ']' && close + 1 < value.length) ||
      (next === '[' && close + 1 === value.length) ||
      defined(parts.slice(open + 1, close).join(''))
    )
      return
    parts[open] = '['
    changed = true
  })
  return changed ? parts.join('') : written
}
