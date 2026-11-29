import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router'
import { RootProvider } from 'fumadocs-ui/provider/tanstack'
import {
  Analytics,
  PointerFocus,
  SearchDialog,
  translations,
} from '@withmarfa/docs-kit'
import appCss from '@/styles/app.css?url'
import { appName } from '@/lib/shared'

const siteDescription =
  'A Markdown editor for web pages and for apps that host a web view. People edit formatted text, and your app saves the Markdown exactly as it was written.'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: appName },
      { name: 'description', content: siteDescription },
      // The share card every page has. A page route replaces the title,
      // description and address with its own.
      { property: 'og:site_name', content: appName },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: appName },
      { property: 'og:description', content: siteDescription },
    ],
    links: [
      { rel: 'icon', href: '/favicon.png', type: 'image/png' },
      { rel: 'stylesheet', href: appCss },
    ],
  }),
  component: () => (
    <html suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="flex min-h-screen flex-col">
        <RootProvider
          i18n={{ translations }}
          search={{
            SearchDialog,
            links: [
              ['Quickstart', '/docs/quickstart'],
              ['Load and save', '/docs/load-and-save'],
              ['Embed in a web view', '/docs/web-view'],
              ['Editor API', '/reference/editor'],
              ['Errors', '/reference/errors'],
            ],
          }}
        >
          <Outlet />
        </RootProvider>
        <Scripts />
        <Analytics site="inkkit" posthogKey={__POSTHOG_KEY__} />
        <PointerFocus />
      </body>
    </html>
  ),
})
