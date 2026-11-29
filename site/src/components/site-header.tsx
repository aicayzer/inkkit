import Link from 'fumadocs-core/link'
import { useRouterState } from '@tanstack/react-router'
import {
  GitHubIcon,
  IconLink,
  NpmIcon,
  SearchButton,
  ThemeSwitch,
  iconButton,
} from '@withmarfa/docs-kit'
import { Menu, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { githubUrl, npmUrl } from '@/lib/shared'

export const sections = [
  { label: 'Docs', href: '/docs', prefix: '/docs' },
  { label: 'Playground', href: '/playground', prefix: '/playground' },
  { label: 'Reference', href: '/reference/editor', prefix: '/reference' },
] as const

function usePathname() {
  return useRouterState({ select: (state) => state.location.pathname })
}

function isIn(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/** The mark and name, with who makes it beside them. */
export function Wordmark() {
  return (
    <Link href="/" className="flex items-center gap-2 rounded-md">
      <img src="/mark-light.png" alt="" className="size-5 dark:hidden" />
      <img src="/mark-dark.png" alt="" className="hidden size-5 dark:block" />
      <span className="text-[0.9375rem] font-semibold tracking-[-0.01em] text-fd-foreground">
        InkKit
      </span>
      <span className="text-[0.8125rem] text-fd-muted-foreground max-sm:hidden">
        by WithMarfa
      </span>
    </Link>
  )
}

function SectionLinks() {
  const pathname = usePathname()
  return (
    <nav aria-label="Sections" className="flex items-center gap-1">
      {sections.map((section) => (
        <Link
          key={section.label}
          href={section.href}
          data-active={isIn(pathname, section.prefix)}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground data-[active=true]:text-fd-foreground"
        >
          {section.label}
        </Link>
      ))}
    </nav>
  )
}

/** The phone menu: the sections, then the links out. */
function PhoneMenu({ extra }: { extra?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  useEffect(() => setOpen(false), [pathname])
  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label={open ? 'Close the menu' : 'Open the menu'}
        aria-expanded={open}
        className={iconButton}
        onClick={() => setOpen(!open)}
      >
        {open ? <X strokeWidth={1.75} /> : <Menu strokeWidth={1.75} />}
      </button>
      {open ? (
        <div className="fixed inset-x-0 top-14 bottom-0 z-40 overflow-y-auto bg-fd-background px-4 pt-4 pb-10">
          <nav aria-label="Sections" className="flex flex-col">
            {sections.map((section) => (
              <Link
                key={section.label}
                href={section.href}
                data-active={isIn(pathname, section.prefix)}
                className="border-b py-3.5 text-lg font-medium text-fd-muted-foreground data-[active=true]:text-fd-foreground"
              >
                {section.label}
              </Link>
            ))}
          </nav>
          {extra}
          <div className="mt-6 flex items-center gap-1">
            <IconLink label="GitHub" href={githubUrl}>
              <GitHubIcon />
            </IconLink>
            <IconLink label="npm" href={npmUrl}>
              <NpmIcon />
            </IconLink>
            <ThemeSwitch />
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** The bar at the top of every page outside the docs layout. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-fd-background/80 backdrop-blur-md">
      <div className="relative mx-auto flex h-14 max-w-[90rem] items-center gap-2 px-4 md:px-6">
        <Wordmark />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-md:hidden">
          <SectionLinks />
        </div>
        <div className="ms-auto -me-1.5 flex items-center gap-1">
          <IconLink label="GitHub" href={githubUrl} className="max-md:hidden">
            <GitHubIcon />
          </IconLink>
          <IconLink label="npm" href={npmUrl} className="max-md:hidden">
            <NpmIcon />
          </IconLink>
          <ThemeSwitch className="max-md:hidden" />
          <SearchButton />
          <PhoneMenu />
        </div>
      </div>
    </header>
  )
}
