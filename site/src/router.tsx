import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { DocsError, NotFound } from '@withmarfa/docs-kit'
import { routeTree } from './routeTree.gen'
import { DocsHomeHeader, layoutOptions } from '@/components/site'

export function getRouter() {
  return createTanStackRouter({
    routeTree,
    defaultPreload: 'intent',
    scrollRestoration: true,
    defaultNotFoundComponent: () => (
      <NotFound
        layout={layoutOptions()}
        header={DocsHomeHeader}
        message="There's no page at this address. It may have moved, so start from the home page or the Quickstart."
        secondaryHref="/docs/quickstart"
        secondaryLabel="Read the Quickstart"
      />
    ),
    // A thrown error otherwise reaches the router's own component, which
    // renders the message verbatim on a public page.
    defaultErrorComponent: (props) => (
      <DocsError {...props} layout={layoutOptions()} header={DocsHomeHeader} />
    ),
  })
}
