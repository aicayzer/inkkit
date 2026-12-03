import { keyToFrame } from '../../test/browser/key-timing'
import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'

const output = process.env.INKKIT_MEASURE ?? '_local/measure'
const runs = Number(process.env.INKKIT_MEASURE_RUNS ?? 5)
test.setTimeout(10 * 60_000)

test('typing with every section folded but one', async ({
  page,
  browserName,
}) => {
  const samples: Record<string, number[]> = {}
  for (const folded of [true, false])
    for (const size of [1000, 4000])
      for (let run = 0; run < runs; run++) {
        await page.goto(
          '/?fixture=everyday&configuration=minimal&observe=false',
        )
        await page.waitForFunction(() => window.inkkitPlayground?.observe)
        const hidden = await page.evaluate(
          async ({ size, folded }) => {
            const api = window.inkkitPlayground
            const text =
              Array.from({ length: size }, (_, i) =>
                i % 5 === 0
                  ? `## Heading ${i}`
                  : `Paragraph ${i} alpha with text to edit.`,
              ).join('\n\n') + '\n'
            await api.replaceDocument(text, 'md', 'folded')
            await api.operation('display', {
              preferences: { foldHeadings: true },
            })
            if (folded)
              for (const button of document.querySelectorAll<HTMLElement>(
                '[data-inkkit-heading-toggle]',
              ))
                button.click()
            await api.operation('find', { text: 'Paragraph 251' })
            await api.operation('find', { text: '' })
            await new Promise((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve(null)),
              ),
            )
            return document.querySelectorAll('.inkkit-folded-content').length
          },
          { size, folded },
        )
        const key = `${folded ? 'folded' : 'open'} ${size}`
        if (folded && run === 0)
          (samples[`${key} hidden blocks`] ??= []).push(hidden)
        const typed = await page.evaluate(async () => {
          const api = window.inkkitPlayground
          const start = performance.now()
          await api.operation('insertText', { text: 'x' })
          return performance.now() - start
        })
        ;(samples[`${key} insertText`] ??= []).push(typed)
        await page.evaluate(() => window.inkkitPlayground.operation('undo', {}))
        await page.locator('.inkkit-root .ProseMirror.editor').focus()
        const beforeKey = await page.evaluate(
          () => window.inkkitPlayground.observe().snapshot!.text,
        )
        const keyed = await keyToFrame(page, 'x')
        expect(
          await page.evaluate(
            () => window.inkkitPlayground.observe().snapshot!.text,
          ),
        ).not.toBe(beforeKey)
        ;(samples[`${key} key`] ??= []).push(keyed)
      }
  const medians = Object.fromEntries(
    Object.entries(samples).map(([name, values]) => [
      name,
      [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)],
    ]),
  )
  mkdirSync(output, { recursive: true })
  writeFileSync(
    `${output}/folded-typing-${browserName}.json`,
    JSON.stringify({ samples, medians }, null, 2),
  )
  console.info(JSON.stringify(medians))
})
