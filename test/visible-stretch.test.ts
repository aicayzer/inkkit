import { expect, test } from 'vitest'
import { visibleStretch } from '../src/text-ranges'

// A span is visible when any code point in it is, as the rects of a range are the union of its characters'.
const seeing = (from: number, to: number) => (start: number, end: number) =>
  start < to && end > from

test('narrows a span to the first and last visible code point', () => {
  const text = 'a'.repeat(200)
  expect(visibleStretch(text, 0, 200, seeing(60, 90))).toEqual({
    from: 60,
    to: 90,
  })
  expect(visibleStretch(text, 10, 200, seeing(0, 11))).toEqual({
    from: 10,
    to: 11,
  })
  expect(visibleStretch(text, 0, 200, seeing(199, 400))).toEqual({
    from: 199,
    to: 200,
  })
  expect(visibleStretch(text, 0, 200, seeing(0, 200))).toEqual({
    from: 0,
    to: 200,
  })
  expect(visibleStretch(text, 0, 200, seeing(300, 400))).toBeUndefined()
  expect(visibleStretch(text, 5, 5, () => true)).toBeUndefined()
})

test('never tests half of a surrogate pair', () => {
  const text = '😀'.repeat(50)
  for (let from = 0; from < 100; from += 2)
    for (const length of [2, 4, 20]) {
      const to = Math.min(from + length, 100)
      const tested: [number, number][] = []
      const visible = (start: number, end: number) => {
        tested.push([start, end])
        return start < to && end > from
      }
      expect(visibleStretch(text, 0, 100, visible)).toEqual({ from, to })
      for (const bound of tested.flat()) expect(bound % 2).toBe(0)
    }
})

test('a pair beside narrow characters keeps its halves together', () => {
  const text = 'ab😀cd😀ef'
  const tested: number[] = []
  const found = visibleStretch(text, 0, text.length, (start, end) => {
    tested.push(start, end)
    return start < 6 && end > 4
  })
  expect(found).toEqual({ from: 4, to: 6 })
  for (const bound of tested) expect(bound).not.toBe(3)
})
