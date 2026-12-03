import type { Ctx } from '@milkdown/kit/ctx'
import { $ctx } from '@milkdown/kit/utils'
import type { RichTextBehaviour } from './formats/types'

export interface FormatInput {
  markdownInput(): boolean
  richText(): RichTextBehaviour | undefined
}

const markdown: FormatInput = {
  markdownInput: () => true,
  richText: () => undefined,
}

export const formatInputCtx = $ctx<FormatInput, 'inkkitFormatInput'>(
  markdown,
  'inkkitFormatInput',
)

export function formatInput(ctx: Ctx): FormatInput {
  return ctx.isInjected(formatInputCtx.key)
    ? ctx.get(formatInputCtx.key)
    : markdown
}
