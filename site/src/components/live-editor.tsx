import { useEffect, useRef, useState } from 'react'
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

/**
 * The lines of `next` that differ from `previous`: everything between the
 * longest shared start and the longest shared end.
 */
function changedLines(previous: string[], next: string[]): number[] {
  let start = 0
  while (
    start < previous.length &&
    start < next.length &&
    previous[start] === next[start]
  )
    start++
  let end = 0
  while (
    end < previous.length - start &&
    end < next.length - start &&
    previous[previous.length - 1 - end] === next[next.length - 1 - end]
  )
    end++
  const lines: number[] = []
  for (let index = start; index < next.length - end; index++) lines.push(index)
  return lines
}

export function Segmented<T extends string>(props: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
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
            'flex-1 rounded-md px-3 py-1 text-[0.8125rem] font-medium whitespace-nowrap transition-colors ' +
            (props.value === option.value
              ? 'bg-fd-background text-fd-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-fd-accent'
              : 'text-fd-muted-foreground hover:text-fd-foreground')
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A compact menu for narrow screens, where a row of options would not fit. */
function Picker<T extends string>(props: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <label
      className={
        'relative flex shrink-0 items-center ' + (props.className ?? '')
      }
    >
      <span className="sr-only">{props.label}</span>
      <select
        value={props.value}
        onChange={(event) => props.onChange(event.target.value as T)}
        className="appearance-none rounded-lg bg-fd-muted py-1.5 ps-3 pe-8 text-[0.8125rem] font-medium text-fd-foreground"
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="pointer-events-none absolute end-2.5 size-3 text-fd-muted-foreground"
      >
        <path
          d="M4 6l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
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
      className="inline-flex size-7 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground"
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  )
}

/** The Markdown your app would save, with the lines the last edit rewrote lit for a moment. */
function MarkdownView({
  text,
  stamps,
}: {
  text: string
  stamps: ReadonlyMap<number, number>
}) {
  const lines = text.endsWith('\n')
    ? text.slice(0, -1).split('\n')
    : text.split('\n')
  return (
    <pre className="inkkit-markdown m-0 min-w-0 py-5 font-mono text-[0.8125rem] leading-[1.7]">
      <code className="grid">
        {lines.map((line, index) => {
          const stamp = stamps.get(index)
          return (
            <span
              key={`${index}-${stamp ?? 0}`}
              data-changed={stamp === undefined ? undefined : ''}
              className="inkkit-markdown-line grid grid-cols-[2.75rem_1fr] pe-5"
            >
              <span
                aria-hidden
                className="select-none pe-4 text-end text-fd-muted-foreground/50"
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
 * picker, the theme and Reset, and fills the window's height.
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
  const dark = useSiteIsDark()

  // What the reader last saw in the Markdown pane. On a phone only one pane
  // shows, so the lines an edit rewrote light up when the Markdown pane opens.
  const seen = useRef('')
  const markdownVisible = useRef(false)

  function light(text: string) {
    const stamp = ++flashes.current
    const next = new Map<number, number>()
    for (const line of changedLines(seen.current.split('\n'), text.split('\n')))
      next.set(line, stamp)
    setStamps(next)
    seen.current = text
  }

  function show(text: string, flash: boolean) {
    if (!flash) {
      setStamps(new Map())
      seen.current = text
    } else if (markdownVisible.current) {
      light(text)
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

  function load(next: Sample) {
    const mounted = editor.current
    if (!mounted) return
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
      load(samples[0]!)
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

  function choose(next: Sample) {
    setSample(next)
    load(next)
  }

  // The full Playground puts this switch under its toolbar instead.
  const paneSwitch = full ? null : (
    <Segmented
      label="View"
      value={pane}
      onChange={setPane}
      options={panes}
      className="lg:hidden"
    />
  )

  return (
    <div
      className={
        'not-prose flex flex-col overflow-hidden bg-fd-card ' +
        (full
          ? 'h-full'
          : 'rounded-2xl border shadow-[0_1px_2px_rgb(0_0_0/0.04),0_24px_48px_-24px_rgb(0_0_0/0.18)]')
      }
    >
      {full ? (
        <div className="border-b">
          <div className="flex items-center gap-2 px-3 py-2 md:px-4">
            <Segmented
              label="Sample"
              value={sample.id}
              onChange={(id) => choose(samples.find((s) => s.id === id)!)}
              options={samples.map((s) => ({ value: s.id, label: s.label }))}
              className="max-md:hidden"
            />
            <Picker
              label="Sample"
              value={sample.id}
              onChange={(id) => choose(samples.find((s) => s.id === id)!)}
              options={samples.map((s) => ({ value: s.id, label: s.label }))}
              className="md:hidden"
            />
            <div className="flex-1" />
            <Segmented
              label="Theme"
              value={theme}
              onChange={setTheme}
              options={themes}
              className="max-md:hidden"
            />
            <Picker
              label="Theme"
              value={theme}
              onChange={setTheme}
              options={themes}
              className="md:hidden"
            />
            <button
              type="button"
              aria-label="Reset the sample"
              title="Reset"
              onClick={() => load(sample)}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground"
            >
              <RotateCcw className="size-4" strokeWidth={1.75} />
            </button>
          </div>
          <div className="px-3 pb-2 md:px-4 lg:hidden">
            <Segmented
              label="View"
              value={pane}
              onChange={setPane}
              options={panes}
              className="w-full"
            />
          </div>
        </div>
      ) : null}

      <div
        className={
          'grid min-h-0 flex-1 lg:grid-cols-2 ' + (full ? '' : 'lg:h-[28rem]')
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
          <div
            className={
              'flex h-11 shrink-0 items-center justify-between px-5 sm:px-7 ' +
              (full ? 'max-lg:hidden' : '')
            }
          >
            <span className="text-xs font-medium text-fd-muted-foreground max-lg:hidden">
              Formatted
            </span>
            {paneSwitch}
          </div>
          <div
            data-full={full ? '' : undefined}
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
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-4">
            <span className="text-xs font-medium text-fd-muted-foreground max-lg:hidden">
              Markdown
            </span>
            {paneSwitch}
            <span className="ms-auto">
              <CopyButton text={markdown} />
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <MarkdownView text={markdown} stamps={stamps} />
          </div>
        </section>
      </div>
    </div>
  )
}
