import { test, expect, observe, operation } from './fixtures'
import type { Page } from '@playwright/test'
import { generateParagraphs } from '../../playground/generate'

async function load(page: Page, text: string) {
  await page.evaluate(
    (text) => window.inkkitPlayground.replaceDocument(text, 'md', 'long'),
    text,
  )
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve)),
      ),
  )
}

async function caret(page: Page, label: string, at: 'after' | 'start' | 'end') {
  await page.evaluate(
    async ([label, at]) => {
      const paragraph = [...document.querySelectorAll('.ProseMirror > p')].find(
        (p) => p.textContent!.startsWith(label!),
      )
      if (!paragraph) throw Error(`No paragraph starts with ${label}`)
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
      const texts: Text[] = []
      while (walker.nextNode()) texts.push(walker.currentNode as Text)
      const range = document.createRange()
      if (at === 'after') range.setStart(texts[0]!, label!.length)
      else if (at === 'start') range.setStart(texts[0]!, 0)
      else range.setStart(texts.at(-1)!, texts.at(-1)!.length)
      range.collapse(true)
      ;(paragraph.closest('[contenteditable="true"]') as HTMLElement).focus()
      const selection = window.getSelection()!
      const changed = new Promise<void>((resolve) =>
        document.addEventListener(
          'selectionchange',
          () => queueMicrotask(resolve),
          { once: true },
        ),
      )
      selection.removeAllRanges()
      selection.addRange(range)
      // The editor reads the caret from a selectionchange task.
      await changed
    },
    [label, at] as const,
  )
}

async function timed(page: Page, key: string): Promise<number> {
  await page.evaluate(() => {
    const probe = window as unknown as { keyToFrame?: Promise<number> }
    probe.keyToFrame = new Promise((resolve) =>
      document.addEventListener(
        'keydown',
        () => {
          const start = performance.now()
          requestAnimationFrame(() =>
            setTimeout(() => resolve(performance.now() - start)),
          )
        },
        { capture: true, once: true },
      ),
    )
  })
  await page.keyboard.press(key)
  return page.evaluate(
    () => (window as unknown as { keyToFrame: Promise<number> }).keyToFrame,
  )
}

function paste(page: Page, text: string): Promise<void> {
  return page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    )
  }, text)
}

function timedPaste(page: Page, text: string): Promise<number> {
  return page.evaluate(async (text) => {
    const start = performance.now()
    await window.inkkitPlayground.operation('paste', { input: { text } })
    await new Promise((resolve) =>
      requestAnimationFrame(() => setTimeout(resolve)),
    )
    return performance.now() - start
  }, text)
}

const pasted = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `Pasted paragraph ${i + 1} with __some__ words.`,
  ).join('\n\n')

test('Enter, Backspace, Delete and paste in a 5,000-paragraph note save exactly @preservation', async ({
  page,
  openFixture,
}) => {
  test.setTimeout(120_000)
  await openFixture()
  const source = generateParagraphs(5000)
  await load(page, source)
  await caret(page, 'Paragraph 2500', 'after')
  await page.keyboard.press('Enter')
  await caret(page, 'Paragraph 2700:', 'end')
  await page.keyboard.press('Enter')
  await page.keyboard.type('New')
  await caret(page, 'Paragraph 2900:', 'start')
  await page.keyboard.press('Backspace')
  await caret(page, 'Paragraph 3110:', 'end')
  await page.keyboard.press('Delete')
  await caret(page, 'Paragraph 3300:', 'end')
  await paste(page, pasted(3))
  await caret(page, 'Paragraph 4000:', 'after')
  await page.keyboard.type(' typed')
  const lines = source.trimEnd().split('\n\n')
  const at = (n: number) =>
    lines.findIndex((line) => line.startsWith(`Paragraph ${n}:`))
  const expected = [...lines]
  expected[at(4000)] = expected[at(4000)]!.replace(
    'Paragraph 4000:',
    'Paragraph 4000: typed',
  )
  expected.splice(
    at(3300),
    1,
    `${lines[at(3300)]}Pasted paragraph 1 with **some** words.`,
    'Pasted paragraph 2 with **some** words.',
    'Pasted paragraph 3 with **some** words.',
  )
  expected[at(3110)] = lines[at(3110)]! + lines[at(3111)]!
  expected.splice(at(3111), 1)
  expected[at(2899)] = lines[at(2899)]! + lines[at(2900)]!
  expected.splice(at(2900), 1)
  expected.splice(at(2700) + 1, 0, 'New')
  expected.splice(
    at(2500),
    1,
    'Paragraph 2500',
    lines[at(2500)]!.slice('Paragraph 2500'.length),
  )
  const saved = expected.join('\n\n') + '\n'
  await expect
    .poll(async () => (await observe(page)).snapshot?.text)
    .toBe(saved)
  await operation(page, 'reload', { text: saved })
  expect((await observe(page)).snapshot?.text).toBe(saved)
  expect((await observe(page)).diagnostics).toEqual([])
})

// Timings vary with the machine, so each is the fastest of several and compared with something measured beside it.
test('Enter, Backspace, Delete and paste cost what they touch in a long note @preservation', async ({
  page,
  openFixture,
}, testInfo) => {
  test.setTimeout(240_000)
  await openFixture()
  const fastest = (values: number[]) => Math.min(...values)
  for (const size of [500, 5000]) {
    await load(page, generateParagraphs(size))
    const times: Record<string, number[]> = {
      type: [],
      enter: [],
      typeAfter: [],
      backspace: [],
      delete: [],
    }
    for (let run = 0; run < 5; run++) {
      // Paragraphs away from headings, which every 50th block is.
      const n = Math.floor(size / 2) + run * 20 - 40
      await caret(page, `Paragraph ${n + 2}:`, 'after')
      times.type!.push(await timed(page, 'x'))
      await caret(page, `Paragraph ${n + 3}:`, 'end')
      times.enter!.push(await timed(page, 'Enter'))
      await caret(page, `Paragraph ${n + 4}:`, 'after')
      times.typeAfter!.push(await timed(page, 'y'))
      await caret(page, `Paragraph ${n + 6}:`, 'start')
      times.backspace!.push(await timed(page, 'Backspace'))
      await caret(page, `Paragraph ${n + 8}:`, 'end')
      times.delete!.push(await timed(page, 'Delete'))
    }
    const result = Object.fromEntries(
      Object.entries(times).map(([action, values]) => [
        action,
        fastest(values),
      ]),
    )
    testInfo.annotations.push({
      type: `${size} paragraphs, fastest ms`,
      description: JSON.stringify(result),
    })
    // A structural edit costs about what typing a character does; validating the whole note would cost many times more.
    for (const action of ['enter', 'typeAfter', 'backspace', 'delete'])
      expect(result[action], `${action} at ${size}`).toBeLessThan(
        3 * result.type! + 15,
      )
  }
  // Validating the whole note costs about as much as loading it (0.9 to 1.0 times locally), against 0.03 times or less for a paste that reads only what it pastes, but the ratio of two pastes is too unsteady to tell them apart (hosted WebKit: 227 -> 434 ms, 240 -> 369 ms, 247 -> 586 ms for the same code). So each run times a paste into the short note, a load of the long note and a paste into it together; the long paste's extra cost is set against 0.4 times the load plus 100 ms for the frame, and the best run decides.
  const scores: number[] = []
  const timings: Array<Record<string, number>> = []
  for (let run = 0; run < 5; run++) {
    await load(page, generateParagraphs(500))
    await caret(page, 'Paragraph 252:', 'end')
    const short = await timedPaste(page, pasted(500))
    const loadStart = Date.now()
    await load(page, generateParagraphs(5000))
    const loadTime = Date.now() - loadStart
    await caret(page, 'Paragraph 2502:', 'end')
    const long = await timedPaste(page, pasted(500))
    timings.push({ short, load: loadTime, long })
    scores.push(long - short - 0.4 * loadTime)
  }
  testInfo.annotations.push({
    type: 'paste pairs, ms',
    description: JSON.stringify(timings.map((t) => mapValues(t, Math.round))),
  })
  expect(Math.min(...scores)).toBeLessThan(100)
})

function mapValues(
  values: Record<string, number>,
  map: (value: number) => number,
) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, map(value)]),
  )
}
