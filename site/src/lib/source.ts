import { loader } from 'fumadocs-core/source'
import { docs } from 'collections/server'
import {
  createSourceHelpers,
  sidebarLabelPlugin,
} from '@withmarfa/docs-kit/server'

export const source = loader({
  baseUrl: '/',
  source: docs.toFumadocsSource(),
  plugins: [sidebarLabelPlugin()],
})

export type Page = (typeof source)['$inferPage']

/** A page link as its Markdown copy: `/guides/storage#x` becomes `/guides/storage.md#x`. */
function markdownLink(href: string): string {
  const [path = '', hash] = href.split('#')
  const copy = path === '/' ? '/index.md' : `${path.replace(/\/$/, '')}.md`
  return hash === undefined ? copy : `${copy}#${hash}`
}

/**
 * An agent follows a link in a Markdown copy to another copy, so a page link
 * points at that page's `.md`. The pages' dropped components leave runs of
 * blank lines, which collapse. Code samples stay as written.
 */
function transformText(_page: Page, text: string): string {
  return text
    .split(/(^```[\s\S]*?^```$)/gm)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(
              /\]\((\/[^)\s]*)\)/g,
              (_, href: string) => `](${markdownLink(href)})`,
            )
            .replace(/\n{3,}/g, '\n\n'),
    )
    .join('')
    .trim()
}

export const {
  markdownPathToSlugs,
  findPage,
  slugsToMarkdownPath,
  hasMarkdown,
  getLLMText,
  markdownResponse,
  pageForPath,
  getLlmsFullText,
} = createSourceHelpers(source, { transformText })
