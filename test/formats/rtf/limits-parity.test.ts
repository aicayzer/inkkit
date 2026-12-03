import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  forbiddenCharacter,
  maximumListDepth,
  maximumListStart,
  maximumTableCells,
  maximumTableColumns,
} from '../../../src/formats/rich-text-model'

const swift = readFileSync('apple/Sources/InkKitRTF/Validation.swift', 'utf8')

function swiftNumber(name: string): number {
  const match = new RegExp(`\\blet\\s+${name}\\s*=\\s*([\\d_]+)`).exec(swift)
  if (!match) throw new Error(`Validation.swift has no number named ${name}`)
  return Number(match[1]!.replaceAll('_', ''))
}

function swiftForbidden(): Set<number> {
  const body = /\bforbiddenScalars[^=]*=\s*\[([^\]]*)\]/.exec(swift)?.[1]
  if (body === undefined)
    throw new Error('Validation.swift has no forbiddenScalars')
  const escapes: Record<string, number> = { n: 10, r: 13, t: 9, '0': 0 }
  const scalars = new Set<number>()
  for (const [, literal] of body.matchAll(
    /"((?:\\.|[^"\\])*(?:\{[0-9A-Fa-f]+\})?)"/g,
  )) {
    const unicode = /^\\u\{([0-9A-Fa-f]+)\}$/.exec(literal!)
    if (unicode) scalars.add(parseInt(unicode[1]!, 16))
    else if (/^\\[nrt0]$/.test(literal!)) scalars.add(escapes[literal![1]!]!)
    else if (literal!.length === 1) scalars.add(literal!.codePointAt(0)!)
    else throw new Error(`Unreadable scalar ${literal} in forbiddenScalars`)
  }
  return scalars
}

test.each([
  ['maximumListDepth', maximumListDepth],
  ['maximumListStart', maximumListStart],
  ['maximumTableColumns', maximumTableColumns],
  ['maximumTableCells', maximumTableCells],
])('the editor and InkKitRTF agree on %s', (name, value) => {
  expect(swiftNumber(name)).toBe(value)
})

test('the editor and InkKitRTF forbid the same characters', () => {
  const swiftSet = swiftForbidden()
  expect(swiftSet.size).toBeGreaterThan(0)
  const editorSet = new Set<number>()
  for (let point = 0; point <= 0x10ffff; point++)
    if (forbiddenCharacter.test(String.fromCodePoint(point)))
      editorSet.add(point)
  expect([...editorSet].sort((a, b) => a - b)).toEqual(
    [...swiftSet].sort((a, b) => a - b),
  )
})
