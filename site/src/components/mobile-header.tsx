import { SidebarTrigger } from 'fumadocs-ui/layouts/docs/slots/sidebar'
import { SearchTrigger } from 'fumadocs-ui/layouts/shared/slots/search-trigger'
import { appName } from '@/lib/shared'

/**
 * The phone header: the name, then search and one menu button. The menu opens
 * the navigation from the right, beside the button that opens it.
 */
export function MobileHeader() {
  return (
    <header
      id="nd-subnav"
      className="sticky top-(--fd-docs-row-1) z-30 flex h-(--fd-header-height) items-center border-b bg-fd-background/80 ps-4 pe-2 backdrop-blur-sm [grid-area:header] md:hidden max-md:layout:[--fd-header-height:--spacing(14)]"
    >
      <a href="/" className="flex-1 font-semibold">
        {appName}
      </a>
      <SearchTrigger hideIfDisabled className="p-2" />
      <SidebarTrigger
        aria-label="Open the menu"
        className="inline-flex size-9 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-accent-foreground"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </SidebarTrigger>
    </header>
  )
}
