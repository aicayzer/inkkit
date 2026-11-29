import type { InkKitEditor } from '../../src/index'
import { test, expect, operation } from './fixtures'

type Page = Parameters<typeof operation>[0]
type TextSnapshot = ReturnType<InkKitEditor['textSnapshot']>
type Viewport = ReturnType<InkKitEditor['viewport']>
type Rects = ReturnType<InkKitEditor['textRangesRects']>

// A line of Latin text, an emoji pair, a combining mark and CJK text, repeated.
const line = (n: number) =>
  `${n} lorem ipsum 😀 dolor sit é amet 寿司 consectetur adipiscing elit sed do`

const documents = {
  'a wrapped code block': (lines: number) =>
    `Before\n\n\`\`\`\n${Array.from({ length: lines }, (_, n) => line(n)).join('\n')}\n\`\`\`\n\nAfter\n`,
  'one long wrapped paragraph': (lines: number) =>
    `${Array.from({ length: lines }, (_, n) => line(n)).join(' ')}\n`,
  'one long code line': (lines: number) =>
    `\`\`\`\n${Array.from({ length: lines }, (_, n) => line(n)).join(' ')}\n\`\`\`\n`,
}

async function scrollToMiddle(page: Page) {
  await page.locator('#editor').evaluate((root) => {
    root.scrollTop = (root.scrollHeight - root.clientHeight) / 2
    root.scrollLeft = (root.scrollWidth - root.clientWidth) / 2
    for (const code of root.querySelectorAll('code'))
      code.scrollLeft = (code.scrollWidth - code.clientWidth) / 2
    const plain = root.querySelector('textarea')
    if (plain) {
      plain.scrollTop = (plain.scrollHeight - plain.clientHeight) / 2
      plain.scrollLeft = (plain.scrollWidth - plain.clientWidth) / 2
    }
  })
}

// What testing every code point on its own finds, which visibleTextRanges must still return.
async function bruteForce(page: Page, snapshot: TextSnapshot) {
  const units: { from: number; to: number }[] = []
  for (let from = 0; from < snapshot.text.length;) {
    const to = from + (snapshot.text.codePointAt(from)! > 0xffff ? 2 : 1)
    units.push({ from, to })
    from = to
  }
  const rects = (await operation(page, 'textRangesRects', {
    ranges: units.map((unit) => ({ snapshotId: snapshot.snapshotId, ...unit })),
  })) as Rects
  const { rect } = (await operation(page, 'viewport')) as Viewport
  const expected: { from: number; to: number }[] = []
  units.forEach((unit, index) => {
    const seen =
      rect.width > 0 &&
      rect.height > 0 &&
      rects[index]!.some(
        (r) =>
          r.bottom > rect.top &&
          r.top < rect.bottom &&
          r.right >= rect.left &&
          r.left < rect.right,
      )
    if (!seen) return
    const previous = expected.at(-1)
    if (previous?.to === unit.from) previous.to = unit.to
    else expected.push({ ...unit })
  })
  return expected
}

// Lines for the document that the identity check tests code point by code point. In WebKit a
// range's rects cost time in proportion to the whole line, so one long line gets a short one.
const identityLines: Record<keyof typeof documents, number> = {
  'a wrapped code block': 300,
  'one long wrapped paragraph': 300,
  'one long code line': 40,
}

for (const mode of ['formatted', 'txt'] as const)
  for (const [name, build] of Object.entries(documents)) {
    test(`visibleTextRanges matches a test of every code point on ${name} (${mode}) @native-search`, async ({
      page,
      openFixture,
    }) => {
      await openFixture('native-search')
      await page.evaluate(
        ([text, mode]) =>
          window.inkkitPlayground.replaceDocument(
            text!,
            mode === 'txt' ? 'txt' : 'md',
          ),
        [build(identityLines[name as keyof typeof documents]), mode],
      )
      await scrollToMiddle(page)
      const snapshot = (await operation(page, 'textSnapshot')) as TextSnapshot
      const expected = await bruteForce(page, snapshot)
      const visible = (await operation(page, 'visibleTextRanges', {
        snapshotId: snapshot.snapshotId,
      })) as { from: number; to: number }[]
      expect(expected.length).toBeGreaterThan(0)
      expect(expected[0]!.from).toBeGreaterThan(0)
      expect(expected.at(-1)!.to).toBeLessThan(snapshot.text.length)
      expect(visible.map(({ from, to }) => ({ from, to }))).toEqual(expected)
    })
  }

// Milliseconds allowed for the call on 150,000 characters, in Chromium and in WebKit. WebKit
// measures a range's rects over the whole line, so the formatted long code line costs about
// 30 ms for each of its roughly 185 probes. The bounds leave room for a slower runner and
// stay far below the minutes the walk over every code point took in Chromium.
const large = [
  ['formatted', 'a wrapped code block', { chromium: 1500, webkit: 3000 }],
  ['formatted', 'one long code line', { chromium: 1500, webkit: 20_000 }],
  ['txt', 'a wrapped code block', { chromium: 1500, webkit: 3000 }],
  ['txt', 'one long wrapped paragraph', { chromium: 1500, webkit: 3000 }],
] as const

for (const [mode, name, bound] of large) {
  test(`visibleTextRanges on 150,000 characters in ${name} stays fast (${mode}) @native-search`, async ({
    page,
    browserName,
    openFixture,
  }) => {
    test.setTimeout(120_000)
    await openFixture('native-search')
    await page.evaluate(
      ([text, mode]) =>
        window.inkkitPlayground.replaceDocument(
          text!,
          mode === 'txt' ? 'txt' : 'md',
        ),
      [documents[name](1800), mode],
    )
    await scrollToMiddle(page)
    const snapshot = (await operation(page, 'textSnapshot')) as TextSnapshot
    expect(snapshot.text.length).toBeGreaterThan(100_000)
    const started = Date.now()
    const visible = (await operation(page, 'visibleTextRanges', {
      snapshotId: snapshot.snapshotId,
    })) as { from: number; to: number }[]
    const elapsed = Date.now() - started
    console.log(
      `visibleTextRanges (${browserName}, ${mode}, ${name}): ${elapsed} ms`,
    )
    expect(visible.length).toBeGreaterThan(0)
    const covered = visible.reduce((sum, { from, to }) => sum + to - from, 0)
    expect(covered).toBeLessThan(snapshot.text.length / 4)
    expect(elapsed).toBeLessThan(
      bound[browserName === 'webkit' ? 'webkit' : 'chromium'],
    )
  })
}
