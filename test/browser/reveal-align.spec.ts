import type { InkKitEditor } from '../../src/index'
import { test, expect, operation } from './fixtures'

type Page = Parameters<typeof operation>[0]
type TextSnapshot = ReturnType<InkKitEditor['textSnapshot']>
type Heading = ReturnType<InkKitEditor['headings']>[number]

const sections = Array.from({ length: 40 }, (_, index) =>
  [
    `## Section ${index}`,
    '',
    ...Array(6).fill(`Body of section ${index}.`),
  ].join('\n\n'),
).join('\n\n')
const source = `${sections}\n`

async function setup(page: Page, mode: 'formatted' | 'source') {
  await page.evaluate(
    (text) => window.inkkitPlayground.replaceDocument(text, 'md'),
    source,
  )
  if (mode === 'source') await operation(page, 'editingMode', { mode })
  await operation(page, 'setViewport', {
    insets: { top: 40, bottom: 24, left: 0, right: 0 },
  })
}

const viewport = async (page: Page) =>
  (await operation(page, 'viewport')) as ReturnType<InkKitEditor['viewport']>

async function firstLineTop(page: Page, text: string): Promise<number> {
  const snapshot = (await operation(page, 'textSnapshot')) as TextSnapshot
  const from = snapshot.text.indexOf(text)
  expect(from).toBeGreaterThanOrEqual(0)
  const rects = (await operation(page, 'textRangesRects', {
    ranges: [{ snapshotId: snapshot.snapshotId, from, to: from + text.length }],
  })) as ReturnType<InkKitEditor['textRangesRects']>
  return rects[0]![0]!.top
}

const scrollOf = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('#editor')!
    const plain = root.querySelector('textarea')
    return root.scrollTop + (plain?.scrollTop ?? 0) + window.scrollY
  })

for (const mode of ['formatted', 'source'] as const) {
  test(`revealTextRange with align start puts the first line at the top of the visible area (${mode}) @reveal-align`, async ({
    page,
    openFixture,
  }) => {
    await openFixture('native-search')
    await setup(page, mode)
    const text = (await operation(page, 'textSnapshot')) as TextSnapshot
    const target = '## Section 20'.slice(mode === 'source' ? 0 : 3)
    const from = text.text.indexOf(target)
    const range = {
      snapshotId: text.snapshotId,
      from,
      to: from + target.length,
    }
    for (const margin of [0, 12]) {
      await operation(page, 'revealTextRange', {
        range,
        options: { align: 'start', margin },
      })
      const top = await firstLineTop(page, target)
      expect(
        Math.abs(top - ((await viewport(page)).rect.top + margin)),
      ).toBeLessThanOrEqual(1.5)
    }
    // The default keeps the least scroll: a target already in view stays where it is.
    const before = await scrollOf(page)
    await operation(page, 'revealTextRange', { range })
    expect(await scrollOf(page)).toBe(before)
  })

  test(`align start stops at the end of a document that cannot scroll further (${mode}) @reveal-align`, async ({
    page,
    openFixture,
  }) => {
    await openFixture('native-search')
    await setup(page, mode)
    const text = (await operation(page, 'textSnapshot')) as TextSnapshot
    const target = 'Body of section 39.'
    const from = text.text.lastIndexOf(target)
    await operation(page, 'revealTextRange', {
      range: { snapshotId: text.snapshotId, from, to: from + target.length },
      options: { align: 'start' },
    })
    const top = await firstLineTop(page, 'Body of section 39.')
    const { rect } = await viewport(page)
    expect(top).toBeGreaterThan(rect.top + 1.5)
    const end = await scrollOf(page)
    await operation(page, 'revealTextRange', {
      range: { snapshotId: text.snapshotId, from, to: from + target.length },
      options: { align: 'start' },
    })
    expect(await scrollOf(page)).toBe(end)
  })

  test(`navigateHeading with align start puts the heading at the top (${mode}) @reveal-align`, async ({
    page,
    openFixture,
  }) => {
    await openFixture('native-search')
    await setup(page, mode)
    const headings = (await operation(page, 'headings')) as Heading[]
    const heading = headings.find((entry) => entry.text === 'Section 25')!
    await operation(page, 'navigateHeading', {
      heading,
      options: { align: 'start', margin: 8 },
    })
    const top = await firstLineTop(
      page,
      mode === 'source' ? '## Section 25' : 'Section 25',
    )
    expect(
      Math.abs(top - ((await viewport(page)).rect.top + 8)),
    ).toBeLessThanOrEqual(2)
  })
}

test('align start leaves the page where it is when the editor scrolls inside itself @reveal-align', async ({
  page,
  openFixture,
}) => {
  await openFixture('native-search')
  await setup(page, 'formatted')
  await page.evaluate(() => {
    document.body.style.paddingBottom = '3000px'
    window.scrollTo(0, 60)
  })
  const page0 = await page.evaluate(() => window.scrollY)
  expect(page0).toBe(60)
  const text = (await operation(page, 'textSnapshot')) as TextSnapshot
  const from = text.text.indexOf('Body of section 30.')
  await operation(page, 'revealTextRange', {
    range: { snapshotId: text.snapshotId, from, to: from + 5 },
    options: { align: 'start' },
  })
  expect(await page.evaluate(() => window.scrollY)).toBe(page0)
  expect(
    await page.evaluate(
      () => document.querySelector<HTMLElement>('#editor')!.scrollTop,
    ),
  ).toBeGreaterThan(0)
})

test('align start goes on to the page when a fixed-height ancestor does not scroll @reveal-align', async ({
  page,
  openFixture,
}) => {
  await openFixture('native-search')
  await setup(page, 'formatted')
  await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('#editor')!
    root.style.overflow = 'visible'
    root.style.height = '12rem'
  })
  expect(
    await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('#editor')!
      return root.scrollHeight > root.clientHeight
    }),
  ).toBe(true)
  const text = (await operation(page, 'textSnapshot')) as TextSnapshot
  const target = 'Body of section 20.'
  const from = text.text.indexOf(target)
  await operation(page, 'revealTextRange', {
    range: { snapshotId: text.snapshotId, from, to: from + target.length },
    options: { align: 'start' },
  })
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500)
  const top = await firstLineTop(page, target)
  expect(top).toBeGreaterThanOrEqual(0)
  expect(top).toBeLessThan(await page.evaluate(() => window.innerHeight))
})

test('reveal options are validated @reveal-align', async ({
  page,
  openFixture,
}) => {
  await openFixture('native-search')
  await setup(page, 'formatted')
  const text = (await operation(page, 'textSnapshot')) as TextSnapshot
  const from = text.text.indexOf('Body')
  const range = { snapshotId: text.snapshotId, from, to: from + 4 }
  for (const options of [
    { align: 'middle' },
    { margin: -1 },
    { margin: Number.NaN },
    { margin: '4' },
    { place: 'start' },
    [],
  ])
    await expect(
      operation(page, 'revealTextRange', { range, options }),
    ).rejects.toThrow(/options/)
})
