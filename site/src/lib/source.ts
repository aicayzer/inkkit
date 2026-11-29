import { loader, type LoaderPlugin } from 'fumadocs-core/source'
import { docs } from 'collections/server'

/** A page's `sidebar_label`, a shorter name for the sidebar only, in place of a title that wraps. */
const sidebarLabels: LoaderPlugin = {
  name: 'inkkit:sidebar-label',
  transformPageTree: {
    file(node, filePath) {
      const file = filePath ? this.storage.read(filePath) : undefined
      if (file?.format !== 'page') return node
      const label = (file.data as { sidebar_label?: unknown }).sidebar_label
      if (typeof label === 'string' && label !== '') node.name = label
      return node
    },
  },
}

export const source = loader({
  baseUrl: '/',
  source: docs.toFumadocsSource(),
  plugins: [sidebarLabels],
})

export type Page = (typeof source)['$inferPage']

/** `/quickstart.md` → `['quickstart']`, and `/index.md` → the home page. */
export function markdownPathToSlugs(segments: string[]): string[] {
  if (segments.length === 0) return []
  const out = [...segments]
  out[out.length - 1] = out[out.length - 1]!.replace(/\.md$/, '')
  if (out.length === 1 && out[0] === 'index') out.pop()
  return out
}

export function markdownUrl(page: Page): string {
  return page.slugs.length === 0 ? '/index.md' : `/${page.slugs.join('/')}.md`
}

/** A page link as its Markdown copy: `/guides/storage#x` → `/guides/storage.md#x`. */
function markdownLink(href: string): string {
  const [path, hash] = href.split('#') as [string, string | undefined]
  const copy = path === '/' ? '/index.md' : `${path.replace(/\/$/, '')}.md`
  return hash === undefined ? copy : `${copy}#${hash}`
}

/**
 * A page as Markdown, which is what an agent reads: its title, lead and body,
 * without the site's components or heading anchors, and with links to the
 * other pages' Markdown copies.
 */
export async function getLLMText(page: Page): Promise<string> {
  const body = (await page.data.getText('processed'))
    // A component's children come indented; its Markdown stands on its own.
    .replace(
      /^<(Steps|Features)>\n([\s\S]*?)^<\/\1>$/gm,
      (_, _name: string, inner: string) => inner.replace(/^ {2}/gm, ''),
    )
    .replace(/^\s*<(Playground|Hero)\s*\/>\s*$/gm, '')
    .replace(/ \[#[^\]]+\]$/gm, '')
    .replace(
      /\]\((\/[^)\s]*)\)/g,
      (_, href: string) => `](${markdownLink(href)})`,
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const lead = page.data.description ? `${page.data.description}\n\n` : ''
  return `# ${page.data.title} (${page.url})\n\n${lead}${body}\n`
}

export function markdownResponse(text: string): Response {
  return new Response(text, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  })
}

/** The pages in sidebar order. */
export function orderedPages(): Page[] {
  const urls: string[] = []
  const walk = (
    nodes: { type: string; url?: string; children?: unknown[] }[],
  ) => {
    for (const node of nodes) {
      if (node.type === 'page' && node.url) urls.push(node.url)
      if (node.children) walk(node.children as never)
    }
  }
  walk(source.getPageTree().children as never)
  return urls.flatMap((url) =>
    source.getPages().filter((page) => page.url === url),
  )
}

export function llmsTxt(): string {
  const lines = [
    '# InkKit',
    '',
    '> A Markdown editor for web pages and for apps that host a web view. People edit formatted text, and your app saves the Markdown exactly as it was written. npm: `@withmarfa/inkkit`. Each page below is a Markdown copy.',
    '',
  ]
  for (const page of orderedPages())
    lines.push(
      `- [${page.data.title}](${markdownUrl(page)}): ${page.data.description ?? ''}`,
    )
  return lines.join('\n') + '\n'
}

export async function llmsFullTxt(): Promise<string> {
  const pages = await Promise.all(orderedPages().map(getLLMText))
  return pages.join('\n\n')
}
