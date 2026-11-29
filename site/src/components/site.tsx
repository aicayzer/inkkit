import {
  GitHubIcon,
  NpmIcon,
  baseOptions,
  createDocsHeaders,
  createSections,
  type HeaderLink,
} from '@withmarfa/docs-kit'
import { appName, githubUrl, npmUrl } from '@/lib/shared'

export const SECTIONS = createSections([
  { label: 'Docs', href: '/docs', prefix: '/docs' },
  { label: 'Playground', href: '/playground', prefix: '/playground' },
  { label: 'Reference', href: '/reference/editor', prefix: '/reference' },
])

const links: HeaderLink[] = [
  { label: 'GitHub', href: githubUrl, icon: <GitHubIcon /> },
  { label: 'npm', href: npmUrl, icon: <NpmIcon /> },
]

/** InkKit's mark, drawn for the light or dark appearance. */
function Mark() {
  return (
    <>
      <img src="/mark-light.png" alt="" className="size-5 dark:hidden" />
      <img src="/mark-dark.png" alt="" className="hidden size-5 dark:block" />
    </>
  )
}

export const { DocsHeader, DocsHomeHeader, sidebar } = createDocsHeaders({
  title: appName,
  logo: <Mark />,
  byline: 'by WithMarfa',
  sections: SECTIONS,
  links,
})

// The GitHub link is the first of `links`, so the layout is given only the npm one.
export const layoutOptions = () =>
  baseOptions({ title: appName, githubUrl, links: links.slice(1) })
