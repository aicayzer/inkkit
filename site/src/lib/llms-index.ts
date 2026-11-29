import { createIndexBuilders } from '@withmarfa/docs-kit/server'
import { source, hasMarkdown, slugsToMarkdownPath } from './source'
import { siteUrl } from './shared'

const index = createIndexBuilders({
  source,
  siteUrl,
  slugsToMarkdownPath,
  hasMarkdown,
})

export const buildLlmsTxt = () =>
  index.llmsTxt([
    '# InkKit',
    '',
    '> A Markdown editor for web pages and for apps that host a web view. People edit formatted text, and your app saves the Markdown exactly as it was written. npm: `@withmarfa/inkkit`.',
    '',
    `Each page below links to its Markdown copy, and the same address without \`.md\` is the HTML. A request for a page's address with \`Accept: text/markdown\` gets the Markdown copy too. \`${siteUrl}/llms-full.txt\` holds every page in one file.`,
    '',
  ])
