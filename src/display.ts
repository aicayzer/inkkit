import { $ctx } from '@milkdown/kit/utils'

export interface DisplayState {
  foldHeadings: boolean
  codeLineNumbers: boolean
  frontMatter: FrontMatterDisplay
}

export type FrontMatterDisplay = 'source' | 'properties'

export const displayCtx = $ctx<() => DisplayState, 'inkkitDisplay'>(
  () => ({
    foldHeadings: false,
    codeLineNumbers: false,
    frontMatter: 'source',
  }),
  'inkkitDisplay',
)
