// A setup file of its own: importing the editor's modules reads the platform,
// which `setup.ts` sets first.
import { appendFileSync } from 'node:fs'
import { afterAll, afterEach, expect } from 'vitest'
import { crossCheck } from '../src/preserve'

// Every save that avoids the whole-document path is also saved through it and must give the same bytes or refusal; INKKIT_CROSS_CHECK=0 times the suite without it.
crossCheck.enabled = process.env.INKKIT_CROSS_CHECK !== '0'
afterEach(() => {
  const differences = crossCheck.differences.splice(0)
  expect(differences, 'saves that differ from the whole-document path').toEqual(
    [],
  )
})
// Set INKKIT_CROSS_CHECK_REPORT to a file to count the saves compared.
afterAll(() => {
  const report = process.env.INKKIT_CROSS_CHECK_REPORT
  if (report) appendFileSync(report, `${crossCheck.compared}\n`)
})
