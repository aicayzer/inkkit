import { getDocsKitMDXComponents } from '@withmarfa/docs-kit/mdx'
import type { MDXComponents } from 'mdx/types'
import { Close, Hero, Reasons, Showcase } from './home'

export function useMDXComponents(components?: MDXComponents): MDXComponents {
  return getDocsKitMDXComponents({
    Hero,
    Showcase,
    Reasons,
    Close,
    ...components,
  })
}
