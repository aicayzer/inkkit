import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { InkKitEditor } from '@withmarfa/inkkit'
import '@withmarfa/inkkit/style.css'
import '@withmarfa/inkkit/themes/standard.css'
import '@withmarfa/inkkit/themes/calm.css'
import '@withmarfa/inkkit/themes/essential.css'
import { Check, Copy, RotateCcw } from 'lucide-react'
import { samples, type Sample } from './samples'

const themes = [
  { value: 'standard', label: 'Standard' },
  { value: 'calm', label: 'Calm' },
  { value: 'essential', label: 'Essential' },
] as const
type Theme = (typeof themes)[number]['value']
type Pane = 'formatted' | 'markdown'
const panes = [
  { value: 'formatted', label: 'Formatted' },
  { value: 'markdown', label: 'Markdown' },
] as const

const keymap = {
  bold: ['Mod-b'],
  italic: ['Mod-i'],
  underline: ['Mod-u'],
  strikethrough: ['Shift-Mod-x'],
  code: ['Mod-e'],
  highlight: ['Shift-Mod-h'],
  heading1: ['Mod-Alt-1'],
  heading2: ['Mod-Alt-2'],
  heading3: ['Mod-Alt-3'],
  bulletList: ['Shift-Mod-8'],
  orderedList: ['Shift-Mod-7'],
  taskList: ['Shift-Mod-9'],
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const list = window.matchMedia(query)
    const read = () => setMatches(list.matches)
    read()
    list.addEventListener('change', read)
    return () => list.removeEventListener('change', read)
  }, [query])
  return matches
}

/** Resolves once `element` is within about a screen of the viewport. */
function nearScreen(element: Element): Promise<void> {
  if (typeof IntersectionObserver === 'undefined') return Promise.resolve()
  return new Promise((resolve) => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          resolve()
        }
      },
      { rootMargin: '100% 0px' },
    )
    observer.observe(element)
  })
}

function useSiteIsDark() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const html = document.documentElement
    const read = () => setDark(html.classList.contains('dark'))
    read()
    const observer = new MutationObserver(read)
    observer.observe(html, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return dark
}

/** A text's lines as the Markdown pane numbers them: a final newline adds no line. */
function linesOf(text: string): string[] {
  return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n')
}

/** What one edit did to the saved lines, counted from the same diff that lights them. */
type Change = {
  /** The lines of the new text that differ, by index. */
  lines: number[]
  /** How many lines of the old text they replace. */
  replaced: number
  unchanged: number
}

/**
 * The lines of `next` that differ from `previous`: everything between the
 * longest shared start and the longest shared end.
 */
function diff(previous: string, next: string): Change | undefined {
  if (previous === next) return undefined
  const a = linesOf(previous)
  const b = linesOf(next)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++
  const lines: number[] = []
  for (let index = start; index < b.length - end; index++) lines.push(index)
  return { lines, replaced: a.length - end - start, unchanged: start + end }
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "2 lines rewritten, 14 unchanged", or added or removed when that is all an edit did. */
function describe(change: Change) {
  const written = change.lines.length
  const what =
    change.replaced === 0
      ? `${count(written, 'line')} added`
      : written === 0
        ? `${count(change.replaced, 'line')} removed`
        : `${count(written, 'line')} rewritten`
  return `${what}, ${change.unchanged} unchanged`
}

/**
 * A theme in miniature: its own background, a line of text in its text color
 * and a shorter one in its accent.
 */
function ThemeSwatch({ theme, dark }: { theme: Theme; dark: boolean }) {
  return (
    <span
      aria-hidden
      data-inkkit-theme={theme}
      style={{
        colorScheme: dark ? 'dark' : 'light',
        background: 'var(--inkkit-background-color)',
      }}
      className="flex h-3.5 w-[1.125rem] shrink-0 flex-col justify-center gap-[3px] rounded-[3px] px-[3px] ring-1 ring-fd-foreground/20"
    >
      <span
        style={{ background: 'var(--inkkit-text-color)' }}
        className="h-[2px] w-full rounded-full"
      />
      <span
        style={{ background: 'var(--inkkit-accent-color)' }}
        className="h-[2px] w-2/3 rounded-full"
      />
    </span>
  )
}

type Option<T extends string> = {
  value: T
  label: string
  /** Drawn before the label. */
  lead?: ReactNode
  /** A small count after the label, such as edits not yet seen. */
  badge?: number
}

export function Segmented<T extends string>(props: {
  label: string
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
  /** Narrower options on a phone, where the switch shares a row. */
  dense?: boolean
  className?: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className={
        'flex shrink-0 rounded-lg bg-fd-muted p-0.5 ' + (props.className ?? '')
      }
    >
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={props.value === option.value}
          onClick={() => props.onChange(option.value)}
          className={
            'relative flex flex-1 items-center justify-center gap-2 rounded-md py-1 text-[0.8125rem] font-medium whitespace-nowrap transition-colors ' +
            (props.dense ? 'px-1.5 min-[375px]:px-2 sm:px-3 ' : 'px-3 ') +
            (props.value === option.value
              ? 'bg-fd-background text-fd-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-white/[0.12] dark:ring-1 dark:ring-white/10'
              : 'text-fd-foreground/60 hover:text-fd-foreground')
          }
        >
          {option.lead}
          {option.label}
          {option.badge ? (
            <span className="absolute -end-1.5 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-fd-foreground px-1 text-[0.625rem] leading-none font-semibold text-fd-background tabular-nums ring-2 ring-fd-card">
              <span className="sr-only">, </span>
              {option.badge}
              <span className="sr-only">
                {option.badge === 1 ? ' line changed' : ' lines changed'}
              </span>
            </span>
          ) : null}
        </button>
      ))}
    </div>
  )
}

/**
 * A compact menu for narrow screens, where a row of options would not fit: the
 * platform's own menu, under a face that can show a swatch and hide its text.
 */
function Picker<T extends string>(props: {
  label: string
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
  /** Classes for the face's text, such as hiding it on a phone. */
  textClassName?: string
  /** Classes for the chevron, such as hiding it where a swatch alone is the face. */
  chevronClassName?: string
  className?: string
}) {
  const current = props.options.find((o) => o.value === props.value)
  return (
    <label
      className={
        'relative flex h-8 min-w-0 items-center gap-1 rounded-lg bg-fd-muted ps-2 pe-1.5 text-[0.8125rem] min-[375px]:gap-1.5 min-[375px]:ps-2.5 min-[375px]:pe-2 font-medium text-fd-foreground focus-within:ring-2 focus-within:ring-fd-ring ' +
        (props.className ?? '')
      }
    >
      {current?.lead}
      <span className={'truncate ' + (props.textClassName ?? '')}>
        {current?.label}
      </span>
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className={
          'size-3 shrink-0 text-fd-muted-foreground ' +
          (props.chevronClassName ?? '')
        }
      >
        <path
          d="M4 6l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
      <select
        aria-label={props.label}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value as T)}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <button
      type="button"
      aria-label="Copy the Markdown"
      title="Copy the Markdown"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => setCopied(true))
          .catch(() => {})
      }}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground"
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  )
}

/** What the last edit did, or how to make one. */
function Status({ change }: { change: Change | undefined }) {
  return (
    <span
      role="status"
      className="min-w-0 truncate text-xs text-fd-muted-foreground"
    >
      {change ? (
        <span className="inline-flex items-center gap-2 text-fd-foreground">
          <span aria-hidden className="h-3 w-0.5 rounded-full bg-current" />
          {describe(change)}
        </span>
      ) : (
        <>
          <span className="max-lg:hidden">
            Edit on the left to see what changes
          </span>
          <span className="lg:hidden">
            Edit in Formatted to see what changes
          </span>
        </>
      )}
    </span>
  )
}

/**
 * The Markdown your app would save. The lines the last edit rewrote light up
 * for a moment and keep a mark in the gutter until the next edit.
 */
function MarkdownView({
  text,
  stamps,
}: {
  text: string
  stamps: ReadonlyMap<number, number>
}) {
  return (
    <pre className="inkkit-markdown m-0 min-w-0 pt-2 pb-5 font-mono lg:pt-5 text-[0.8125rem] leading-[1.7]">
      <code className="grid">
        {linesOf(text).map((line, index) => {
          const stamp = stamps.get(index)
          return (
            <span
              key={`${index}-${stamp ?? 0}`}
              data-changed={stamp === undefined ? undefined : ''}
              className="inkkit-markdown-line grid grid-cols-[2.75rem_1fr] pe-5"
            >
              <span
                aria-hidden
                className="inkkit-markdown-number select-none pe-4 text-end text-fd-muted-foreground/80 dark:text-fd-muted-foreground/65"
              >
                {index + 1}
              </span>
              <span className="whitespace-pre-wrap break-words text-fd-foreground/85">
                {line === '' ? '​' : line}
              </span>
            </span>
          )
        })}
      </code>
    </pre>
  )
}

/**
 * A live InkKit editor beside the Markdown it saves. `full` adds the sample
 * picker, the theme and Reset, and fills the window's height. Without it, the
 * editor is a fixed-height window whose panes fade out at the bottom.
 */
export function LiveEditor({ full = false }: { full?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const editor = useRef<InkKitEditor>(null)
  const generation = useRef(0)
  const lastText = useRef('')
  const flashes = useRef(0)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [sample, setSample] = useState<Sample>(samples[0]!)
  const [theme, setTheme] = useState<Theme>('standard')
  const [pane, setPane] = useState<Pane>('formatted')
  const [markdown, setMarkdown] = useState(samples[0]!.text)
  const [stamps, setStamps] = useState<ReadonlyMap<number, number>>(new Map())
  const [change, setChange] = useState<Change>()
  // Lines changed since the reader last saw the Markdown, for the switch's badge.
  const [unseen, setUnseen] = useState(0)
  const dark = useSiteIsDark()

  // What the reader last saw in the Markdown pane. On a phone only one pane
  // shows, so the lines an edit rewrote light up when the Markdown pane opens.
  const seen = useRef('')
  const markdownVisible = useRef(false)

  function light(text: string) {
    const found = diff(seen.current, text)
    seen.current = text
    setUnseen(0)
    if (!found) return
    const stamp = ++flashes.current
    setStamps(new Map(found.lines.map((line) => [line, stamp])))
    setChange(found)
  }

  function show(text: string, edited: boolean) {
    if (!edited) {
      setStamps(new Map())
      setChange(undefined)
      setUnseen(0)
      seen.current = text
    } else if (markdownVisible.current) {
      light(text)
    } else {
      const found = diff(seen.current, text)
      setUnseen(found ? Math.max(found.lines.length, found.replaced) : 0)
    }
    lastText.current = text
    setMarkdown(text)
  }

  const sideBySide = useMediaQuery('(min-width: 1024px)')
  useEffect(() => {
    const visible = sideBySide || pane === 'markdown'
    markdownVisible.current = visible
    if (visible && seen.current !== lastText.current) light(lastText.current)
    // `light` only reads refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sideBySide, pane])

  // The sample the reader chose, which the editor loads once it has mounted.
  const chosen = useRef<Sample>(samples[0]!)

  function load(next: Sample) {
    chosen.current = next
    const mounted = editor.current
    if (!mounted) {
      show(next.text, false)
      return
    }
    generation.current += 1
    mounted.loadDocument({
      documentId: `${next.id}-${generation.current}`,
      generation: generation.current,
      format: 'md',
      text: next.text,
    })
    show(next.text, false)
  }

  useEffect(() => {
    let cancelled = false
    let mounted: InkKitEditor | undefined
    const start = async () => {
      // The landing page's editor loads only as it nears the screen, so a
      // phone reading the top of the page doesn't fetch it.
      if (!full && root.current) await nearScreen(root.current)
      if (cancelled) return
      const { InkKitEditor } = await import('@withmarfa/inkkit')
      if (cancelled || !root.current) return
      mounted = await InkKitEditor.mount(
        root.current,
        {
          changed(snapshot) {
            show(snapshot.text, true)
          },
          // InkKit draws a code block's Copy button only when the host can copy.
          copy(text) {
            void navigator.clipboard?.writeText(text).catch(() => {})
          },
        },
        { keymap, slashMenu: { enabled: true } },
      )
      if (cancelled) {
        await mounted.destroy()
        return
      }
      editor.current = mounted
      load(chosen.current)
      setReady(true)
    }
    start().catch((error: unknown) => {
      console.error('The editor could not start:', error)
      if (!cancelled) setFailed(true)
    })
    return () => {
      cancelled = true
      editor.current = null
      void mounted?.destroy()
    }
    // The editor mounts once; `load` and `show` only read refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function choose(id: string) {
    const next = samples.find((s) => s.id === id)!
    setSample(next)
    load(next)
  }

  const sampleOptions = samples.map((s) => ({ value: s.id, label: s.label }))
  const themeOptions = themes.map((t) => ({
    ...t,
    lead: <ThemeSwatch theme={t.value} dark={dark} />,
  }))
  const paneSwitch = (
    <Segmented
      label="View"
      value={pane}
      onChange={setPane}
      options={panes.map((p) =>
        p.value === 'markdown' && pane !== 'markdown'
          ? { ...p, badge: unseen }
          : p,
      )}
      dense={full}
      className={full ? 'ms-auto lg:hidden' : 'lg:hidden'}
    />
  )

  return (
    <div
      className={
        'not-prose flex flex-col overflow-hidden bg-fd-card ' +
        (full
          ? 'h-full'
          : 'inkkit-window rounded-2xl border shadow-[0_1px_2px_rgb(0_0_0/0.04),0_24px_48px_-24px_rgb(0_0_0/0.18)]')
      }
    >
      {full ? (
        <div className="flex shrink-0 items-center gap-1 border-b px-2 py-2 min-[375px]:gap-1.5 min-[375px]:px-3 sm:gap-2 md:px-4">
          <Segmented
            label="Sample"
            value={sample.id}
            onChange={choose}
            options={sampleOptions}
            className="max-md:hidden"
          />
          {/* The one control that gives way on a narrow phone: its name truncates. */}
          <Picker
            label="Sample"
            value={sample.id}
            onChange={choose}
            options={sampleOptions}
            className="md:hidden"
          />
          <div className="flex-1 max-lg:hidden" />
          {paneSwitch}
          {/* After the spacer, beside Reset, as the theme switch sits on a desktop. */}
          <Picker
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={themeOptions}
            textClassName="max-sm:sr-only"
            chevronClassName="max-[374px]:hidden"
            className="shrink-0 lg:hidden"
          />
          <Segmented
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={themeOptions}
            className="max-lg:hidden"
          />
          <button
            type="button"
            aria-label="Reset the sample"
            title="Reset"
            onClick={() => load(sample)}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground min-[375px]:size-8"
          >
            <RotateCcw className="size-4" strokeWidth={1.75} />
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 justify-center border-b px-3 py-2.5 lg:hidden">
          {paneSwitch}
        </div>
      )}

      <div
        className={
          // A flex basis would override a height, so only the full page grows.
          'grid min-h-0 lg:grid-cols-2 ' +
          (full ? 'flex-1' : 'h-[30rem] lg:h-[32rem]')
        }
      >
        <section
          aria-label="Formatted"
          data-inkkit-theme={theme}
          style={{
            ['--inkkit-color-scheme' as string]: dark ? 'dark' : 'light',
            colorScheme: dark ? 'dark' : 'light',
            background: 'var(--inkkit-background-color)',
          }}
          className={
            'flex min-h-0 min-w-0 flex-col lg:border-e ' +
            (pane === 'formatted' ? '' : 'max-lg:hidden')
          }
        >
          <div className="flex h-11 shrink-0 items-center px-5 max-lg:hidden sm:px-7">
            <span className="text-xs font-medium text-fd-muted-foreground">
              Formatted
            </span>
          </div>
          <div
            className={
              'inkkit-live min-h-0 flex-1 ' +
              (failed ? 'hidden' : ready ? '' : 'invisible')
            }
          >
            {/* InkKit owns this element's class list, so app.css sizes it. */}
            <div ref={root} />
          </div>
          {failed ? (
            <p className="px-5 py-6 text-sm text-fd-muted-foreground">
              The editor couldn&apos;t start in this browser.{' '}
              <a href="/docs/compatibility" className="underline">
                Compatibility
              </a>{' '}
              lists the browsers InkKit runs in.
            </p>
          ) : null}
        </section>
        <section
          aria-label="Markdown"
          className={
            'flex min-h-0 min-w-0 flex-col bg-fd-background/60 ' +
            (pane === 'markdown' ? '' : 'max-lg:hidden')
          }
        >
          {/* Each pane's label starts where its text does: Formatted at the
              editor's padding, Markdown past the 2.75rem of line numbers. */}
          <div className="flex h-11 shrink-0 items-center gap-3 ps-11 pe-3">
            <span className="text-xs font-medium text-fd-muted-foreground max-lg:hidden">
              Markdown
            </span>
            <Status change={change} />
            <span className="ms-auto">
              <CopyButton text={markdown} />
            </span>
          </div>
          <div className="inkkit-markdown-scroll min-h-0 flex-1 overflow-y-auto">
            <MarkdownView text={markdown} stamps={stamps} />
          </div>
        </section>
      </div>
    </div>
  )
}
