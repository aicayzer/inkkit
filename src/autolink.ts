import { fromMarkdown } from 'mdast-util-from-markdown'
import { formatInput } from './format-input'
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { gfmAutolinkLiteralFromMarkdown } from 'mdast-util-gfm-autolink-literal'
import { parserCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import { Mark, type Node as ProseNode } from '@milkdown/kit/prose/model'
import {
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from '@milkdown/kit/prose/state'
import { isHistoryTransaction } from '@milkdown/kit/prose/history'
import { $prose } from '@milkdown/kit/utils'
import { serialize } from './dialect'
import { semanticSignature } from './preserve-shape'
import { followsText, importedLinksMeta, type LinkForm } from './link-form'
import { isWrittenEdit } from './comments'
import { normaliseLabel, referenceDefinitions } from './references'

interface Character {
  pos: number
  text: string
  link: Mark | undefined
  form: LinkForm
  marks: readonly Mark[]
}

function characters(
  block: ProseNode,
  start: number,
): Array<Character | undefined> {
  const result: Array<Character | undefined> = []
  block.forEach((child, offset) => {
    if (!child.isText) {
      result.push(undefined)
      return
    }
    const link = child.marks.find((mark) => mark.type.name === 'link')
    const marks = child.marks.filter((mark) => mark !== link)
    const form = link ? ((link.attrs.form as LinkForm) ?? null) : null
    for (let index = 0; index < child.text!.length; index++)
      result.push({
        pos: start + offset + index,
        text: child.text![index]!,
        link,
        form,
        marks,
      })
  })
  return result
}

function entryStarts(block: ProseNode, start: number): number[] {
  const result: number[] = []
  block.forEach((child, offset) => {
    if (!child.isText) result.push(start + offset)
    else
      for (let index = 0; index < child.text!.length; index++)
        result.push(start + offset + index)
  })
  return result
}

const sameMarks = (a: readonly Mark[], b: readonly Mark[]) =>
  a.length === b.length && a.every((mark, index) => mark.eq(b[index]!))

type Found = Array<[number, number, string]>

function read(
  ctx: Ctx,
  sources: string[],
  texts: string[],
): Array<Found | undefined> {
  if (!texts.length) return []
  // A leading word puts each text after a space, where an address may start.
  const reopened = ctx.get(parserCtx)(
    sources.map((source) => `x ${source}`).join('\n\n'),
  )
  if (reopened.childCount !== texts.length)
    return texts.length === 1
      ? [undefined]
      : texts.flatMap((text, index) => read(ctx, [sources[index]!], [text]))
  return texts.map((text, index) => {
    const paragraph = reopened.child(index)
    if (
      paragraph.type.name !== 'paragraph' ||
      paragraph.textContent !== `x ${text}`
    )
      return undefined
    const found: Found = []
    let valid = true
    paragraph.forEach((child, offset) => {
      if (!child.isText) valid = false
      const link = child.marks.find((mark) => mark.type.name === 'link')
      if (child.marks.length > (link ? 1 : 0)) valid = false
      if (link)
        found.push([offset - 2, offset - 2 + child.nodeSize, link.attrs.href])
    })
    return valid ? found : undefined
  })
}

// The escaped probe can itself become formatting, or an address can swallow its escapes; read literal characters with GFM's address grammar.
function literalFormattingLinks(text: string): Found | undefined {
  // Angle delimiters have their own completion and literal-paste rules.
  if (!/[*_~`\\]/.test(text) || /[<>]/.test(text)) return undefined
  const tree = fromMarkdown(`x ${text}`, {
    extensions: [
      gfmAutolinkLiteral(),
      {
        disable: {
          null: [
            'attention',
            'codeText',
            'htmlText',
            'labelStartLink',
            'labelStartImage',
            'characterEscape',
            'characterReference',
            'autolink',
          ],
        },
      },
    ],
    mdastExtensions: [gfmAutolinkLiteralFromMarkdown()],
  })
  const paragraph = tree.children[0]
  if (tree.children.length !== 1 || paragraph?.type !== 'paragraph')
    return undefined
  const found: Found = []
  let readable = ''
  for (const child of paragraph.children) {
    if (child.type === 'text') readable += child.value
    else if (
      child.type === 'link' &&
      child.children.every((node) => node.type === 'text')
    ) {
      const start = readable.length - 2
      for (const node of child.children)
        if (node.type === 'text') readable += node.value
      found.push([start, readable.length - 2, child.url])
    } else return undefined
  }
  return readable === `x ${text}` ? found : undefined
}

// Typed text is written escaped, which decides whether GFM reads an address, so read it as written: `[a](http://x.com` is plain text unescaped but a link escaped.
function literals(ctx: Ctx, texts: string[]): Array<Found | undefined> {
  // GFM reads an address only after `www.`, `http://` or `https://`, or around `@`, so other text needs no reading.
  const possible = texts.map((text) => /www\.|https?:\/\/|@/i.test(text))
  const candidates = texts.filter((_, index) => possible[index])
  const found = read(
    ctx,
    candidates.map((text) => text.replace(/[\\`[\]<>]/g, '\\$&')),
    candidates,
  )
  return texts.map((text, index) =>
    possible[index]
      ? endAtBackticks(ctx, found.shift() ?? literalFormattingLinks(text), text)
      : [],
  )
}

// GFM takes a backtick into an address; an address here ends at the first one, or the link would open a different URL than written.
function endAtBackticks(
  ctx: Ctx,
  found: Found | undefined,
  text: string,
): Found | undefined {
  if (!found) return found
  const result: Found = []
  for (const [start, end, href] of found) {
    const parts = text.slice(start, end).split('`')
    if (parts.length === 1) {
      result.push([start, end, href])
      continue
    }
    let at = start
    literals(ctx, parts).forEach((links, index) => {
      for (const [from, to, target] of links ?? [])
        result.push([at + from, at + to, target])
      at += parts[index]!.length + 1
    })
  }
  return result
}

function angleHref(text: string): string | undefined {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>\u0000-\u001f]*$/.test(text))
    return text
  if (
    /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(
      text,
    )
  )
    return `mailto:${text}`
  return undefined
}

// Only a single newly inserted `>` completes an angle autolink; pasted text and existing `>` stay literal.
function completedAngle(
  tr: Transaction,
  chars: Array<Character | undefined>,
  from: number,
  to: number,
): Transaction | undefined {
  if (to !== from + 1) return undefined
  const end = chars.findIndex((char) => char?.pos === from)
  const closing = chars[end]
  if (
    closing?.text !== '>' ||
    closing.marks.some((mark) => mark.type.spec.code) ||
    (closing.link && closing.form !== 'literal')
  )
    return undefined
  let start = end - 1
  for (; start >= 0; start--) {
    const char = chars[start]
    if (
      !char ||
      char.marks.some((mark) => mark.type.spec.code) ||
      (char.link && char.form !== 'literal') ||
      // Wrapping an existing formatted URL can insert `<` outside its marks.
      (char.text !== '<' && !sameMarks(char.marks, closing.marks)) ||
      /[\s>]/.test(char.text)
    )
      return undefined
    if (char.text === '<') break
  }
  if (start < 0) return undefined
  const href = angleHref(
    chars
      .slice(start + 1, end)
      .map((char) => char!.text)
      .join(''),
  )
  if (!href) return undefined
  const opening = chars[start]!.pos
  return tr
    .delete(from, to)
    .delete(opening, opening + 1)
    .addMark(
      opening,
      from - 1,
      tr.doc.type.schema.marks.link!.create({ href, form: 'angle' }),
    )
    .removeStoredMark(tr.doc.type.schema.marks.link!)
}

// A code input rule can wrap a completed angle link; restore its delimiters first so the code keeps the authored text.
function codeAngles(tr: Transaction, edited: Edited[]) {
  const spans: Array<{ from: number; to: number; marks: readonly Mark[] }> = []
  for (const block of edited)
    tr.doc.nodesBetween(
      block.pos,
      block.pos + block.block.nodeSize,
      (node, pos) => {
        if (!node.isText || !node.marks.some((mark) => mark.type.spec.code))
          return
        const link = node.marks.find((mark) => mark.attrs.form === 'angle')
        if (link)
          spans.push({
            from: pos,
            to: pos + node.nodeSize,
            marks: node.marks.filter((mark) => mark !== link),
          })
      },
    )
  for (const { from, to, marks } of spans.reverse()) {
    tr.removeMark(from, to, tr.doc.type.schema.marks.link!)
    tr.insert(to, tr.doc.type.schema.text('>', marks))
    tr.insert(from, tr.doc.type.schema.text('<', marks))
  }
}

interface Wanted {
  href: string
  form: LinkForm
}

const readsAsRun = (
  wanted: Map<number, Wanted | null>,
  start: number,
  end: number,
  href: string,
) => {
  const at = (index: number) => wanted.get(index)?.href
  for (let index = start; index < end; index++)
    if (at(index) !== href) return false
  return at(start - 1) !== href && at(end) !== href
}

// Links to one address, side by side, equal each other's marks and read as one run; a run that is only copies of the address ends where the first copy does.
function firstCopyEnd(
  chars: Array<Character | undefined>,
  start: number,
  end: number,
  href: string,
): number {
  const text = chars
    .slice(start, end)
    .map((char) => char!.text)
    .join('')
  for (const copy of [href, href.replace(/^(?:http:\/\/|mailto:)/, '')]) {
    if (!copy || !followsText(copy, href) || text.length <= copy.length)
      continue
    if (text !== copy.repeat(text.length / copy.length)) continue
    let length = 0
    for (let at = start; at < end; at++) {
      length += chars[at]!.text.length
      if (length === copy.length) return at + 1
    }
  }
  return end
}

// An address that HTML paste inserted as a link stays one where the reader would not link its text beside what precedes it; the writer then gives it a form that reopens as the same link.
function keepPastedAddresses(
  chars: Array<Character | undefined>,
  wanted: Map<number, Wanted | null>,
  start: number,
  end: number,
  from: number,
  to: number,
) {
  let sideBySide = start
  for (let index = start; index < end;) {
    const link = chars[index]?.link
    if (!link || chars[index]!.form !== 'literal') {
      index++
      continue
    }
    let last = index + 1
    while (last < end && chars[last]?.link?.eq(link)) last++
    const href = String(link.attrs.href)
    const run = last
    last = firstCopyEnd(chars, index, run, href)
    if (last < run) sideBySide = run
    const text = chars
      .slice(index, last)
      .map((char) => char!.text)
      .join('')
    if (
      index < to &&
      last > from &&
      followsText(text, href) &&
      !readsAsRun(wanted, index, last, href)
    ) {
      // A wider address that took the text before it in is not what was inserted.
      const wider = new Set<string | undefined>()
      for (let at = index; at < last; at++) wider.add(wanted.get(at)?.href)
      wider.delete(undefined)
      for (
        let at = index - 1;
        at >= start && wider.has(wanted.get(at)?.href);
        at--
      )
        wanted.set(at, null)
      for (let at = last; at < end && wider.has(wanted.get(at)?.href); at++)
        wanted.set(at, null)
      // Brackets hold only unformatted text, so a partly formatted address takes link syntax; copies of an address side by side are one link, whose text is no address.
      const unformatted =
        index >= sideBySide &&
        chars
          .slice(index, last)
          .every((char) => sameMarks(char!.marks, chars[index]!.marks))
      for (let at = index; at < last; at++)
        wanted.set(at, {
          href,
          form: unformatted && angleHref(text) === href ? 'angle' : null,
        })
    }
    index = last
  }
}

// A run a space separates from the change, or one the edit left as it was, is left alone: its text may come from references or escapes the editor does not hold.
function wantedLinks(
  ctx: Ctx,
  chars: Array<Character | undefined>,
  from: number,
  to: number,
  unchanged: (start: number, end: number) => boolean = () => false,
  imported = false,
): Map<number, Wanted | null> {
  const wanted = new Map<number, Wanted | null>()
  // An address in angle brackets keeps them while it is still one. Text after a space in it, or all of it once it is no longer one, is read as bare text below.
  const released = new Set<number>()
  for (let index = 0; index < chars.length;) {
    const link = chars[index]?.form === 'angle' ? chars[index]!.link : undefined
    if (!link) {
      index++
      continue
    }
    let end = index + 1
    while (end < chars.length && chars[end]?.link?.eq(link)) end++
    if (end >= from && index <= to) {
      const text = chars
        .slice(index, end)
        .map((char) => char!.text)
        .join('')
      // Text typed onto the end of an address that ends the address, such as a full stop, stays outside it.
      let address = /^\S*/.exec(text)![0]
      while (address && !angleHref(address)) address = address.slice(0, -1)
      const href = angleHref(address)
      for (let at = index; at < end; at++)
        if (href && at < index + address.length)
          wanted.set(at, { href, form: 'angle' })
        else released.add(at)
    }
    index = end
  }
  // An address is linked as typed, before a closing backtick wraps it in code, and the code mark keeps the link.
  const codeAddress = (index: number) => {
    const char = chars[index]
    return (
      char?.form === 'literal' && char.marks.some((mark) => mark.type.spec.code)
    )
  }
  for (let index = 0; index < chars.length;) {
    if (!codeAddress(index)) {
      index++
      continue
    }
    let end = index + 1
    while (end < chars.length && codeAddress(end)) end++
    if (end >= from && index <= to)
      for (let at = index; at < end; at++) wanted.set(at, null)
    index = end
  }
  const free = (index: number) => {
    const char = chars[index]
    return (
      char !== undefined &&
      !char.marks.some((mark) => mark.type.spec.code) &&
      (released.has(index) ||
        (char.form !== 'angle' && !(char.link && !char.form)))
    )
  }
  const spans: Array<[number, number]> = []
  for (let index = 0; index < chars.length;) {
    const char = chars[index]
    if (!free(index) || /\s/.test(char!.text)) {
      // A space never belongs to an address that follows its text.
      if (free(index) && index >= from - 1 && index <= to && char!.link)
        wanted.set(index, null)
      index++
      continue
    }
    let end = index + 1
    while (
      end < chars.length &&
      free(end) &&
      !/\s/.test(chars[end]!.text) &&
      sameMarks(chars[end]!.marks, char!.marks)
    )
      end++
    if (end >= from && index <= to && !unchanged(index, end))
      spans.push([index, end])
    index = end
  }
  const found = literals(
    ctx,
    spans.map(([start, end]) =>
      chars
        .slice(start, end)
        .map((char) => char!.text)
        .join(''),
    ),
  )
  spans.forEach(([start, end], index) => {
    const links = found[index]
    if (!links) return
    for (let at = start; at < end; at++) wanted.set(at, null)
    for (const [linkStart, linkEnd, href] of links)
      for (let at = start + linkStart; at < start + linkEnd; at++)
        wanted.set(at, { href, form: 'literal' })
  })
  // Formatting inside an address splits it across runs of text.
  if (imported) keepPastedAddresses(chars, wanted, 0, chars.length, from, to)
  return wanted
}

const differs = (
  chars: Array<Character | undefined>,
  wanted: Map<number, Wanted | null>,
) =>
  [...wanted].some(([at, want]) => {
    const char = chars[at]!
    return want
      ? char.link?.attrs.href !== want.href || char.form !== want.form
      : char.link !== undefined
  })

interface Block {
  pos: number
  chars: Array<Character | undefined>
  wanted: Map<number, Wanted | null>
}

// One step that rewrites the block where it has many runs, since each mark step rebuilds the whole block.
function linked(tr: Transaction, blocks: Block[]): Transaction {
  const type = tr.doc.type.schema.marks.link!
  const create = (want: Wanted) =>
    type.create({ href: want.href, form: want.form })
  for (const { pos, chars, wanted } of blocks) {
    const changes = [...wanted]
      .filter(([at, want]) => differs(chars, new Map([[at, want]])))
      .sort((a, b) => a[0] - b[0])
    const runs: Array<{ from: number; to: number; want: Wanted | null }> = []
    for (const [at, want] of changes) {
      const run = runs.at(-1)
      const char = chars[at]!
      if (
        run &&
        run.to === char.pos &&
        run.want?.href === want?.href &&
        run.want?.form === want?.form
      )
        run.to = char.pos + 1
      else runs.push({ from: char.pos, to: char.pos + 1, want })
    }
    if (runs.length <= 32) {
      for (const { from, to, want } of runs)
        if (want) tr.addMark(from, to, create(want))
        else tr.removeMark(from, to, type)
      continue
    }
    const block = tr.doc.nodeAt(pos)!
    const nodes: ProseNode[] = []
    let index = 0
    block.forEach((child) => {
      if (!child.isText) {
        nodes.push(child)
        index++
        return
      }
      const base = child.marks.filter((mark) => mark.type !== type)
      let text = ''
      let marks: readonly Mark[] | undefined
      for (const character of child.text!) {
        const want = wanted.get(index)
        const link =
          want === undefined
            ? child.marks.find((mark) => mark.type === type)
            : want && create(want)
        const next = link ? link.addToSet(base) : base
        if (marks && !Mark.sameSet(marks, next)) {
          nodes.push(tr.doc.type.schema.text(text, marks))
          text = ''
        }
        marks = next
        text += character
        index++
      }
      if (text) nodes.push(tr.doc.type.schema.text(text, marks))
    })
    const { from, to } = tr.selection
    tr.replaceWith(pos + 1, pos + 1 + block.content.size, nodes)
    if (from > pos && to <= pos + block.nodeSize)
      tr.setSelection(TextSelection.create(tr.doc, from, to))
  }
  return tr
}

function readsBack(ctx: Ctx, tr: Transaction, pos: number): boolean {
  const block = tr.doc.nodeAt(pos)!
  // References elsewhere in the same block need their definitions to reopen.
  const references = new Set<string>()
  block.descendants((node) => {
    for (const mark of node.marks)
      if (mark.type.name === 'link' && mark.attrs.identifier)
        references.add(normaliseLabel(String(mark.attrs.identifier)))
  })
  const definitions = references.size
    ? [...referenceDefinitions(tr.doc)]
        .filter(([identifier]) => references.has(identifier))
        .map(([, definition]) => definition.node)
    : []
  const doc = tr.doc.type.create(null, [
    tr.doc.type.schema.nodes.paragraph!.create(null, block.content),
    ...definitions,
  ])
  const reopened = ctx.get(parserCtx)(serialize(ctx, doc))
  return semanticSignature(reopened) === semanticSignature(doc)
}

interface Edited {
  pos: number
  block: ProseNode
  from: number
  to: number
  previous?: { block: ProseNode; start: number; endOld: number; endNew: number }
}

// Reading the text again could change links: a typed space must not move where an address beside it points, and Undo must restore links.
function unchangedRun(
  edited: Edited,
  chars: Array<Character | undefined>,
): (start: number, end: number) => boolean {
  const { previous } = edited
  if (!previous) return () => false
  const old = characters(previous.block, 0)
  const at = new Map(old.map((char, index) => [char?.pos, index]))
  const base = edited.pos + 1
  return (start, end) => {
    const from = chars[start]!.pos - base
    const to = chars[end - 1]!.pos + 1 - base
    const shift =
      to <= previous.start
        ? 0
        : from >= previous.endNew
          ? previous.endOld - previous.endNew
          : undefined
    if (shift === undefined) return false
    const first = at.get(from + shift)
    const last = at.get(to - 1 + shift)
    if (first === undefined || last !== first + end - start - 1) return false
    for (let index = 0; index < end - start; index++) {
      const now = chars[start + index]!
      const then = old[first + index]
      if (
        !then ||
        then.text !== now.text ||
        then.form !== now.form ||
        !sameMarks(then.marks, now.marks) ||
        !(then.link ? now.link?.eq(then.link) : !now.link)
      )
        return false
    }
    const ends = (char: Character | undefined, other: Character | undefined) =>
      !char ||
      !other ||
      /\s/.test(char.text) ||
      !sameMarks(char.marks, other.marks) ||
      char.marks.some((mark) => mark.type.spec.code)
    return (
      ends(old[first - 1], old[first]) &&
      ends(old[last + 1], old[last]) &&
      ends(chars[start - 1], chars[start]) &&
      ends(chars[end], chars[end - 1])
    )
  }
}

const textblocks = (doc: ProseNode, from: number, to: number) => {
  const found: Array<{ pos: number; node: ProseNode }> = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    if (!node.type.spec.code) found.push({ pos, node })
    return false
  })
  return found
}

// A block whose attributes alone changed, such as a heading given its id, is not edited.
function editedBlocks(before: ProseNode, after: ProseNode): Edited[] {
  const start = before.content.findDiffStart(after.content)
  if (start == null) return []
  let { a: endA, b: endB } = before.content.findDiffEnd(after.content)!
  const overlap = start - Math.min(endA, endB)
  if (overlap > 0) {
    endA += overlap
    endB += overlap
  }
  const old = textblocks(before, start, endA)
  const now = textblocks(after, start, endB)
  let prefix = 0
  while (
    prefix < old.length &&
    prefix < now.length &&
    old[prefix]!.node.content.eq(now[prefix]!.node.content)
  )
    prefix++
  let suffix = 0
  while (
    suffix < old.length - prefix &&
    suffix < now.length - prefix &&
    old[old.length - 1 - suffix]!.node.content.eq(
      now[now.length - 1 - suffix]!.node.content,
    )
  )
    suffix++
  const paired = old.length === now.length
  return now.slice(prefix, now.length - suffix).map(({ pos, node }, index) => {
    const previous = paired ? old[prefix + index]!.node : undefined
    const from = previous?.content.findDiffStart(node.content)
    if (!previous || from == null)
      return { pos, block: node, from: pos + 1, to: pos + node.nodeSize - 1 }
    let { a: endOld, b: endNew } = previous.content.findDiffEnd(node.content)!
    const shared = from - Math.min(endOld, endNew)
    if (shared > 0) {
      endOld += shared
      endNew += shared
    }
    return {
      pos,
      block: node,
      from: pos + 1 + from,
      to: pos + 1 + endNew,
      previous: { block: previous, start: from, endOld, endNew },
    }
  })
}

export const autolinkLiterals = $prose(
  (ctx) =>
    new Plugin({
      key: new PluginKey('autolinkLiterals'),
      appendTransaction(transactions, oldState, newState) {
        // A bare address is a link only in Markdown.
        if (!formatInput(ctx).markdownInput()) return null
        // Undo and Redo restore a held document whose text may come from references the editor does not hold, so only later changes are read.
        let restored = transactions.length - 1
        while (restored >= 0 && !isHistoryTransaction(transactions[restored]!))
          restored--
        if (!transactions.slice(restored + 1).some((tr) => tr.docChanged))
          return null
        const before = restored < 0 ? oldState.doc : transactions[restored]!.doc
        const imported = transactions.some((tr) =>
          tr.getMeta(importedLinksMeta),
        )
        const base = newState.tr
        const written = transactions.every(isWrittenEdit)
        if (written) codeAngles(base, editedBlocks(before, base.doc))
        let edited = editedBlocks(before, base.doc)
        let completed = false
        if (written && edited.length === 1) {
          const { pos, block, from, to } = edited[0]!
          const start = base.steps.length
          if (completedAngle(base, characters(block, pos + 1), from, to)) {
            completed = true
            edited = editedBlocks(before, base.doc)
            // Consuming `>` can make the diff look like only `<` was deleted. The suffix at the completion caret still needs recomputing.
            const mapping = base.mapping.slice(start)
            edited[0]!.from = Math.min(edited[0]!.from, mapping.map(from, -1))
            edited[0]!.to = Math.max(edited[0]!.to, mapping.map(to, 1))
          }
        }
        const blocks: Block[] = []
        for (const block of edited) {
          const { pos, from, to } = block
          const chars = characters(block.block, pos + 1)
          // An inline node such as a line break holds an entry of its own.
          const starts = entryStarts(block.block, pos + 1)
          const index = (at: number) => {
            const found = starts.findIndex((start) => start >= at)
            return found < 0 ? chars.length : found
          }
          const wanted = wantedLinks(
            ctx,
            chars,
            index(from),
            index(to),
            // Completing an angle link takes its delimiters out of the text beside it, so that text is read again.
            completed ? undefined : unchangedRun(block, chars),
            imported,
          )
          if (differs(chars, wanted)) blocks.push({ pos, chars, wanted })
        }
        if (!base.steps.length && !blocks.length) return null
        // Mark steps clear stored marks; keep the input rule's explicit end to formatting.
        const stored = base.storedMarks ?? newState.storedMarks
        const finish = (tr: Transaction) => {
          if (stored) tr.setStoredMarks(stored)
          if (!tr.steps.length) return null
          // A document change clears the state that lets Backspace undo an input rule; only marks changed here, so the rule stays undoable.
          for (const plugin of newState.plugins)
            if ((plugin.spec as { isInputRules?: boolean }).isInputRules)
              for (const transaction of transactions) {
                const meta: unknown = transaction.getMeta(plugin)
                if (meta !== undefined) tr.setMeta(plugin, meta)
              }
          return tr
        }
        // Rebuild each attempt from the normalized base, without mark steps from a failed check.
        const attempt = (wanted: Block[]) => {
          const tr = newState.tr
          for (const step of base.steps) tr.step(step)
          tr.setSelection(base.selection.getBookmark().resolve(tr.doc))
          return linked(tr, wanted)
        }
        let tr = attempt(blocks)
        const failed = edited.filter((block) => !readsBack(ctx, tr, block.pos))
        if (!failed.length) return finish(tr)
        // Where the address cannot be written to read back as a link, its text stays plain.
        for (const block of blocks)
          if (failed.some(({ pos }) => pos === block.pos))
            for (const [at, want] of block.wanted)
              if (want?.form === 'literal') block.wanted.set(at, null)
        tr = attempt(blocks)
        if (edited.every((block) => readsBack(ctx, tr, block.pos)))
          return finish(tr)
        return null
      },
    }),
)
