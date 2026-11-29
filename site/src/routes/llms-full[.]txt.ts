import { createFileRoute } from '@tanstack/react-router'
import { getLlmsFullText } from '@/lib/source'

export const Route = createFileRoute('/llms-full.txt')({
  server: {
    handlers: {
      GET: async () =>
        new Response(await getLlmsFullText(), {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        }),
    },
  },
})
