import Link from 'fumadocs-core/link'
import { ArrowRight, Check, Copy } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { LiveEditor } from './live-editor'
import { githubUrl, npmUrl } from '@/lib/shared'

const install = 'npm install -E @withmarfa/inkkit'

function InstallCommand() {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(install)
          .then(() => setCopied(true))
          .catch(() => {})
      }}
      className="group inline-flex h-10 items-center gap-3 rounded-lg border bg-fd-card ps-4 pe-3 font-mono text-[0.8125rem] text-fd-muted-foreground transition-colors hover:text-fd-foreground"
    >
      <span>
        <span className="text-fd-muted-foreground/60">$ </span>
        {install}
      </span>
      {copied ? (
        <Check className="size-3.5" aria-label="Copied" />
      ) : (
        <Copy
          className="size-3.5 opacity-60 group-hover:opacity-100"
          aria-label="Copy"
        />
      )}
    </button>
  )
}

/** The landing page's opening: what InkKit is, and the ways in. */
export function Hero() {
  return (
    <div className="not-prose mx-auto flex max-w-3xl flex-col items-center pt-14 text-center sm:pt-24">
      <h1 className="text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-[4rem]">
        Markdown that stays exactly as written.
      </h1>
      <p className="mt-5 max-w-xl text-[1.0625rem] leading-relaxed text-fd-muted-foreground text-balance sm:text-lg">
        A Markdown editor for the web and for apps with a web view. People edit
        formatted text; your app saves Markdown that changes only where they
        edited.
      </p>
      <Actions className="mt-8" />
    </div>
  )
}

/** Get started and the install command, side by side. */
function Actions({ className }: { className?: string }) {
  return (
    <div
      className={
        'flex flex-wrap items-center justify-center gap-3 ' + (className ?? '')
      }
    >
      <Link
        href="/docs/quickstart"
        className="inline-flex h-10 items-center rounded-lg bg-fd-primary px-5 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90"
      >
        Get started
      </Link>
      <InstallCommand />
    </div>
  )
}

/** The live editor on the landing page, with the way to the full Playground. */
export function Showcase() {
  return (
    <div className="not-prose mx-auto mt-12 max-w-6xl sm:mt-16">
      <LiveEditor />
      <div className="mt-4 flex justify-center">
        <Link
          href="/playground"
          className="group inline-flex h-9 items-center gap-1.5 rounded-lg border px-4 text-sm font-medium text-fd-foreground transition-colors hover:bg-fd-accent"
        >
          Open the Playground
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  )
}

/** Three short points, side by side from `lg`, each a bold title, a line and a link. */
export function Reasons({ children }: { children: ReactNode }) {
  return (
    <div className="not-prose mx-auto mt-16 max-w-6xl sm:mt-24 [&_ul]:grid [&_ul]:gap-10 lg:[&_ul]:grid-cols-3 lg:[&_ul]:gap-8 max-lg:[&_li]:max-w-xl [&_li]:text-[0.9375rem] [&_li]:leading-relaxed [&_li]:text-fd-muted-foreground [&_strong]:mb-2 [&_strong]:block [&_strong]:text-base [&_strong]:font-semibold [&_strong]:text-fd-foreground [&_a]:mt-3 [&_a]:block [&_a]:text-sm [&_a]:font-medium [&_a]:text-fd-foreground [&_a]:after:content-['_→'] [&_code]:text-[0.8125rem]">
      {children}
    </div>
  )
}

/** The page's close: the same way in as the opening, said once more, quietly. */
export function Close() {
  return (
    <div className="not-prose mx-auto mt-20 flex max-w-6xl flex-col items-center text-center sm:mt-28">
      <p className="text-xl font-semibold tracking-[-0.02em] sm:text-2xl">
        Add InkKit to your app.
      </p>
      <Actions className="mt-6" />
    </div>
  )
}

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t sm:mt-28">
      <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-fd-muted-foreground md:px-6">
        <p>
          InkKit is open source under the MIT license, made by{' '}
          <a
            href="https://withmarfa.com"
            className="text-fd-foreground hover:underline"
          >
            WithMarfa
          </a>
          .
        </p>
        <nav aria-label="Elsewhere" className="flex gap-5">
          <a href={githubUrl} className="hover:text-fd-foreground">
            GitHub
          </a>
          <a href={npmUrl} className="hover:text-fd-foreground">
            npm
          </a>
          <a href="/llms.txt" className="hover:text-fd-foreground">
            llms.txt
          </a>
        </nav>
      </div>
    </footer>
  )
}
