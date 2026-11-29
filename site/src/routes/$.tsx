import { createFileRoute, notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { DocsLayout } from 'fumadocs-ui/layouts/notebook'
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from 'fumadocs-ui/layouts/notebook/page'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import browserCollections from 'collections/browser'
import { Suspense } from 'react'
import {
  PageActions,
  PageFooter,
  PageTableOfContents,
  PageTableOfContentsPopover,
  cn,
  fullTitles,
  pageHead,
} from '@withmarfa/docs-kit'
import { slugsToMarkdownPath, source } from '@/lib/source'
import { DocsHeader, layoutOptions } from '@/components/site'
import { useMDXComponents } from '@/components/mdx'
import { appName, gitConfig, githubUrl, site } from '@/lib/shared'

// The page title and lead at the website's sizes, a step down on phones.
const titleClass =
  'text-[1.375rem] leading-tight tracking-[-0.01em] sm:text-[1.625rem]'
const descriptionClass = 'mb-6 text-[0.9375rem] leading-relaxed sm:text-base'

export const Route = createFileRoute('/$')({
  component: Page,
  loader: async ({ params }) => {
    const splat = params._splat ?? ''
    const data = await serverLoader({
      data: splat === '' ? [] : splat.split('/'),
    })
    await clientLoader.preload(data.path)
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
          <>
            <div className="flex flex-row flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <DocsTitle
                className={cn(titleClass, 'min-w-[min(100%,12rem)] flex-1')}
              >
                {frontmatter.title}
              </DocsTitle>
              <div className="flex shrink-0 flex-row items-center gap-2">
                <PageActions
                  markdownUrl={markdownUrl}
                  githubUrl={`${githubUrl}/blob/${gitConfig.branch}/site/content/docs/${path}`}
                />
              </div>
            </div>
            <DocsDescription className={descriptionClass}>
              {frontmatter.description}
            </DocsDescription>
          </>
        )}
        <DocsBody>
          <MDX components={useMDXComponents()} />
        </DocsBody>
      </DocsPage>
    )
  },
})

function Page() {
  const data = useFumadocsLoader(Route.useLoaderData())
  const { path, url, pageTree, markdownUrl, titles } = data
  return (
    <DocsLayout
      {...layoutOptions()}
      nav={{ ...layoutOptions().nav, mode: 'top' }}
      slots={{ ...layoutOptions().slots, header: DocsHeader }}
      tree={pageTree}
      tabMode="navbar"
      sidebar={{ collapsible: false }}
    >
      <Suspense>
        {clientLoader.useContent(path, { markdownUrl, path, titles, url })}
      </Suspense>
    </DocsLayout>
  )
}
