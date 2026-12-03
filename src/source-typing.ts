/** Functions read the surface's text (` */
/** ` line endings) and selection and return one replacement; the surface restores the document's own line endings. */

export interface SourceChange {
  from: number
  to: number
  text: string
}

export interface SourceEdit {
  /** Applied to the document's own source where each falls, so line endings it does not touch stay as they were. */
  changes: SourceChange[]
  selection: { from: number; to: number }
}

export interface IndentStyle {
  indent: 'tab' | 'spaces'
  width: number
}

export const defaultIndent: IndentStyle = { indent: 'tab', width: 4 }

const closers: Readonly<Record<string, string>> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
}

const closingBrackets = new Set([')', ']', '}'])

export function closerOf(opener: string): string | undefined {
  return Object.hasOwn(closers, opener) ? closers[opener] : undefined
}

export function isPairedOpener(text: string): boolean {
  return Object.hasOwn(closers, text)
}

/** An apostrophe in a word stays single. */
export function quoteMayPair(previous: string | undefined): boolean {
  return !previous || !/[\p{L}\p{N}]/u.test(previous)
}

export function pairsBefore(next: string | undefined): boolean {
  return next === undefined || /\s/u.test(next) || closingBrackets.has(next)
}

function lastCharacter(text: string): string | undefined {
  return Array.from(text).at(-1)
}

function firstCharacter(text: string): string | undefined {
  const point = text.codePointAt(0)
  return point === undefined ? undefined : String.fromCodePoint(point)
}

export function pairEdit(
  value: string,
  start: number,
  end: number,
  typed: string,
): SourceEdit | undefined {
  const closer = closerOf(typed)
  if (closer === undefined) return undefined
  if (start !== end) {
    const selected = value.slice(start, end)
    if (/[\r\n]/.test(selected)) return undefined
    return {
      changes: [{ from: start, to: end, text: typed + selected + closer }],
      selection: { from: start + typed.length, to: end + typed.length },
    }
  }
  if (!pairsBefore(firstCharacter(value.slice(start, start + 2))))
    return undefined
  if (
    (typed === '"' || typed === "'") &&
    !quoteMayPair(lastCharacter(value.slice(Math.max(0, start - 2), start)))
  )
    return undefined
  const caret = start + typed.length
  return {
    changes: [{ from: start, to: start, text: typed + closer }],
    selection: { from: caret, to: caret },
  }
}

const quotePrefix = /^(?: {0,3}>[ ]?)*/
const itemPattern =
  /^(?<indent>[ \t]*)(?<marker>[-*+]|\d{1,9}[.)])(?:(?<gap>[ \t]+)(?<task>\[[ xX]\](?:[ \t]+|$))?|$)/

/** Items opening with code, a quote, HTML or a rule, or whose content starts on a later line, are not in the set. */
export type ListItems = ReadonlySet<number>

/** Parsed only when needed, so text without an item line is never parsed. */
export type ItemsReader = () => ListItems

const noItems: ItemsReader = () => new Set()

interface Tree {
  type: string
  children?: Tree[]
  position?: { start: { offset?: number; line?: number } }
}

const containers = new Set(['root', 'blockquote', 'list', 'listItem'])
const itemStarts = new Set(['paragraph', 'heading', 'table'])

/** `shift` is the length of a byte order mark the parser skipped. */
export function listItemsOf(tree: unknown, shift: number): ListItems {
  const items = new Set<number>()
  const visit = (node: Tree) => {
    if (node.type === 'listItem') {
      const first = node.children?.[0]
      const offset = node.position?.start.offset
      if (
        offset !== undefined &&
        (!first ||
          (itemStarts.has(first.type) &&
            first.position?.start.line === node.position?.start.line))
      )
        items.add(offset + shift)
    }
    if (containers.has(node.type)) node.children?.forEach(visit)
  }
  visit(tree as Tree)
  return items
}

export function frontMatterEnd(value: string): number {
  const shift = value.startsWith('\uFEFF') ? 1 : 0
  const match = /^(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1(?:\r?\n|$)/.exec(
    value.slice(shift),
  )
  return match ? shift + match[0].length : 0
}

interface ItemLine {
  quote: string
  indent: string
  marker: string
  gap: string
  task: string
  contentStart: number
  markerAt: number
}

function itemLine(line: string): ItemLine | undefined {
  const quote = quotePrefix.exec(line)![0]
  const rest = line.slice(quote.length)
  const match = itemPattern.exec(rest)
  if (!match) return undefined
  return {
    quote,
    indent: match.groups!.indent!,
    marker: match.groups!.marker!,
    gap: match.groups!.gap ?? '',
    task: match.groups!.task ?? '',
    contentStart: quote.length + match[0].length,
    markerAt: quote.length + match.groups!.indent!.length,
  }
}

function itemAt(
  value: string,
  from: number,
  to: number,
  items: ItemsReader,
): ItemLine | undefined {
  const item = itemLine(value.slice(from, to))
  if (!item || from + item.markerAt < frontMatterEnd(value)) return undefined
  return items().has(from + item.markerAt) ? item : undefined
}

function nextMarker(marker: string): string | undefined {
  const delimiter = marker.at(-1)!
  if (!/\d/.test(marker[0]!)) return marker
  const digits = marker.slice(0, -1)
  const next = String(Number(digits) + 1)
  if (next.length > 9) return undefined
  return next.padStart(digits.length, '0') + delimiter
}

function lineBounds(value: string, offset: number) {
  const from = offset === 0 ? 0 : value.lastIndexOf('\n', offset - 1) + 1
  const next = value.indexOf('\n', offset)
  return { from, to: next < 0 ? value.length : next }
}

/** Undefined when the parser does not read the line as a list item paragraph, or the caret is before the item's text, so Return adds a plain line. */
export function continueListEdit(
  value: string,
  start: number,
  end: number,
  items: ItemsReader = noItems,
): SourceEdit | undefined {
  const bounds = lineBounds(value, start)
  const line = value.slice(bounds.from, bounds.to)
  const item = itemAt(value, bounds.from, bounds.to, items)
  if (!item) return undefined
  const column = start - bounds.from
  const empty = line.slice(item.contentStart).trim() === ''
  if (
    empty
      ? column < item.markerAt + item.marker.length || start !== end
      : column <= item.contentStart
  )
    return undefined
  if (empty) {
    return {
      changes: [{ from: bounds.from, to: bounds.to, text: item.quote }],
      selection: {
        from: bounds.from + item.quote.length,
        to: bounds.from + item.quote.length,
      },
    }
  }
  const marker = nextMarker(item.marker)
  if (marker === undefined) return undefined
  const task = item.task ? '[ ]' + item.task.slice(3) : ''
  const prefix = item.quote + item.indent + marker + item.gap + task
  const text = '\n' + prefix
  const caret = start + text.length
  return {
    changes: [{ from: start, to: end, text }],
    selection: { from: caret, to: caret },
  }
}

export function indentUnit(style: IndentStyle): string {
  return style.indent === 'tab' ? '\t' : ' '.repeat(style.width)
}

function selectedLines(
  value: string,
  start: number,
  end: number,
): Array<{ from: number; to: number }> {
  const lines: Array<{ from: number; to: number }> = []
  let at = lineBounds(value, start).from
  const last =
    start === end
      ? start
      : end > start && value[end - 1] === '\n'
        ? end - 1
        : end
  for (;;) {
    const bounds = lineBounds(value, at)
    lines.push(bounds)
    if (bounds.to >= last || bounds.to >= value.length) break
    at = bounds.to + 1
  }
  return lines
}

function shifted(changes: readonly SourceChange[], offset: number): number {
  let moved = offset
  for (const { from, to, text } of changes) {
    if (to > from ? offset >= to : offset > to)
      moved += text.length - (to - from)
    else if (offset > from) moved += from + text.length - offset
  }
  return moved
}

/** On a Markdown list item line the indent goes at the line start so the item nests; each indent is its own change, so line endings are untouched. */
export function indentEdit(
  value: string,
  start: number,
  end: number,
  style: IndentStyle,
  items: ItemsReader | undefined,
): SourceEdit {
  const unit = indentUnit(style)
  const lines = selectedLines(value, start, end)
  const at = (line: { from: number; to: number }) =>
    items
      ? line.from + quotePrefix.exec(value.slice(line.from, line.to))![0].length
      : line.from
  const first = lines[0]!
  if (lines.length === 1 && !value.slice(start, end).includes('\n')) {
    if (!items || !itemAt(value, first.from, first.to, items)) {
      const caret = start + unit.length
      return {
        changes: [{ from: start, to: end, text: unit }],
        selection: { from: caret, to: caret },
      }
    }
    const position = at(first)
    const changes = [{ from: position, to: position, text: unit }]
    const shift = (offset: number) =>
      offset > position ? offset + unit.length : offset
    return { changes, selection: { from: shift(start), to: shift(end) } }
  }
  const changes: SourceChange[] = []
  for (const line of lines) {
    if (value.slice(line.from, line.to).trim() === '') continue
    const position = at(line)
    changes.push({ from: position, to: position, text: unit })
  }
  return {
    changes,
    selection: {
      from: shifted(changes, start),
      to: shifted(changes, end),
    },
  }
}

export function outdentEdit(
  value: string,
  start: number,
  end: number,
  style: IndentStyle,
  markdown: boolean,
): SourceEdit | undefined {
  const changes: SourceChange[] = []
  for (const line of selectedLines(value, start, end)) {
    const content = value.slice(line.from, line.to)
    const prefix = markdown ? quotePrefix.exec(content)![0].length : 0
    const leading = content.slice(prefix)
    const removed = leading.startsWith('\t')
      ? 1
      : /^ */.exec(leading)![0].slice(0, style.width).length
    if (removed)
      changes.push({
        from: line.from + prefix,
        to: line.from + prefix + removed,
        text: '',
      })
  }
  if (!changes.length) return undefined
  return {
    changes,
    selection: {
      from: shifted(changes, start),
      to: shifted(changes, end),
    },
  }
}
