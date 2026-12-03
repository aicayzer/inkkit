import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@milkdown/kit/prose/state'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { isHistoryTransaction } from '@milkdown/kit/prose/history'
import type { EditorView } from '@milkdown/kit/prose/view'
import { $ctx, $prose } from '@milkdown/kit/utils'
import { closerOf, pairsBefore, quoteMayPair } from './source-typing'
import {
  curlyCloser,
  curlyCloses,
  smartPunctuationCtx,
  smartQuotePair,
} from './smart-punctuation'

/**
 * Typing an opener also inserts its closer in the same history step, only when the opener is the character typed: a curly quote that smart punctuation made pairs, a closing curly quote does not.
 * A closer typed straight before an inserted closer steps over it by typing over it, so a rule such as `[[name]]` still sees the character.
 * A pair stays valid only while every edit is the person's own keyboard or input-method editing strictly between its opener and closer; anything else forgets it, and a closer the person typed or loaded is never stepped over.
 */
export const pairBracketsCtx = $ctx<() => boolean, 'inkkitPairBrackets'>(
  () => false,
  'inkkitPairBrackets',
)

export const pairEpochCtx = $ctx<() => number, 'inkkitPairEpoch'>(
  () => 0,
  'inkkitPairEpoch',
)

interface Pair {
  open: number
  close: number
  epoch: number
}

interface Change {
  add?: Pair
  drop?: number
  clear?: boolean
  typing?: boolean
}

interface Tracked {
  list: Pair[]
  epoch(): number
}

const pairs = new PluginKey<Tracked>('inkkitPairing')

const typedTransactions = new WeakSet<Transaction>()

export function forgetPairs(tr: Transaction): Transaction {
  return tr.setMeta(pairs, { clear: true } satisfies Change)
}

function followed(tr: Transaction, pair: Pair): Pair | undefined {
  let { open, close } = pair
  for (const step of tr.steps) {
    const map = step.getMap()
    let inside = true
    map.forEach((from, to) => {
      if (from < open + 1 || to > close) inside = false
    })
    if (!inside) return undefined
    const opened = map.mapResult(open, -1)
    const closed = map.mapResult(close, 1)
    if (opened.deleted || closed.deleted) return undefined
    open = opened.pos
    close = closed.pos
  }
  return { ...pair, open, close }
}

interface Typed {
  doc: ProseNode
  from: number
}

interface Stepped {
  doc: ProseNode
  at: number
}

function characterBefore(state: EditorState, pos: number): string | undefined {
  const text = state.doc.resolve(pos).nodeBefore?.text
  return text === undefined ? undefined : Array.from(text).at(-1)
}

function characterAfter(state: EditorState, pos: number): string | undefined {
  const node = state.doc.resolve(pos).nodeAfter
  if (!node) return undefined
  if (node.type.name === 'hardbreak') return undefined
  if (!node.isText) return '\ufffc'
  return String.fromCodePoint(node.text!.codePointAt(0)!)
}

function closerFor(opener: string): string | undefined {
  return closerOf(opener) ?? curlyCloser(opener)
}

function closes(typed: string, closer: string): boolean {
  return typed === closer || curlyCloses(typed, closer)
}

function textAt(state: EditorState, from: number, to: number): string {
  return state.doc.textBetween(from, to, '\n', '\ufffc')
}

function pairAt(state: EditorState, close: number): Pair | undefined {
  const tracked = pairs.getState(state)
  return tracked?.list.find(
    (pair) =>
      pair.epoch === tracked.epoch() &&
      pair.close === close &&
      textAt(state, pair.close, pair.close + 1) !== '' &&
      closerFor(textAt(state, pair.open, pair.open + 1)) ===
        textAt(state, pair.close, pair.close + 1),
  )
}

export function pairedClosers(
  state: EditorState,
  caret: number,
  openers: readonly number[],
): number {
  let count = 0
  for (const open of openers) {
    const pair = pairAt(state, caret + count)
    if (
      pair?.open === open &&
      textAt(state, caret + count, caret + count + 1) === ']'
    )
      count++
  }
  return count
}

interface Input {
  type: string
  doc: ProseNode
}

const ownInputs = new Set([
  'insertLineBreak',
  'insertParagraph',
  'deleteContent',
  'deleteContentBackward',
  'deleteContentForward',
  'deleteWordBackward',
  'deleteWordForward',
  'deleteSoftLineBackward',
  'deleteSoftLineForward',
  'deleteHardLineBackward',
  'deleteHardLineForward',
  'deleteEntireSoftLine',
  'deleteEntireHardLine',
  'insertCompositionText',
  'deleteCompositionText',
  'insertFromComposition',
])

/** A spelling replacement, history step, paste, drop and cut are not typing, nor is multi-character text arriving as typing. */
function ownInput(inputType: string, data: string | null): boolean {
  if (inputType === 'insertText')
    return data !== null && Array.from(data).length === 1
  return ownInputs.has(inputType)
}

function ownKey(event: KeyboardEvent): boolean {
  const { key, metaKey, ctrlKey, altKey, shiftKey } = event
  if (key === 'Backspace') return true
  if (key === 'Delete') return !shiftKey
  return key === 'Enter' && !(metaKey || ctrlKey || altKey)
}

const keyMarks = new WeakMap<EditorView, (event: KeyboardEvent) => void>()

/** A host that forwards a key calls this before running the key handlers. */
export function markKey(view: EditorView, event: KeyboardEvent): void {
  keyMarks.get(view)?.(event)
}

export const pairing = [
  pairBracketsCtx,
  pairEpochCtx,
  $prose((ctx) => {
    const on = () => ctx.get(pairBracketsCtx.key)()
    const epoch = () => ctx.get(pairEpochCtx.key)()
    const smart = () => ctx.get(smartPunctuationCtx.key)()
    let typed: Typed | undefined
    // Never typing unless recorded here when it started.
    let typing: ProseNode | undefined
    let stepped: Stepped | undefined
    let input: Input | undefined
    // An edit starting from any other document is not the person's own; the record must not outlive its task.
    let gesture: ProseNode | undefined
    let gestureTimer: ReturnType<typeof setTimeout> | undefined
    function announce(doc: ProseNode | undefined): void {
      clearTimeout(gestureTimer)
      gesture = doc
      if (doc)
        gestureTimer = setTimeout(() => {
          if (gesture === doc) gesture = undefined
        }, 0)
    }
    const active = (view: EditorView) =>
      on() && view.editable && !view.composing

    function stepOver(
      view: EditorView,
      pos: number,
      character: string,
      handler: unknown,
    ): boolean {
      const { state } = view
      const pair = pairAt(state, pos)
      if (!pair || !closes(character, textAt(state, pos, pos + 1))) return false
      const dispatch = (tr: Transaction) => view.dispatch(tr.scrollIntoView())
      stepped = { doc: state.doc, at: pos }
      // Typed over the closer, so rules that read the character before the caret still run.
      const handled = view.someProp(
        'handleTextInput',
        (other) =>
          other !== handler &&
          other(view, pos, pos + 1, character, () =>
            state.tr.insertText(character, pos, pos + 1),
          ),
      )
      if (handled) return true
      stepped = undefined
      const tr = state.tr
        .setSelection(TextSelection.create(state.doc, pos + 1))
        .setMeta(pairs, { drop: pos, typing: true } satisfies Change)
      if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
      dispatch(tr)
      return true
    }

    function wrap(
      view: EditorView,
      from: number,
      to: number,
      character: string,
      closer: string,
    ): boolean {
      const { state } = view
      const $from = state.doc.resolve(from)
      if (
        !$from.sameParent(state.doc.resolve(to)) ||
        !$from.parent.inlineContent
      )
        return false
      let oneLine = !/[\r\n]/.test(textAt(state, from, to))
      state.doc.nodesBetween(from, to, (node) => {
        if (node.type.name === 'hardbreak') oneLine = false
      })
      if (!oneLine) return false
      const curly = smartQuotePair(smart, state, from, character)
      const [opening, closing] = curly ?? [character, closer]
      const tr = state.tr.insertText(closing, to).insertText(opening, from)
      tr.setSelection(
        TextSelection.create(
          tr.doc,
          from + opening.length,
          to + opening.length,
        ),
      )
      tr.setMeta(pairs, { typing: true } satisfies Change)
      view.dispatch(tr.scrollIntoView())
      return true
    }

    function removePair(view: EditorView): boolean {
      if (!active(view)) return false
      const { state } = view
      if (!state.selection.empty) return false
      const caret = state.selection.from
      const pair = pairAt(state, caret)
      if (!pair || pair.open !== caret - 1) return false
      view.dispatch(
        state.tr
          .delete(pair.open, pair.close + 1)
          .setMeta(pairs, { typing: true } satisfies Change)
          .scrollIntoView(),
      )
      return true
    }

    const plugin: Plugin<Tracked> = new Plugin<Tracked>({
      key: pairs,
      view(view) {
        keyMarks.set(view, (event) =>
          announce(ownKey(event) ? view.state.doc : undefined),
        )
        return { destroy: () => keyMarks.delete(view) }
      },
      state: {
        init: () => ({ list: [], epoch }),
        apply(tr, value, oldState) {
          const change = tr.getMeta(pairs) as Change | undefined
          let list = value.list
          if (tr.docChanged) {
            // A paste, drop, cut, history step, replacement or host call is not typing, however much it looks like it.
            const root = tr.getMeta('appendedTransaction') as
              Transaction | undefined
            const uiEvent = tr.getMeta('uiEvent') as string | undefined
            const typed =
              !change?.clear &&
              !isHistoryTransaction(tr) &&
              uiEvent !== 'paste' &&
              uiEvent !== 'drop' &&
              uiEvent !== 'cut' &&
              (change?.typing === true ||
                typing === oldState.doc ||
                gesture === oldState.doc ||
                tr.getMeta('composition') !== undefined ||
                (root !== undefined && typedTransactions.has(root)))
            if (typed) typedTransactions.add(tr)
            typing = undefined
            announce(undefined)
            if (list.length)
              list = typed
                ? list.flatMap((pair) => followed(tr, pair) ?? [])
                : []
          }
          if (change?.clear) list = []
          if (change?.drop !== undefined)
            list = list.filter((pair) => pair.close !== change.drop)
          if (change?.add) list = [...list, change.add]
          return list === value.list ? value : { ...value, list }
        },
      },
      props: {
        handleTextInput(view, from, to, text) {
          typed = undefined
          typing = undefined
          // Only `insertText` is typing; other input, such as a spelling replacement, forgets the pairs.
          if (
            input &&
            input.type !== 'insertText' &&
            input.doc === view.state.doc
          )
            return false
          // One character is typing. More is a paste or a host call.
          if (Array.from(text).length !== 1) return false
          if (!view.composing) {
            const doc = view.state.doc
            typing = doc
            // The record must not outlive this task if no change follows.
            queueMicrotask(() => {
              if (typing === doc) typing = undefined
            })
          }
          if (!active(view)) return false
          if (
            from === to &&
            stepOver(view, from, text, plugin.props.handleTextInput)
          )
            return true
          const closer = closerOf(text)
          if (closer === undefined) return false
          if (from !== to) return wrap(view, from, to, text, closer)
          const { state } = view
          const quote = text === '"' || text === "'"
          if (
            pairsBefore(characterAfter(state, from)) &&
            (!quote || quoteMayPair(characterBefore(state, from)))
          )
            typed = { doc: state.doc, from }
          return false
        },
        handleKeyDown(view, event) {
          input = undefined
          if (
            event.key !== 'Backspace' ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            event.shiftKey
          )
            return false
          return removePair(view)
        },
        handleDOMEvents: {
          keydown(view, event) {
            markKey(view, event)
            return false
          },
          beforeinput(view, event) {
            const { inputType, data } = event as InputEvent
            input = { type: inputType, doc: view.state.doc }
            announce(ownInput(inputType, data) ? view.state.doc : undefined)
            if (inputType === 'deleteContentBackward' && removePair(view)) {
              event.preventDefault()
              return true
            }
            return false
          },
        },
      },
      appendTransaction(transactions, oldState, newState) {
        const pending = typed
        const over = stepped
        typed = undefined
        stepped = undefined
        // A rule that replaced the closer leaves the caret before the character it wrote.
        if (
          over &&
          oldState.doc === over.doc &&
          newState.selection.empty &&
          newState.selection.from === over.at &&
          transactions.some((tr) => tr.docChanged)
        ) {
          const tr = newState.tr.setSelection(
            TextSelection.create(newState.doc, over.at + 1),
          )
          return newState.storedMarks
            ? tr.setStoredMarks(newState.storedMarks)
            : tr
        }
        if (
          !pending ||
          oldState.doc !== pending.doc ||
          !transactions.some((tr) => tr.docChanged) ||
          transactions.some((tr) => tr.getMeta('composition') !== undefined)
        )
          return null
        const { selection } = newState
        const caret = pending.from + 1
        if (!selection.empty || selection.from !== caret) return null
        const opener = textAt(newState, pending.from, caret)
        const closer = closerFor(opener)
        if (closer === undefined) return null
        // A link is not inclusive, so the closer takes the opener's marks explicitly and stored marks stay, so a link or style continues across the pair.
        const marks = newState.doc.resolve(caret).nodeBefore?.marks
        const stored = newState.storedMarks
        const tr = newState.tr.replaceWith(
          caret,
          caret,
          newState.schema.text(closer, marks),
        )
        tr.setSelection(TextSelection.create(tr.doc, caret))
        if (stored) tr.setStoredMarks(stored)
        return tr.setMeta(pairs, {
          add: { open: pending.from, close: caret, epoch: epoch() },
          typing: true,
        } satisfies Change)
      },
    })
    return plugin
  }),
].flat()
