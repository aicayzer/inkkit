import { defineConfig, defineDocs } from 'fumadocs-mdx/config'
import { pageSchema } from 'fumadocs-core/source/schema'
import { z } from 'zod'

export const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: pageSchema.extend({
      job: z.string(),
      kind: z.enum(['concept', 'how-to', 'tutorial', 'reference']),
      sidebar_label: z.string().min(1).optional(),
    }),
    postprocess: { includeProcessedMarkdown: true },
  },
})

export default defineConfig()
