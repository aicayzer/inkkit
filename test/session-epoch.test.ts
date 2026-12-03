import { expect, test } from 'vitest'
import { DocumentSession } from '../src/session'

test('a capture taken during a failed call is never current, however the counters climb back', () => {
  const session = new DocumentSession()
  session.load('doc', 1)
  const earlier = session.capture()
  const mark = session.mark()
  session.changed()
  session.modeChanged()
  session.editabilityChanged()
  const during = session.capture()
  session.restore(mark)
  expect(during.isCurrent()).toBe(false)
  expect(during.isLoaded()).toBe(false)
  session.changed()
  session.modeChanged()
  session.editabilityChanged()
  expect(during.isCurrent({ editability: true })).toBe(false)
  expect(earlier.isCurrent()).toBe(false)
  const next = session.capture()
  expect(next.isCurrent()).toBe(true)
})

test('a capture taken before a failed call stays current once the call is undone', () => {
  const session = new DocumentSession()
  session.load('doc', 1)
  const before = session.capture()
  const mark = session.mark()
  session.changed()
  session.restore(mark)
  expect(before.isCurrent()).toBe(true)
  expect(before.isLoaded()).toBe(true)
})
