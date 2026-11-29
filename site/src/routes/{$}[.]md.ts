import { createFileRoute } from '@tanstack/react-router'
import {
  getLLMText,
  markdownPathToSlugs,
  markdownResponse,
  source,
} from '@/lib/source'

export const Route = createFileRoute('/{$}.md')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // `/index.md` is the home page's copy; a bare `/.md` is no page.
        const page = params._splat
          ? source.getPage(markdownPathToSlugs(params._splat.split('/')))
          : undefined
        if (!page)
          return new Response('No such page.\n', {
            status: 404,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        return markdownResponse(await getLLMText(page))
      },
    },
  },
})
