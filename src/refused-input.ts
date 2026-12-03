import { ReplaceAroundStep, ReplaceStep } from '@milkdown/kit/prose/transform'
import type { Transaction } from '@milkdown/kit/prose/state'
import type { ClipboardInput, RefusedInput } from './types'

export function refusedInput(
  tr: Transaction,
  importing: Pick<ClipboardInput, 'text' | 'markdown'> | undefined,
): RefusedInput | undefined {
  let inserted = ''
  for (const step of tr.steps)
    if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep)
      inserted += step.slice.content.textBetween(
        0,
        step.slice.content.size,
        '\n\n',
      )
  const text = importing?.text || inserted
  if (!text) return undefined
  return importing?.markdown ? { text, markdown: importing.markdown } : { text }
}
