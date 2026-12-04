import { describe, expect, test } from 'vitest'
import { withFacade } from './editor-access'
import { edit } from './edit-source'

const cases = [
  ['strong with a backslash break', '**<u>item\\\n</u>**\n\ntail\n'],
  ['highlight with a backslash break', '==<u>item\\\n</u>==\n\ntail\n'],
  ['strikethrough with a two-space break', '~~<u>item  \n</u>~~\n\ntail\n'],
  ['emphasis with a superscript', '*<sup>item\\\n</sup>*\n\ntail\n'],
  ['a list item under strong', '- **<u>item\\\n  </u>**\n\ntail\n'],
] as const

describe('a hard break before a closing mark tag inside emphasis', () => {
  for (const ending of ['\n', '\r\n'])
    for (const [name, source] of cases) {
      const at = (text: string) => text.replaceAll('\n', ending)
      const label = `${name} (${JSON.stringify(ending)})`

      test(`opens unchanged: ${label}`, () =>
        withFacade('', (editor) => {
          editor.loadDocument({
            documentId: 'note',
            generation: 2,
            format: 'md',
            text: at(source),
          })
          expect(editor.snapshot().dirty).toBe(false)
          expect(editor.snapshot().text).toBe(at(source))
        }))

      test(`typing elsewhere saves the paragraph unchanged: ${label}`, async () => {
        const saved = await edit(at(source), (session) => {
          session.caret('tail')
          session.type('X')
        })
        expect(saved).toBe(at(source.replace('tail', 'tailX')))
      })

      test(`typing inside is refused, never saved without the break: ${label}`, async () => {
        await expect(
          edit(at(source), (session) => {
            session.caret('item')
            session.type('X')
          }),
        ).rejects.toThrow(/preserved/)
      })
    }
})
