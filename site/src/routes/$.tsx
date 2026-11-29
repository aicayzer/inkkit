import { createFileRoute, notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from 'fumadocs-ui/layouts/docs/page'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import browserCollections from 'collections/browser'
import { Suspense } from 'react'
import { markdownUrl, source } from '@/lib/source'
import { baseOptions } from '@/lib/layout'
import { useMDXComponents } from '@/components/mdx'
import { appName, siteUrl } from '@/lib/shared'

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
  head: ({ loaderData }) => {
    if (!loaderData) return {}
    const title =
      loaderData.url === '/'
        ? `${appName}: Markdown that stays as written`
        : `${loaderData.title} | ${appName}`
    return {
      meta: [
        { title },
        { name: 'description', content: loaderData.description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: loaderData.description },
      ],
      links: [
        {
          rel: 'canonical',
          href: `${siteUrl}${loaderData.url === '/' ? '' : loaderData.url}`,
        },
        {
          rel: 'alternate',
          type: 'text/markdown',
          href: loaderData.markdownUrl,
        },
      ],
    }
  },
})

const serverLoader = createServerFn({ method: 'GET' })
  .validator((slugs: string[]) => slugs)
  .handler(async ({ data: slugs }) => {
    const page = source.getPage(slugs)
    if (!page) throw notFound()
    return {
      title: page.data.title,
      description: page.data.description ?? '',
      url: page.url,
      path: page.path,
      markdownUrl: markdownUrl(page),
      pageTree: await source.serializePageTree(source.getPageTree()),
    }
  })

const clientLoader = browserCollections.docs.createClientLoader({
  component({ toc, frontmatter, default: MDX }, { path }: { path: string }) {
    // The home page opens with its own hero, so it shows no title, lead or contents.
    const home = path === 'index.mdx'
    return (
      <DocsPage
        toc={home || toc.length < 2 ? [] : toc}
        breadcrumb={{ enabled: !home }}
      >
        {home ? null : (
          <>
            <DocsTitle>{frontmatter.title}</DocsTitle>
            <DocsDescription>{frontmatter.description}</DocsDescription>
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
  const { path, pageTree } = useFumadocsLoader(Route.useLoaderData())
  return (
    <DocsLayout {...baseOptions()} tree={pageTree}>
      <Suspense>{clientLoader.useContent(path, { path })}</Suspense>
    </DocsLayout>
  )
}
