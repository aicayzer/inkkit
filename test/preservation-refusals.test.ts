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

describe('typing inside a mark pair whose closing tag stands on its own line', () => {
  for (const ending of ['\n', '\r\n'])
    for (const tag of ['u', 'sup', 'sub'])
      for (const [name, source] of [
        ['a paragraph', `<${tag}>item\n</${tag}>\n\ntail\n`],
        ['the end of a paragraph', `a <${tag}>item\n</${tag}>\n`],
        ['a list item', `- <${tag}>item\n  </${tag}>\n\ntail\n`],
        ['a quote', `> <${tag}>item\n> </${tag}>\n\ntail\n`],
      ] as const)
        test(`typing in ${name} with <${tag}> saves (${JSON.stringify(ending)})`, async () => {
          const at = (text: string) => text.replaceAll('\n', ending)
          const saved = await edit(at(source), (session) => {
            session.caret('item')
            session.type('X')
          })
          expect(saved).toBe(at(source.replace('item', 'itemX')))
        })
})

describe('pasting a reference definition into a note whose callout title holds its label', () => {
  const pasted = async (source: string) => {
    let hrefs: string[] = []
    const saved = await edit(source, async (session) => {
      session.caret('here')
      await session.paste({ text: '[a]: http://x' })
      hrefs = linkHrefs(session)
    })
    return { saved, hrefs }
  }

  for (const [name, title] of [
    ['a plain title', 'Note about [a]'],
    ['a formatted title', 'Note **about** [a]'],
  ] as const)
    test(`the paste succeeds and the title reads as a paragraph's [a] does, with ${name}`, async () => {
      const callout = await pasted(`> [!info] ${title}\n> Body\n\nRead here\n`)
      const paragraph = await pasted('Read [a] here\n')
      expect(callout.saved).toBe(
        `> [!info] ${title}\n> Body\n\nRead here\n\n[a-2]: http://x\n`,
      )
      expect(paragraph.saved).toBe('Read [a] here\n\n[a-2]: http://x\n')
      expect(callout.hrefs).toEqual(paragraph.hrefs)
    })
})

describe('a commented-out definition in a literal block does not resolve links', () => {
  for (const ending of ['\n', '\r\n'])
    for (const [name, comment] of [
      ['an HTML comment', '<!--\n  [S1]: /old\n  -->'],
      ['a percent comment', '%%\n  [S1]: /old\n  %%'],
    ] as const)
      test(`Enter saves with ${name} (${JSON.stringify(ending)})`, async () => {
        const at = (text: string) => text.replaceAll('\n', ending)
        const tail = `- <div>y</div>\n\n  ${comment}\n\n[S1]: /new\n`
        let hrefs: string[] = []
        const saved = await edit(at(`Read [S1] now\n\n${tail}`), (session) => {
          session.caret('Read ')
          expect(session.key('Enter')).toBe(true)
          hrefs = linkHrefs(session)
        })
        expect(saved).toBe(at(`Read\n\n[S1] now\n\n${tail}`))
        expect(hrefs).toEqual(['/new'])
      })
})

describe('typing at a line break inside an outer delimiter and a mark pair', () => {
  for (const ending of ['\n', '\r\n'])
    for (const [name, source] of [
      ['strong', '**<u>item\n</u>**\n'],
      ['emphasis', '*<u>item\n</u>*\n'],
      ['strikethrough', '~~<u>item\n</u>~~\n'],
      ['a link', '[<u>item\n</u>](/x)\n'],
    ] as const)
      test(`typing in ${name} never rewrites the break (${JSON.stringify(ending)})`, async () => {
        const at = (text: string) => text.replaceAll('\n', ending)
        let outcome = 'saved'
        let saved = at(source)
        try {
          saved = await edit(at(source), (session) => {
            session.caret('item')
            session.type('X')
          })
        } catch (error) {
          outcome = String(error)
        }
        if (outcome === 'saved') {
          expect(saved).toBe(at(source.replace('item', 'itemX')))
          expect(saved).not.toContain('&#xA;')
        }
      })
})

describe('typing before a hard break that precedes a closing tag on its own line', () => {
  for (const ending of ['\n', '\r\n'])
    for (const [name, source] of [
      ['a backslash break', '<u>item\\\n</u>\n'],
      ['a two-space break', '<u>item  \n</u>\n'],
    ] as const)
      test(`${name} is kept (${JSON.stringify(ending)})`, async () => {
        const at = (text: string) => text.replaceAll('\n', ending)
        const saved = await edit(at(source), (session) => {
          session.caret('item')
          session.type('X')
        })
        expect(saved).toBe(at(source.replace('item', 'itemX')))
      })
})
