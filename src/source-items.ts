import { listItemsOf, type ListItems } from './source-typing'

interface Block {
  type: string
  start: number
  end: number
  items: number[]
}

// Others leave the parser in a state a blank line does not end: indented code goes on across blank lines, and a bare list marker after it reads as text.
const restarts = new Set(['paragraph', 'heading', 'thematicBreak'])

interface Root {
  children: Array<{
    type: string
    position?: { start: { offset?: number }; end: { offset?: number } }
  }>
}

function commonPrefix(a: string, b: string): number {
  const limit = Math.min(a.length, b.length)
  let at = 0
  while (at < limit && a.charCodeAt(at) === b.charCodeAt(at)) at++
  return at
}

function lineEndFrom(text: string, at: number): number {
  const next = text.indexOf('\n', at)
  return next < 0 ? text.length : next
}

const lookahead = 400

/** Finds list items without parsing the whole text each time: a block depends on the lines before it and those continuing it, not on what follows once another top-level block has started. */
export class ListItemIndex {
  private text = ''
  private blocks: Block[] = []

  constructor(private readonly parse: (text: string) => unknown) {}

  reset(): void {
    this.text = ''
    this.blocks = []
  }

  through(text: string, lineEnd: number, bom: number): ListItems {
    // A `%%` comment runs across blocks and may close after the range, so text with one before the range end is read whole.
    const comment = text.indexOf('%%')
    const whole = () => {
      this.reset()
      return listItemsOf(this.parse(text), bom)
    }
    const common = commonPrefix(this.text, text)
    // The start of the first line that differs from the last parse.
    const changed = common === 0 ? 0 : text.lastIndexOf('\n', common - 1) + 1
    // A block followed by a blank line is a safe parse start; one that a following line could continue is not.
    const settled = (block: Block) => {
      if (!restarts.has(block.type)) return false
      const end = block.end
      // A list or code block ends only at the first line with content after it, so that line must lie before the change too.
      let line = end + 1
      let blank = false
      while (line <= text.length) {
        const next = text.indexOf('\n', line)
        const stop = next < 0 ? text.length : next
        if (!/^[ \t]*$/.test(text.slice(line, stop)))
          return blank && line < changed
        blank = true
        if (next < 0) return false
        line = next + 1
      }
      return false
    }
    let keep = this.blocks.length
    while (keep > 0 && !settled(this.blocks[keep - 1]!)) keep--
    const kept = this.blocks.slice(0, keep)
    const start = keep > 0 ? kept[keep - 1]!.end + 1 : 0
    const items = new Set<number>()
    // Only what the caller asked about, so the answer is the same after any earlier call.
    const add = (block: Block) => {
      if (block.start <= lineEnd)
        for (const item of block.items) if (item <= lineEnd) items.add(item)
    }
    for (const block of kept) add(block)
    // The kept blocks reach past the line, so the caret's block is among them.
    if (kept.at(-1) && kept.at(-1)!.end >= lineEnd) {
      this.text = text
      this.blocks = kept
      return items
    }
    let reach = lineEndFrom(text, lineEnd + 1 + lookahead)
    for (;;) {
      if (comment >= 0 && comment < reach) return whole()
      const tree = this.parse(text.slice(start, reach)) as Root
      // Positions in the first parse leave out a byte order mark.
      const shift = start + (start === 0 ? bom : 0)
      const parsed: Block[] = tree.children.map((child) => {
        const only = listItemsOf({ type: 'root', children: [child] }, shift)
        return {
          type: child.type,
          start: (child.position?.start.offset ?? 0) + shift,
          end: (child.position?.end.offset ?? 0) + shift,
          items: [...only],
        }
      })
      // The last block of a range that stops short may be cut off, so it is not kept.
      if (
        reach >= text.length ||
        parsed.some((block) => block.start > lineEnd)
      ) {
        for (const block of parsed) add(block)
        this.text = text
        this.blocks = [...kept, ...parsed.slice(0, -1)]
        return items
      }
      reach = lineEndFrom(text, reach + Math.max(lookahead, reach - start))
    }
  }
}
