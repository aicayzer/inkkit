import { getDocsKitMDXComponents } from '@withmarfa/docs-kit/mdx'
import type { MDXComponents } from 'mdx/types'
import type { ReactNode } from 'react'
import { Hero } from './hero'
import { Playground } from './playground'

/** An ordered procedure whose steps each open with an `###` heading. */
function Steps({ children }: { children: ReactNode }) {
  return <div className="fd-steps [&_h3]:fd-step">{children}</div>
}

/** A short list of points, drawn as cards side by side on wider screens. */
function Features({ children }: { children: ReactNode }) {
  return (
    <div className="not-prose my-6 [&_ul]:grid [&_ul]:gap-3 sm:[&_ul]:grid-cols-3 [&_li]:rounded-xl [&_li]:border [&_li]:bg-fd-card [&_li]:p-4 [&_li]:text-sm [&_li]:leading-relaxed [&_li]:text-fd-muted-foreground [&_strong]:mb-1 [&_strong]:block [&_strong]:text-base [&_strong]:text-fd-foreground [&_a]:text-fd-foreground [&_a]:underline [&_code]:text-[0.8125rem]">
      {children}
    </div>
  )
}

export function useMDXComponents(components?: MDXComponents): MDXComponents {
  return getDocsKitMDXComponents({
    Steps,
    Playground,
    Hero,
    Features,
    ...components,
  })
}
