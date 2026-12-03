import { describe, expect, test } from 'vitest'
import { edit, type Session } from './edit-source'

function linkHrefs(session: Session): string[] {
  const hrefs: string[] = []
  session.view.state.doc.descendants((node) => {
    for (const mark of node.marks)
      if (mark.type.name === 'link') hrefs.push(String(mark.attrs.href))
  })
  return hrefs
}

describe('splitting a paragraph whose reference definition is in a literal block', () => {
  for (const ending of ['\n', '\r\n'])
    for (const [name, definition] of [
      ['a literal quote', '> [S1]: /x\n> <div>y</div>\n'],
      ['a literal list item', '- [S1]: /x\n  <div>y</div>\n'],
    ] as const)
      test(`Enter saves with the definition in ${name} (${JSON.stringify(ending)})`, async () => {
        const at = (text: string) => text.replaceAll('\n', ending)
        let hrefs: string[] = []
        const saved = await edit(
          at(`Read [S1] now\n\n${definition}`),
          (session) => {
            session.caret('Read ')
            expect(session.key('Enter')).toBe(true)
            hrefs = linkHrefs(session)
          },
        )
        expect(saved).toBe(at(`Read\n\n[S1] now\n\n${definition}`))
        expect(hrefs).toEqual(['/x'])
      })
})
