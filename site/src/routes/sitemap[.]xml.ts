import { createFileRoute } from '@tanstack/react-router'
import { sitemapXml } from '@withmarfa/docs-kit/server'
import { source } from '@/lib/source'
import { siteUrl } from '@/lib/shared'

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: async () =>
        new Response(
          sitemapXml(siteUrl, [
            ...source.getPages().map((page) => page.url),
            '/playground',
          ]),
          { headers: { 'content-type': 'application/xml; charset=utf-8' } },
        ),
    },
  },
})
