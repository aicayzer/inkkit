import { test, expect, observe, caretAfterMatch } from './fixtures'

// The unit tests in test/parse-failure.test.ts force the failure for every kind of block.
const callout = '> [!NOTE]\n> Body\n>\n> <br />\n'

for (const [name, source, at, saved] of [
  [
    'typing after it keeps it',
    `${callout}\nAfter.\n`,
    'After.',
    `${callout}\nAfter.More\n`,
  ],
  [
    'typing in it edits its source',
    callout,
    'Body',
    callout.replace('Body', 'BodyMore'),
  ],
] as const)
  test(`a block the editor cannot build: ${name}`, async ({
    page,
    openFixture,
  }) => {
    await openFixture()
    await page.evaluate(
      (text) => window.inkkitPlayground.replaceDocument(text, 'md'),
      source,
    )
    await caretAfterMatch(page, at)
    await page.keyboard.type('More')
    await expect
      .poll(async () => (await observe(page)).snapshot?.text)
      .toBe(saved)
  })
