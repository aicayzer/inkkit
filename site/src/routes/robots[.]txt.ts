import { createFileRoute } from '@tanstack/react-router'
import { robotsTxt } from '@withmarfa/docs-kit/server'
import { siteUrl } from '@/lib/shared'

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: async () =>
        new Response(robotsTxt(siteUrl), {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        }),
    },
  },
})
