import { keyToFrame } from './key-timing'
import { expect, test } from '@playwright/test'

// The folded run guards only against growth worse than quadratic, because folding every section makes ProseMirror's decoration scan quadratic (see the bound below). It measures a note a quarter the size of the others, because a hosted WebKit runner would otherwise take minutes on the larger one; the ratio between its sizes is the same.
for (const mode of ['plain', 'display', 'folded'] as const) {
  const display = mode !== 'plain'
  const folded = mode === 'folded'
  const [small, large] = folded ? [500, 2000] : [1000, 4000]
  const target = folded ? 'Paragraph 251' : 'Paragraph 501'
  const title = folded
    ? 'long-note editing with every section folded stays no worse than quadratic'
    : `long-note editing avoids quadratic interactive work${display ? ' with display options on' : ''}`
  test(title, async ({ page }) => {
    test.setTimeout(90_000)
    const samples: Record<number, Record<string, number>[]> = {}
    for (let run = 0; run < 3; run++) {
      for (const size of [small, large]) {
        await page.goto(
          '/?fixture=everyday&configuration=minimal&observe=false',
        )
        await page.waitForFunction(() => window.inkkitPlayground?.observe)
        const result = await page.evaluate(
          async ({ size, display, folded, target }) => {
            const api = window.inkkitPlayground
            const text =
              Array.from({ length: size }, (_, i) =>
                i % (folded ? 5 : 100) === 0
                  ? `## Heading ${i}`
                  : display && i % 500 === 50
                    ? '```js\nconst a = 1\nconst b = 2\nconst c = 3\n```'
                    : `Paragraph ${i} alpha with text to edit.`,
              ).join('\n\n') + '\n'
            await api.replaceDocument(text, 'md', 'scaling')
            if (display)
              await api.operation('display', {
                preferences: { foldHeadings: true, codeLineNumbers: true },
              })
            if (folded)
              for (const button of document.querySelectorAll<HTMLElement>(
                '[data-inkkit-heading-toggle]',
              ))
                button.click()
            const result: Record<string, number> = {}
            const timed = async (name: string, action: () => unknown) => {
              const start = performance.now()
              await action()
              result[name] = performance.now() - start
            }
            // A section a find opens has not been seen until the browser paints it, and no edit changes it before then.
            const painted = () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => resolve()),
                ),
              )
            await api.operation('find', { text: target })
            await api.operation('find', { text: '' })
            await painted()
            await timed('typing', () =>
              api.operation('insertText', { text: 'x' }),
            )
            await api.operation('undo', {})
            await api.operation('find', { text: 'alpha' })
            await painted()
            await timed('findTyping', () =>
              api.operation('insertText', { text: 'x' }),
            )
            await api.operation('undo', {})
            await api.operation('find', { text: '' })
            const snapshot = (await api.operation('textSnapshot', {})) as {
              snapshotId: string
              text: string
            }
            await timed('selectAll', () =>
              api.operation('selectTextRange', {
                range: {
                  snapshotId: snapshot.snapshotId,
                  from: 0,
                  to: snapshot.text.length,
                },
                options: { focus: false },
              }),
            )
            await api.operation('editingMode', { mode: 'source' })
            const input =
              document.querySelector<HTMLTextAreaElement>('.inkkit-plain')!
            input.setSelectionRange(
              input.value.indexOf(target),
              input.value.indexOf(target),
            )
            const sourceKey = (text: string) => {
              input.dispatchEvent(
                new InputEvent('beforeinput', {
                  inputType: 'insertText',
                  data: text,
                  bubbles: true,
                }),
              )
              input.setRangeText(
                text,
                input.selectionStart,
                input.selectionEnd,
                'end',
              )
              input.dispatchEvent(
                new InputEvent('input', {
                  inputType: 'insertText',
                  data: text,
                  bubbles: true,
                }),
              )
            }
            sourceKey('x')
            await timed('headings', () => api.operation('headings', {}))
            sourceKey('y')
            await timed('sourceToFormatted', () =>
              api.operation('editingMode', { mode: 'formatted' }),
            )
            return result
          },
          { size, display, folded, target },
        )
        await page.locator('.inkkit-root .ProseMirror.editor').focus()
        const beforeEnter = await page.evaluate(
          () => window.inkkitPlayground.observe().snapshot!.text,
        )
        result.enter = await keyToFrame(page, 'Enter')
        expect(
          await page.evaluate(
            () => window.inkkitPlayground.observe().snapshot!.text,
          ),
        ).not.toBe(beforeEnter)
        ;(samples[size] ??= []).push(result)
      }
    }
    const median = (size: number, name: string) =>
      samples[size]!.map((sample) => sample[name]!).sort((a, b) => a - b)[1]!
    if (process.env.INKKIT_SCALING_REPORT)
      console.log(
        `${mode} ${test.info().project.name} ${JSON.stringify(
          Object.fromEntries(
            [small, large].map((size) => [
              size,
              Object.fromEntries(
                Object.keys(samples[size]![0]!).map((name) => [
                  name,
                  Math.round(median(size, name) * 10) / 10,
                ]),
              ),
            ]),
          ),
        )}`,
      )
    // With every block hidden ProseMirror looks at each top-level decoration on every update, so cost grows with the square of the note; 4 times the size costs about 16 times, which the folded run's bound of 32 passes, so it guards only against worse growth.
    // Four times the document may cost linearly more.
    const factor = folded ? 32 : 8
    // The small timer allowance absorbs timer granularity and shared-runner noise; quadratic paths exceed the budget.
    for (const name of [
      'typing',
      'enter',
      'findTyping',
      'headings',
      'sourceToFormatted',
    ])
      expect(
        median(large, name),
        `${name}: ${JSON.stringify(samples)}`,
      ).toBeLessThan(median(small, name) * factor + 10)
    // A wider allowance on shared WebKit hosts, for DOM geometry work.
    expect(median(large, 'selectAll')).toBeLessThan(
      median(small, 'selectAll') * factor + 20,
    )
  })
}
