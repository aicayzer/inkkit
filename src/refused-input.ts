import { ReplaceAroundStep, ReplaceStep } from '@milkdown/kit/prose/transform'
import type { Transaction } from '@milkdown/kit/prose/state'
import { pasteInputKey, type PasteInput } from './paste'
import type { RefusedInput } from './types'

/** What a refused transaction would have added, or nothing when it only moved text the document already holds. */
export function refusedInput(
  tr: Transaction,
  moving: boolean,
): RefusedInput | undefined {
  if (moving) return undefined
  const imported = tr.getMeta(pasteInputKey) as PasteInput | undefined
  let inserted = ''
  for (const step of tr.steps)
    if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep)
      inserted += step.slice.content.textBetween(
        0,
        step.slice.content.size,
        '\n\n',
      )
  const text = imported?.text || inserted
  if (!text) return undefined
  return imported?.markdown ? { text, markdown: imported.markdown } : { text }
}
