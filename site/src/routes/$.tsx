import { createFileRoute, notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { DocsLayout } from 'fumadocs-ui/layouts/notebook'
import { DocsBody, DocsPage } from 'fumadocs-ui/layouts/notebook/page'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import browserCollections from 'collections/browser'
import { Suspense } from 'react'
import {
  PageFooter,
  PageHeader,
  PageTableOfContents,
  PageTableOfContentsPopover,
  fullTitles,
  pageHead,
} from '@withmarfa/docs-kit'
import { slugsToMarkdownPath, source } from '@/lib/source'
import {
  DocsHeader,
  DocsHomeHeader,
  layoutOptions,
  sidebar,
} from '@/components/site'
import { SiteFooter } from '@/components/home'
import { useMDXComponents } from '@/components/mdx'
import { appName, gitConfig, githubUrl, site } from '@/lib/shared'

export const Route = createFileRoute('/$')({
  component: Page,
  loader: async ({ params }) => {
    const splat = params._splat ?? ''
    const data = await serverLoader({
      data: splat === '' ? [] : splat.split('/'),
    })
    await (data.url === '/' ? homeLoader : clientLoader).preload(data.path)
    return data
  },
  head: ({ loaderData }) => pageHead(site, loaderData),
})

const serverLoader = createServerFn({ method: 'GET' })
  .validator((slugs: string[]) => slugs)
  .handler(async ({ data: slugs }) => {
    const page = source.getPage(slugs)
    if (!page) throw notFound()
    return {
      title: page.data.title,
      // The home page's tab title says what InkKit does, not only its name.
      headTitle:
        page.url === '/'
          ? `${appName}: Markdown that stays as written`
          : undefined,
      description: page.data.description ?? '',
      url: page.url,
      path: page.path,
      markdownUrl: slugsToMarkdownPath(page.slugs).url,
      titles: fullTitles(source.getPages()),
      pageTree: await source.serializePageTree(source.getPageTree()),
    }
  })

const clientLoader = browserCollections.docs.createClientLoader({
  component(
    { toc, frontmatter, default: MDX },
    {
      markdownUrl,
      path,
      titles,
      url,
    }: {
      markdownUrl: string
      path: string
      titles: Record<string, string>
      url: string
    },
  ) {
    // The home page opens with its own hero, so it shows no title, lead or contents.
    const home = url === '/'
    const entries = home ? [] : toc
    return (
      <DocsPage
        toc={entries.length > 1 ? entries : []}
        breadcrumb={{ enabled: !home }}
        tableOfContent={{
          enabled: !home,
          component: <PageTableOfContents />,
        }}
        tableOfContentPopover={{
          enabled: entries.length > 1,
          component: <PageTableOfContentsPopover />,
        }}
        footer={{ component: <PageFooter className="mt-12" titles={titles} /> }}
      >
        {home ? null : (
          <PageHeader
            title={frontmatter.title}
            description={frontmatter.description}
            markdownUrl={markdownUrl}
            githubUrl={`${githubUrl}/blob/${gitConfig.branch}/site/content/docs/${path}`}
          />
        )}
        {/* `data-page` lets app.css style one page's generated tables. */}
        <DocsBody data-page={url}>
          <MDX components={useMDXComponents()} />
        </DocsBody>
      </DocsPage>
    )
  },
})

// The landing page has no sidebar and no page chrome: only its own content.
const homeLoader = browserCollections.docs.createClientLoader({
  component({ default: MDX }) {
    return <MDX components={useMDXComponents()} />
  },
})

function Page() {
  const data = useFumadocsLoader(Route.useLoaderData())
  const { path, url, pageTree, markdownUrl, titles } = data
  if (url === '/') {
    return (
      <>
        <DocsHomeHeader />
        <main className="flex-1 px-4 md:px-6">
          <Suspense>{homeLoader.useContent(path, undefined)}</Suspense>
        </main>
        <SiteFooter />
      </>
    )
  }
  return (
    <DocsLayout
      {...layoutOptions()}
      nav={{ ...layoutOptions().nav, mode: 'top' }}
      slots={{ ...layoutOptions().slots, header: DocsHeader, sidebar }}
      tree={pageTree}
      tabs={false}
      sidebar={{ collapsible: false }}
    >
      <Suspense>
        {clientLoader.useContent(path, { markdownUrl, path, titles, url })}
      </Suspense>
    </DocsLayout>
  )
}
