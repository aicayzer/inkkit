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

describe('typing at a soft break inside an outer delimiter and a mark pair', () => {
  for (const ending of ['\n', '\r\n'])
    for (const [name, source, refused] of [
      ['strong', '**<u>item\n</u>**\n', true],
      ['emphasis', '*<u>item\n</u>*\n', true],
      ['strikethrough', '~~<u>item\n</u>~~\n', true],
      ['highlight', '==<u>item\n</u>==\n', true],
      ['a link', '[<u>item\n</u>](/x)\n', false],
    ] as const)
      test(`typing in ${name} is ${refused ? 'refused' : 'saved as authored'} (${JSON.stringify(ending)})`, async () => {
        const at = (text: string) => text.replaceAll('\n', ending)
        const typed = edit(at(source), (session) => {
          session.caret('item')
          session.type('X')
        })
        if (refused) await expect(typed).rejects.toThrow(/preserved/)
        else expect(await typed).toBe(at(source.replace('item', 'itemX')))
      })
})

describe('a hard break before a closing mark tag', () => {
  const breaks = ['\\', '  ']
  const deleteBefore = (session: Session, text: string) => {
    session.caret(text)
    const at = session.view.state.selection.from
    session.view.dispatch(session.view.state.tr.delete(at - 1, at))
  }
  for (const ending of ['\n', '\r\n'])
    for (const hard of breaks) {
      const label = `${JSON.stringify(hard)} (${JSON.stringify(ending)})`
      for (const [name, source, trimmed] of [
        ['strong outside', `**<u>item${hard}\nZ</u>**\n`, '<u>**item**</u>\n'],
        ['strong inside', `<u>**item${hard}\nZ**</u>\n`, '<u>**item**</u>\n'],
        [
          'emphasis outside',
          `*<sup>item${hard}\nZ</sup>*\n`,
          '<sup>*item*</sup>\n',
        ],
      ] as const)
        test(`deleting the last word drops the break in ${name}, break ${label}`, async () => {
          const at = (text: string) => text.replaceAll('\n', ending)
          expect(await edit(at(source), (s) => deleteBefore(s, 'Z'))).toBe(
            at(trimmed),
          )
        })

      for (const [name, open, indent] of [
        ['a list item', '- ', '  '],
        ['a quote', '> ', '> '],
        ['a footnote', '[^1]: ', '    '],
        ['a paragraph', '', ''],
      ] as const) {
        const source = `${open}<u>item${hard}\n${indent}Z</u>\n`
        const at = (text: string) => text.replaceAll('\n', ending)
        test(`deleting the last word keeps the break in ${name}, break ${label}`, async () => {
          expect(await edit(at(source), (s) => deleteBefore(s, 'Z'))).toBe(
            at(`${open}<u>item${hard}\n${indent}</u>\n`),
          )
        })
        test(`typing either side of the break saves in ${name}, break ${label}`, async () => {
          expect(
            await edit(at(source), (s) => {
              s.caret('item')
              s.type('X')
            }),
          ).toBe(at(source.replace('item', 'itemX')))
          expect(
            await edit(at(source), (s) => {
              s.caret('Z')
              s.type('Y')
            }),
          ).toBe(at(source.replace('Z', 'ZY')))
        })
      }

      // Moving the tag outermost rewrites a two-space break as a backslash, except inside a delimiter the tag already encloses.
      for (const [name, source, tag, mark, ownBreak] of [
        ['strong outside', `**<u>item${hard}\nZ</u>**\n`, 'u', '**', false],
        ['strong inside', `<u>**item${hard}\nZ**</u>\n`, 'u', '**', true],
        [
          'emphasis outside',
          `*<sup>item${hard}\nZ</sup>*\n`,
          'sup',
          '*',
          false,
        ],
      ] as const) {
        const written = ownBreak ? hard : '\\'
        const result = (word: string, last: string) =>
          `<${tag}>${mark}${word}${written}\n${last}${mark}</${tag}>\n`
        test(`typing either side of the break saves in ${name}, break ${label}`, async () => {
          const at = (text: string) => text.replaceAll('\n', ending)
          expect(
            await edit(at(source), (s) => {
              s.caret('item')
              s.type('X')
            }),
          ).toBe(at(result('itemX', 'Z')))
          expect(
            await edit(at(source), (s) => {
              s.caret('Z')
              s.type('Y')
            }),
          ).toBe(at(result('item', 'ZY')))
        })
      }
    }
})

describe('deleting the first word after a hard break in a container', () => {
  for (const ending of ['\n', '\r\n'])
    for (const hard of ['\\', '  '])
      for (const [name, source, saved] of [
        ['a list item', `- item${hard}\n  Z*W*\n`, `- item${hard}\n  *W*\n`],
        ['a quote', `> item${hard}\n> Z*W*\n`, `> item${hard}\n> *W*\n`],
        [
          'a mark pair in a list item',
          `- <u>item${hard}\n  Z*W*</u>\n`,
          `- <u>item${hard}\n  *W*</u>\n`,
        ],
        [
          'a mark pair in a quote',
          `> <u>item${hard}\n> Z*W*</u>\n`,
          `> <u>item${hard}\n> *W*</u>\n`,
        ],
      ] as const)
        test(`keeps one gutter in ${name}, break ${JSON.stringify(hard)} (${JSON.stringify(ending)})`, async () => {
          const at = (text: string) => text.replaceAll('\n', ending)
          expect(
            await edit(at(source), (session) => {
              session.caret('Z')
              const to = session.view.state.selection.from
              session.view.dispatch(session.view.state.tr.delete(to - 1, to))
            }),
          ).toBe(at(saved))
        })
})

describe('deleting the text after a hard break on a lazy or under-indented line', () => {
  for (const ending of ['\n', '\r\n'])
    for (const [name, source, saved] of [
      ['a lazy list line', '- <u>item\\\nZ</u>\n', '- <u>item\\\n  </u>\n'],
      ['a lazy quote line', '> <u>item\\\nZ</u>\n', '> <u>item\\\n> </u>\n'],
      [
        'a lazy nested quote line',
        '> > <u>item\\\n> Z</u>\n',
        '> > <u>item\\\n> > </u>\n',
      ],
      [
        'a list line with one space',
        '- <u>item\\\n Z</u>\n',
        '- <u>item\\\n  </u>\n',
      ],
      [
        'a lazy list line after a two-space break',
        '- <u>item  \nZ</u>\n',
        '- <u>item  \n  </u>\n',
      ],
    ] as const)
      test(`${name} reopens as the edited document (${JSON.stringify(ending)})`, async () => {
        const at = (text: string) => text.replaceAll('\n', ending)
        const result = await edit(at(source), (session) => {
          session.caret('Z')
          const to = session.view.state.selection.from
          session.view.dispatch(session.view.state.tr.delete(to - 1, to))
        })
        expect(result).toBe(at(saved))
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
