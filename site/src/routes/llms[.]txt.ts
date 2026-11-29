import { createFileRoute } from '@tanstack/react-router'
import { buildLlmsTxt } from '@/lib/llms-index'

export const Route = createFileRoute('/llms.txt')({
  server: {
    handlers: {
      GET: async () =>
        new Response(buildLlmsTxt(), {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        }),
    },
  },
})
