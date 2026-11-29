import { createFileRoute } from '@tanstack/react-router'
import { DocsHomeHeader } from '@/components/site'
import { LiveEditor } from '@/components/live-editor'
import { appName, siteUrl } from '@/lib/shared'

const description =
  'Try InkKit: edit formatted text and watch the Markdown your app would save.'

export const Route = createFileRoute('/playground')({
  component: Playground,
  head: () => ({
    meta: [
      { title: `Playground | ${appName}` },
      { name: 'description', content: description },
      { property: 'og:title', content: `Playground | ${appName}` },
      { property: 'og:description', content: description },
      { property: 'og:url', content: `${siteUrl}/playground` },
    ],
    links: [{ rel: 'canonical', href: `${siteUrl}/playground` }],
  }),
})

function Playground() {
  return (
    <div className="flex h-dvh flex-col">
      <DocsHomeHeader />
      <main className="min-h-0 flex-1 md:p-4">
        <div className="h-full overflow-hidden md:rounded-2xl md:border">
          <LiveEditor full />
        </div>
      </main>
    </div>
  )
}
