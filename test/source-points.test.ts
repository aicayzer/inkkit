import { expect, test } from 'vitest'
import { sourcePoints } from '../src/source-points'

const counted = (source: string, offset: number) => ({
  line: source.slice(0, offset).split('\n').length,
  column: offset - (offset ? source.lastIndexOf('\n', offset - 1) : -1),
  offset,
})

test.each([
  '',
  'one line',
  'a\nb\nc',
  'a\r\nb\r\n\r\nc\r\n',
  '\n\n\n',
  '> [!note] Title\n> Body\n\nUnicode \u{1F600} \u00e9\n',
])('points agree with counting the text before them: %j', (source) => {
  const point = sourcePoints(source)
  for (let offset = 0; offset <= source.length; offset++)
    expect(point(offset)).toEqual(counted(source, offset))
})

// Counting the text before each point took time in proportion to the length of the source, so the same number of points in a source twenty times as long took twenty times as long.
test('a point costs far less than the length of the text before it', () => {
  const time = (lines: number) => {
    const source = '> a line of the note\n'.repeat(lines)
    let fastest = Infinity
    for (let sample = 0; sample < 5; sample++) {
      const point = sourcePoints(source)
      point(0)
      const started = performance.now()
      for (let index = 0; index < 4_000; index++)
        point(Math.floor((index / 4_000) * source.length))
      fastest = Math.min(fastest, performance.now() - started)
    }
    return fastest
  }
  time(1_000)
  expect(time(40_000) / Math.max(time(2_000), 0.05)).toBeLessThan(10)
})
