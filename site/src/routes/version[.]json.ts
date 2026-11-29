import { createFileRoute } from '@tanstack/react-router'

// The commit the live site was built from, so a deploy can prove it took.
export const Route = createFileRoute('/version.json')({
  server: {
    handlers: {
      GET: () =>
        new Response(
          JSON.stringify({
            commit: __BUILD_COMMIT__,
            built_at: __BUILD_TIME__,
          }),
          {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          },
        ),
    },
  },
})
