import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import type { EditorView, NodeView } from '@milkdown/kit/prose/view'
import { $view } from '@milkdown/kit/utils'
import { wikiLinkSchema, wikiReference } from './linked-syntax'
import { mediaPolicyEvent, refreshOf, refreshes } from './files'
import { opensLink } from './modifier'
import { cssUrl, iconUrl } from './icon-url'
import type {
  DocumentContext,
  InkKitError,
  WikiLinkAdapter,
  WikiLinkPresentation,
  WikiLinkReference,
} from './types'
import { coded } from './errors'
import type { EditorLabels } from './types'

interface WikiRuntime {
  capture(): { context: DocumentContext; isCurrent(): boolean }
  active(): boolean
  editable(): boolean
  labels: Readonly<EditorLabels>
  error?(error: InkKitError): void
}

interface DrawnIcon {
  url: string
  color?: string
}

interface Drawn {
  icon?: DrawnIcon
  tint?: string
}

function checkedColor(value: unknown, what: string): string {
  const probe = document.createElement('span')
  if (typeof value === 'string') probe.style.color = value
  if (probe.style.color === '')
    throw new TypeError(`Wiki link ${what} must be a color`)
  return value as string
}

function drawn(presentation: WikiLinkPresentation): Drawn {
  const { icon, iconColor, tint } = presentation
  const result: Drawn = {}
  if (tint !== undefined) result.tint = checkedColor(tint, 'tint')
  if (icon === undefined) return result
  const url = iconUrl(icon, 'Wiki link icon')
  result.icon =
    iconColor === undefined
      ? { url }
      : { url, color: checkedColor(iconColor, 'icon color') }
  return result
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

const firstGrapheme = (label: string) =>
  graphemes.segment(label)[Symbol.iterator]().next().value?.segment ?? ''

export function wikiLinkView(adapter: WikiLinkAdapter, runtime: WikiRuntime) {
  return $view(wikiLinkSchema, () => (node, view: EditorView) => {
    let current = node
    const dom = document.createElement('span')
    dom.className = 'inkkit-wiki-link'
    dom.setAttribute('role', 'link')
    dom.tabIndex = 0
    // With an icon, the first character is drawn as generated content after the icon so no node, caret step or clipboard text exists for it; they cannot split across lines.
    const text = document.createTextNode('')
    dom.append(text)
    let lead: { box: HTMLElement; text: Text } | undefined
    const showLabel = (label: string, icon: DrawnIcon | undefined) => {
      if (!icon) {
        lead?.box.remove()
        lead = undefined
        if (text.data !== label) text.data = label
        return
      }
      if (!lead) {
        const box = document.createElement('span')
        box.className = 'inkkit-wiki-link-lead'
        const leadText = document.createTextNode('')
        box.append(leadText)
        dom.insertBefore(box, text)
        lead = { box, text: leadText }
      }
      const first = firstGrapheme(label)
      if (lead.text.data !== first) lead.text.data = first
      const rest = label.slice(first.length)
      if (text.data !== rest) text.data = rest
      lead.box.style.setProperty('--_inkkit-wiki-icon', cssUrl(icon.url))
      if (icon.color)
        lead.box.style.setProperty('--_inkkit-wiki-icon-color', icon.color)
      else lead.box.style.removeProperty('--_inkkit-wiki-icon-color')
    }
    const reference = (): WikiLinkReference => wikiReference(current)
    const report = (error: unknown) =>
      runtime.error?.(coded(error, 'file-unavailable'))
    const render = () => {
      const { label } = reference()
      let missing = false
      let look: Drawn = {}
      if (runtime.active()) {
        const captured = runtime.capture()
        try {
          const result = adapter.resolve?.(reference(), captured.context)
          missing = captured.isCurrent() && Boolean(result?.missing)
          if (result && captured.isCurrent() && !missing) look = drawn(result)
        } catch (error) {
          report(error)
        }
      }
      showLabel(label, look.icon)
      if (look.tint)
        dom.style.setProperty('--_inkkit-wiki-link-tint', look.tint)
      else dom.style.removeProperty('--_inkkit-wiki-link-tint')
      if (missing) {
        dom.dataset.missing = 'true'
        dom.title = runtime.labels.wikiMissing
        dom.setAttribute('aria-description', runtime.labels.wikiMissing)
      } else {
        dom.removeAttribute('data-missing')
        dom.removeAttribute('title')
        dom.removeAttribute('aria-description')
      }
    }
    const open = (event: Event) => {
      event.preventDefault()
      if (!runtime.active()) return
      const captured = runtime.capture()
      try {
        if (captured.isCurrent()) adapter.open(reference(), captured.context)
      } catch (error) {
        report(error)
      }
    }
    dom.addEventListener('click', (event) => {
      if (opensLink(event, runtime.editable())) open(event)
    })
    dom.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') open(event)
    })
    const policy = (event: Event) => {
      const refresh = refreshOf(event)
      if (!refresh || refreshes(refresh, String(current.attrs.target))) render()
    }
    view.dom.addEventListener(mediaPolicyEvent, policy)
    render()
    return {
      dom,
      update(next: ProseNode) {
        if (next.type !== current.type) return false
        current = next
        render()
        return true
      },
      stopEvent(event: Event) {
        return (
          event.type === 'keydown' &&
          ['Enter', ' '].includes((event as KeyboardEvent).key)
        )
      },
      ignoreMutation: () => true,
      destroy() {
        view.dom.removeEventListener(mediaPolicyEvent, policy)
      },
    } satisfies NodeView
  })
}
