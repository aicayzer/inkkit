import type { EditorView } from '@milkdown/kit/prose/view'
import { type Diagnostics, diagnosticReason } from './diagnostics'
import type {
  DisplayPreferences,
  EditingMode,
  TextInputPreferences,
} from './editor-host-input'
import type { SourceSurface } from './editor-source'
import type { EditorSearch } from './editor-search'
import type { EditorText } from './editor-text'
import type { SourceHistory } from './editor-history'
import type { DocumentSession } from './session'
import { coded } from './errors'
import { openHeadingFolds } from './heading-fold'
import { InkKitError, type SlashMenuOptions } from './types'

export interface FacadeCall {
  host?: string
  refusal?: InkKitError
  opened?: number[]
  events: { name: string | symbol; send: () => void }[]
}

/** What a call undoes, and where a failure goes. The editor supplies it. */
export interface CallTarget {
  readonly destroyed: boolean
  readonly diagnostics: Diagnostics
  readonly session: DocumentSession
  readonly source: SourceSurface
  readonly search: EditorSearch
  readonly text: EditorText
  readonly history: SourceHistory
  readonly root: HTMLElement
  readonly literalSurface: boolean
  mode: EditingMode
  writable: boolean
  slashMenu: SlashMenuOptions | undefined
  pairEpoch: number
  inputPreferences: TextInputPreferences
  displayState: DisplayPreferences
  lastMarkdown: string
  loading: boolean
  view(): EditorView
  /** Draws the surface again without reporting; returns what it threw. */
  redraw(): { error: unknown } | undefined
  /** Sends a failure to `events.error`. */
  toHost(error: InkKitError): void
}

/** Runs the editor's host calls, undoes a refused one, and routes failures to the host. */
export class EditorCalls {
  /** The facade call under way, if any. */
  current?: FacadeCall
  private readonly sent = new Map<string | symbol, number>()

  constructor(private readonly target: CallTarget) {}

  /** Runs one facade call. A refusal or coded failure undoes every step and drops its events; `internal` keeps both. A nested call runs as part of the outer one. */
  run<T>(operation: () => T, host?: string): T {
    if (this.current) return operation()
    const call: FacadeCall = { events: [], host }
    const before = this.target.destroyed ? undefined : this.restorePoint()
    this.current = call
    let result: T
    try {
      result = operation()
    } catch (error) {
      const failure = call.refusal ?? coded(error)
      this.current = undefined
      this.finish(call, before, failure)
      throw failure
    }
    this.current = undefined
    this.finish(call, before, call.refusal)
    if (result instanceof Promise) {
      const settled = result.catch((error: unknown) => {
        throw coded(error)
      })
      if (!call.refusal) return settled as T
      settled.catch(() => {})
      return Promise.reject(call.refusal) as T
    }
    if (call.refusal) throw call.refusal
    return result
  }

  /** Sends a state event now, or when the running call finishes without refusal. */
  queue(name: string | symbol, send: () => void): void {
    const counted = () => {
      this.sent.set(name, (this.sent.get(name) ?? 0) + 1)
      send()
    }
    if (this.current) this.current.events.push({ name, send: counted })
    else counted()
  }

  /** Records a refusal for the running call to throw, or sends it to the host when no call waits. */
  refuse(error: InkKitError): void {
    this.capture(error)
    if (this.current) this.current.refusal ??= error
    else if (!this.target.destroyed) this.target.toHost(error)
  }

  /** A destroyed editor reports nothing. */
  report(error: unknown): void {
    if (this.target.destroyed) return
    this.deliverError(coded(error))
  }

  deliverError(failure: InkKitError): void {
    this.capture(failure)
    this.target.toHost(failure)
  }

  /** Failure goes to `events.error` unless a host call such as `keyDown` is waiting for it. */
  forPerson<T>(operation: () => T, otherwise: T): T {
    try {
      return operation()
    } catch (error) {
      if (this.current) throw error
      this.report(error)
      return otherwise
    }
  }

  private capture(error: InkKitError): void {
    this.target.diagnostics.capture({
      kind: 'error',
      code: error.code,
      ...(error.code === 'preservation'
        ? { reason: diagnosticReason(error) }
        : {}),
    })
  }

  /** Each event reports the whole of its state, so once a handler's call has sent a newer event of a kind, the remaining ones of that kind are dropped. */
  private deliver(events: FacadeCall['events']): void {
    const before = new Map(this.sent)
    const own = new Map<string | symbol, number>()
    for (const { name, send } of events) {
      const count = own.get(name) ?? 0
      if ((this.sent.get(name) ?? 0) !== (before.get(name) ?? 0) + count)
        continue
      own.set(name, count + 1)
      send()
    }
  }

  private restorePoint() {
    const t = this.target
    return {
      state: t.view().state,
      revision: t.session.mark(),
      mode: t.mode,
      focus: t.root.ownerDocument.activeElement,
      writable: t.writable,
      slashMenu: t.slashMenu,
      pairEpoch: t.pairEpoch,
      source: t.source.capture(),
      inputPreferences: t.inputPreferences,
      displayState: t.displayState,
      lastMarkdown: t.lastMarkdown,
      search: t.search.capture(),
      text: t.text.capture(),
      history: t.history.capture(),
    }
  }

  private finish(
    call: FacadeCall,
    before: ReturnType<EditorCalls['restorePoint']> | undefined,
    failure: InkKitError | undefined,
  ): void {
    if (!failure || failure.code === 'internal' || !before) {
      this.deliver(call.events)
      return
    }
    const t = this.target
    const view = t.view()
    if (view.state !== before.state) {
      // Keeps the change plugin from counting the restored document as another edit.
      const loading = t.loading
      t.loading = true
      try {
        view.updateState(before.state)
      } finally {
        t.loading = loading
      }
    }
    // A fold that the refused edit opened stays open, so the person sees what it would have changed.
    if (call.opened?.length) openHeadingFolds(view, call.opened)
    t.session.restore(before.revision)
    const surfaceChanged =
      t.mode !== before.mode ||
      t.writable !== before.writable ||
      t.inputPreferences !== before.inputPreferences
    t.mode = before.mode
    t.writable = before.writable
    t.slashMenu = before.slashMenu
    t.pairEpoch = before.pairEpoch
    t.inputPreferences = before.inputPreferences
    t.displayState = before.displayState
    const drawn = surfaceChanged ? t.redraw() : undefined
    // Replaced after the surface is drawn, so the textarea's next input cannot adopt the refused text.
    t.source.restore(before.source, t.literalSurface)
    t.lastMarkdown = before.lastMarkdown
    t.search.restore(before.search)
    t.text.restore(before.text)
    t.history.restore(before.history)
    if (surfaceChanged) this.restoreFocus(before.focus)
    // The host hears last, from a whole editor, so its handler sees the restored state and cannot stop the restore.
    if (drawn)
      this.report(
        new InkKitError(
          'internal',
          'The failed call could not be undone on screen',
          { cause: drawn.error },
        ),
      )
  }

  /** Focus the call moved goes back to `before` if still in the page; focus it did not move stays. */
  private restoreFocus(before: Element | null): void {
    const t = this.target
    const doc = t.root.ownerDocument
    const current = doc.activeElement
    if (!current || current === before || !t.root.contains(current)) return
    const view = t.view()
    const [shown, hidden] = t.literalSurface
      ? [t.source.element, view.dom.parentElement]
      : [view.dom, t.source.element]
    const usable =
      before &&
      before !== doc.body &&
      before.isConnected &&
      !hidden?.contains(before)
    if (usable) (before as HTMLElement).focus({ preventScroll: true })
    else if (hidden?.contains(current)) shown.focus({ preventScroll: true })
    else if (!before || before === doc.body) (current as HTMLElement).blur()
  }
}
