import { createFileRoute } from '@tanstack/react-router'
import { findPage, markdownPathToSlugs, markdownResponse } from '@/lib/source'

// A missing page answers a plain 404: the router's `notFound()` from a server handler answers 200 with a JSON body.
export const Route = createFileRoute('/{$}.md')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const page = findPage(
          markdownPathToSlugs(params._splat?.split('/') ?? []),
        )
        if (!page)
          return new Response('No such page.\n', {
            status: 404,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        return markdownResponse(page)
      },
    },
  },
})
