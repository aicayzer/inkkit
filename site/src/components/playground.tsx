import { useEffect, useRef, useState } from 'react'
import type { InkKitEditor } from '@withmarfa/inkkit'
import '@withmarfa/inkkit/style.css'
import '@withmarfa/inkkit/themes/standard.css'
import '@withmarfa/inkkit/themes/calm.css'
import '@withmarfa/inkkit/themes/essential.css'
import { sample } from './playground-sample'

type View = 'formatted' | 'source'
const themes = ['standard', 'calm', 'essential'] as const
type Theme = (typeof themes)[number]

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

function Segmented<T extends string>(props: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className="flex rounded-lg bg-fd-muted p-0.5"
    >
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={props.value === option.value}
          onClick={() => props.onChange(option.value)}
          className={
            'rounded-md px-2.5 py-1 text-xs font-medium transition-colors ' +
            (props.value === option.value
              ? 'bg-fd-background text-fd-foreground shadow-sm'
              : 'text-fd-muted-foreground hover:text-fd-foreground')
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A live InkKit editor with sample text, built from this repository's own package. */
export function Playground() {
  const root = useRef<HTMLDivElement>(null)
  const editor = useRef<InkKitEditor>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<View>('formatted')
  const [theme, setTheme] = useState<Theme>('standard')
  const dark = useSiteIsDark()

  useEffect(() => {
    let cancelled = false
    let mounted: InkKitEditor | undefined
    const start = async () => {
      const { InkKitEditor } = await import('@withmarfa/inkkit')
      if (cancelled || !root.current) return
      mounted = await InkKitEditor.mount(
        root.current,
        {
          changed() {},
          // InkKit draws a code block's Copy button only when the host can copy.
          copy(text) {
            void navigator.clipboard?.writeText(text).catch(() => {})
          },
          commandStateChanged(state) {
            setView(state.mode)
          },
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
      mounted.loadDocument({
        documentId: 'sample',
        generation: 1,
        format: 'md',
        text: sample,
      })
      editor.current = mounted
      setReady(true)
    }
    start().catch((error: unknown) => {
      console.error('The playground could not start:', error)
      if (!cancelled) setFailed(true)
    })
    return () => {
      cancelled = true
      editor.current = null
      void mounted?.destroy()
    }
  }, [])

  function changeView(next: View) {
    try {
      editor.current?.setEditingMode(next)
    } catch {
      // A refused switch leaves the editor in the mode it reports.
    }
  }

  return (
    <div className="not-prose my-6 overflow-hidden rounded-xl border bg-fd-card shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b px-2 py-1.5">
        <Segmented
          label="View"
          value={view}
          onChange={changeView}
          options={[
            { value: 'formatted', label: 'Formatted' },
            { value: 'source', label: 'Markdown' },
          ]}
        />
        <label className="relative flex items-center">
          <span className="sr-only">Theme</span>
          <select
            value={theme}
            onChange={(event) => setTheme(event.target.value as Theme)}
            className="cursor-pointer appearance-none rounded-md bg-transparent py-1 pe-6 ps-2 text-xs font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
          >
            {themes.map((value) => (
              <option key={value} value={value}>
                {value[0]!.toUpperCase() + value.slice(1)} theme
              </option>
            ))}
          </select>
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="pointer-events-none absolute end-1.5 size-3 text-fd-muted-foreground"
          >
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
        </label>
      </div>
      <div
        data-inkkit-theme={theme}
        style={{ ['--inkkit-color-scheme' as string]: dark ? 'dark' : 'light' }}
        className={
          // On a phone the editor takes its full height, so the page scrolls and nothing scrolls inside it.
          'inkkit-playground sm:h-[28rem] ' +
          (failed ? 'hidden' : ready ? '' : 'invisible')
        }
      >
        {/* InkKit owns this element's class list, so app.css sizes it. */}
        <div ref={root} />
      </div>
      {failed ? (
        <p className="px-4 py-6 text-sm text-fd-muted-foreground">
          The editor couldn&apos;t start in this browser.{' '}
          <a href="/compatibility" className="underline">
            Compatibility
          </a>{' '}
          lists the browsers InkKit runs in.
        </p>
      ) : null}
    </div>
  )
}
