import { createFileRoute } from '@tanstack/react-router'
import { DocsHomeHeader } from '@/components/site'
import { LiveEditor } from '@/components/live-editor'
import { appName } from '@/lib/shared'

export const Route = createFileRoute('/playground')({
  component: Playground,
  head: () => ({
    meta: [
      { title: `Playground | ${appName}` },
      {
        name: 'description',
        content:
          'Try InkKit: edit formatted text and watch the Markdown your app would save.',
      },
    ],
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
