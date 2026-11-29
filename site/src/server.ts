import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { env } from 'cloudflare:workers'
import { createWorkerHandler } from '@withmarfa/docs-kit/server'
import { markdownResponse, pageForPath } from '@/lib/source'

export default createServerEntry({
  fetch(request, opts) {
    return createWorkerHandler({
      assets: env.ASSETS,
      app: async (forwarded) => handler.fetch(forwarded, opts),
      pages: { pageForPath, markdownResponse },
    })(request)
  },
})
