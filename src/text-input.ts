import {
  EditorState,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type StateField,
  type Transaction,
} from '@milkdown/kit/prose/state'
import type { Mark, Node as ProseNode } from '@milkdown/kit/prose/model'
import { StepMap } from '@milkdown/kit/prose/transform'
import type { EditorView } from '@milkdown/kit/prose/view'
import { chunkState, insertedHyphen } from './smart-punctuation'

const isInputRules = (plugin: Plugin) =>
  (plugin.spec as { isInputRules?: boolean }).isInputRules === true

function heldLink(doc: ProseNode, from: number, to: number): Mark | undefined {
  const type = doc.type.schema.marks.link
  if (!type) return undefined
  let link: Mark | undefined
  let whole = true
  doc.nodesBetween(from, to, (node) => {
    if (!node.isInline) return true
    const own = type.isInSet(node.marks)
    if (!own || (link && !own.eq(link))) whole = false
    link ??= own
    return false
  })
  return whole ? link : undefined
}

/** Links are not inclusive, so text typed at a link's end stays outside it, but text replacing part or all of a link's text stays in it. */
export function replacementMarks(
  state: EditorState,
  from: number,
  to: number,
): readonly Mark[] {
  const { doc, selection, storedMarks } = state
  if (storedMarks && selection.from === from && selection.to === to)
    return storedMarks
  const $from = doc.resolve(from)
  if (from === to) return $from.marks()
  const $to = doc.resolve(to)
  const marks = $from.marksAcross($to) ?? $from.marks()
  const link = $from.sameParent($to) ? heldLink(doc, from, to) : undefined
  return link && !link.isInSet(marks) ? link.addToSet(marks) : marks
}

const typingKey = new PluginKey<Mark | null>('inkkitTextInput')
const typingState: StateField<Mark | null> = {
  init: () => null,
  apply(tr, link, _old, state) {
    const meta = tr.getMeta(typingKey) as Mark | null | undefined
    if (meta !== undefined) return meta
    return link && link.isInSet(state.storedMarks ?? []) ? link : null
  },
}

interface LinkTyping {
  marks: readonly Mark[]
  link: Mark
  linked: number
  // An address's link follows its text, which the autolink plugin reads, so typing does not continue it.
  stored: readonly Mark[] | null
  retyped: boolean
}

function linkTyping(
  state: EditorState,
  from: number,
  to: number,
  text: string,
): LinkTyping | undefined {
  const type = state.schema.marks.link
  if (!type) return undefined
  const marks = replacementMarks(state, from, to)
  const link = type.isInSet(marks)
  if (!link) return undefined
  const stored = type.isInSet(state.storedMarks ?? [])
  const continued = typingKey.getState(state)
  const retyped =
    (stored !== undefined && continued?.eq(stored)) ||
    (from < to &&
      !type.isInSet(
        state.doc.resolve(from).marksAcross(state.doc.resolve(to)) ?? [],
      ))
  if (!retyped && !stored) return undefined
  const space = retyped ? -1 : text.search(/\s/)
  const linked = space < 0 ? text.length : space
  const address = link.attrs.form != null
  return {
    marks,
    link,
    linked,
    stored: address
      ? null
      : linked < text.length
        ? link.removeFromSet(marks)
        : marks,
    retyped: retyped && !address,
  }
}

function continueLink(
  tr: Transaction,
  from: number,
  text: string,
  typing: LinkTyping,
): Transaction {
  const linked = Math.min(typing.linked, text.length)
  tr.removeMark(from, from + text.length, typing.link.type)
  if (linked) tr.addMark(from, from + linked, typing.link)
  if (typing.stored) tr.setStoredMarks(typing.stored)
  return tr.setMeta(typingKey, typing.retyped ? typing.link : null)
}

/** Inserts typed text, handling text that arrives in one piece. Milkdown's input rules take positions from the document before the text goes in, so the text goes in except its last character and the rules see that one typed after the rest, in one transaction. */
function insertTypedText(
  view: EditorView,
  from: number,
  to: number,
  text: string,
  deflt: () => Transaction,
): boolean {
  const characters = Array.from(text)
  if (!characters.length || view.composing || /[\r\n]/.test(text)) return false
  const { state } = view
  const typing = linkTyping(state, from, to, text)
  if (characters.length < 2 && !typing) return false
  const fallback = () => {
    const plain = deflt()
    return typing ? continueLink(plain, from, text, typing) : plain
  }
  const marks = typing?.marks ?? replacementMarks(state, from, to)
  const last = characters.at(-1)!
  const rest = text.slice(0, -last.length)
  const tr = rest
    ? state.tr.setStoredMarks(marks).insertText(rest, from, to)
    : state.tr.delete(from, to)
  if (typing) continueLink(tr, from, rest, typing)
  const $at = Selection.near(tr.doc.resolve(tr.mapping.map(to)), -1).$head
  const at = $at.pos
  if (
    !$at.parent.inlineContent ||
    $at.parent.type.spec.code ||
    $at.parentOffset < rest.length ||
    $at.parent.textBetween($at.parentOffset - rest.length, $at.parentOffset) !==
      rest
  ) {
    view.dispatch(fallback().scrollIntoView())
    return true
  }
  const rules = state.plugins.filter(isInputRules)
  const prepared = chunkState(
    state,
    {
      schema: state.schema,
      doc: tr.doc,
      selection: TextSelection.create(tr.doc, at),
      storedMarks:
        typing && typing.linked < text.length
          ? typing.link.removeFromSet(marks)
          : marks,
    },
    rest,
  )
  let ruled: Transaction | undefined
  // Input rules read and dispatch to the state they are given, so it holds the rest of the text.
  const preparedView = Object.create(view, {
    state: { value: prepared },
    dispatch: {
      value: (transaction: Transaction) => {
        ruled = transaction
      },
    },
  }) as EditorView
  const handled = rules.some((rule) =>
    rule.props.handleTextInput?.call(rule, preparedView, at, at, last, () =>
      prepared.tr.insertText(last, at),
    ),
  )
  if (!handled) {
    const plain = fallback().scrollIntoView()
    view.dispatch(last === '-' ? insertedHyphen(plain) : plain)
    return true
  }
  if (ruled) {
    for (const step of ruled.steps) tr.step(step)
    tr.setSelection(ruled.selection.map(tr.doc, StepMap.empty))
    if (ruled.storedMarksSet) tr.setStoredMarks(ruled.storedMarks)
    else if (typing?.stored) tr.setStoredMarks(typing.stored)
    for (const rule of rules) {
      const meta: unknown = ruled.getMeta(rule)
      if (meta !== undefined) tr.setMeta(rule, meta)
    }
  }
  view.dispatch(tr.scrollIntoView())
  return true
}

interface Composing {
  link: Mark
  retyped: boolean
  start: number
  doc: ProseNode
  composition?: unknown
}

// ProseMirror gives text composed over a selection, or after the first update, the marks of the text it replaces. Changing marks while composing would end it, so the link is applied after, in the same undo step.
function finishComposition(view: EditorView, composing: Composing): void {
  const { state } = view
  const { start, link, retyped } = composing
  const end = state.selection.head
  if (
    view.isDestroyed ||
    view.composing ||
    state.doc !== composing.doc ||
    !state.selection.empty ||
    end <= start ||
    !state.doc.resolve(start).sameParent(state.selection.$head)
  )
    return
  const text = state.doc.textBetween(start, end)
  if (text.length !== end - start) return
  const space = retyped ? -1 : text.search(/\s/)
  const linked = start + (space < 0 ? text.length : space)
  const tr = state.tr
  if (linked > start) tr.addMark(start, linked, link)
  const marks = link.type.removeFromSet(tr.doc.resolve(end).marks())
  tr.setStoredMarks(linked === end ? link.addToSet(marks) : marks)
    .setMeta(typingKey, retyped && linked === end ? link : null)
    .setMeta('composition', composing.composition)
  view.dispatch(tr)
}

/** Set on a facade transaction: a host edit between a composition's end and its link step makes that step stand down. */
export const hostEditKey = new PluginKey<true>('inkkit-host-edit')

// An unhandled control chord arrives as its ASCII control character, which the web view would insert as text.
const controlCharacters = /^[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+$/

export function textInputPlugin(): Plugin {
  let composing: Composing | undefined
  return new Plugin({
    key: typingKey,
    state: typingState,
    props: {
      handleTextInput: (view, from, to, text, deflt) =>
        controlCharacters.test(text) ||
        insertTypedText(view, from, to, text, deflt),
      handleDOMEvents: {
        compositionstart(view) {
          if (view.composing) return false
          const { state } = view
          const { from, to } = state.selection
          const typing = linkTyping(state, from, to, '')
          composing =
            typing?.stored && !view.isDestroyed
              ? {
                  link: typing.link,
                  retyped: typing.retyped,
                  start: from,
                  doc: state.doc,
                }
              : undefined
          return false
        },
        compositionend(view) {
          const ended = composing
          // After ProseMirror has read the composed text.
          if (ended)
            setTimeout(() => {
              if (composing !== ended) return
              composing = undefined
              finishComposition(view, ended)
            })
          return false
        },
      },
    },
    appendTransaction(transactions, _old, state) {
      if (composing && transactions.some((tr) => tr.docChanged)) {
        for (const tr of transactions) {
          composing.start = tr.mapping.map(composing.start, -1)
          composing.composition ??= tr.getMeta('composition')
        }
      }
      if (composing && !transactions.some((tr) => tr.getMeta(hostEditKey)))
        composing.doc = state.doc
      return null
    },
  })
}
