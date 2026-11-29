import defaultMdxComponents from 'fumadocs-ui/mdx'
import type { MDXComponents } from 'mdx/types'
import type { ReactNode } from 'react'
import { Playground } from './playground'

/** An ordered procedure whose steps each open with an `###` heading. */
function Steps({ children }: { children: ReactNode }) {
  return <div className="fd-steps [&_h3]:fd-step">{children}</div>
}

export function useMDXComponents(components?: MDXComponents): MDXComponents {
  return { ...defaultMdxComponents, Steps, Playground, ...components }
}
