import { defineConfig, defineDocs } from 'fumadocs-mdx/config'
import { pageSchema } from 'fumadocs-core/source/schema'
import {
  codeOptions,
  llmsOptions,
  rehypeTableLabels,
} from '@withmarfa/docs-kit/config'
import { z } from 'zod'
import { codeThemes } from './src/lib/code-themes'

// `Hero` and `Showcase` are visuals, so the Markdown copy leaves them out.
// `Reasons` only arranges its list, so the copy keeps the list.
const llms = llmsOptions({ wrappers: ['Reasons'] })

export const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: pageSchema.extend({
      job: z.string(),
      kind: z.enum(['concept', 'how-to', 'tutorial', 'reference']),
      sidebar_label: z.string().min(1).optional(),
    }),
    postprocess: { includeProcessedMarkdown: llms },
  },
})

export default defineConfig({
  mdxOptions: {
    rehypePlugins: (plugins) => [...plugins, rehypeTableLabels],
    // Code in the docs takes the editor's own quiet colors, not GitHub's.
    rehypeCodeOptions: { ...codeOptions(), themes: codeThemes },
  },
})
