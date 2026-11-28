import { expect, test } from '@playwright/test'

const moduleUrl = `/@fs${process.cwd()}/src/core.ts`
const route = ['clipboard', 'drop'] as const

for (const kind of route)
  for (const withAdapter of [false, true])
    test(`a ${kind} of an image ${withAdapter ? 'is imported with an adapter' : 'is refused without one'}`, async ({
      page,
    }) => {
      await page.goto('/')
      await page.waitForFunction(() => Boolean(window.inkkitPlayground))
      const result = await page.evaluate(
        async ({ moduleUrl, kind, withAdapter }) => {
          const { InkKitEditor } = (await import(
            moduleUrl
          )) as typeof import('../../src/core')
          const root = document.createElement('div')
          document.body.append(root)
          const errors: string[] = []
          const editor = await InkKitEditor.mount(
            root,
            { changed() {}, error: (error) => errors.push(error.code) },
            withAdapter
              ? {
                  images: {
                    presentation: () => undefined,
                    exportImage: async () => ({
                      bytes: new Uint8Array([1]),
                      mimeType: 'image/png',
                    }),
                    importImage: async () => ({ reference: 'images/a.png' }),
                  },
                }
              : {},
          )
          try {
            editor.loadDocument({
              documentId: 'refusal',
              generation: 1,
              format: 'md',
              text: 'Before\n',
            })
            const transfer = new DataTransfer()
            transfer.items.add(
              new File([new Uint8Array([1, 2, 3])], 'shot.png', {
                type: 'image/png',
              }),
            )
            const target = root.querySelector('.ProseMirror')!
            const rect = target.getBoundingClientRect()
            const event =
              kind === 'drop'
                ? new DragEvent('drop', {
                    dataTransfer: transfer,
                    bubbles: true,
                    cancelable: true,
                    clientX: rect.left + 20,
                    clientY: rect.top + 10,
                  })
                : new ClipboardEvent('paste', {
                    clipboardData: transfer,
                    bubbles: true,
                    cancelable: true,
                  })
            target.dispatchEvent(event)
            await new Promise((resolve) => setTimeout(resolve, 50))
            return {
              errors,
              prevented: event.defaultPrevented,
              text: editor.snapshot().text,
            }
          } finally {
            await editor.destroy()
            root.remove()
          }
        },
        { moduleUrl, kind, withAdapter },
      )
      if (withAdapter) expect(result.errors).toEqual([])
      else {
        expect(result.errors).toEqual(['image-unsupported'])
        expect(result.prevented).toBe(true)
        expect(result.text).toBe('Before\n')
      }
      if (withAdapter && kind === 'clipboard')
        expect(result.text).toContain('images/a.png')
    })

for (const kind of route)
  test(`a ${kind} of an image-only input in source mode is refused without an adapter`, async ({
    page,
  }) => {
    await page.goto('/')
    await page.waitForFunction(() => Boolean(window.inkkitPlayground))
    const result = await page.evaluate(
      async ({ moduleUrl, kind }) => {
        const { InkKitEditor } = (await import(
          moduleUrl
        )) as typeof import('../../src/core')
        const root = document.createElement('div')
        document.body.append(root)
        const errors: string[] = []
        const editor = await InkKitEditor.mount(
          root,
          { changed() {}, error: (error) => errors.push(error.code) },
          {},
        )
        try {
          editor.loadDocument({
            documentId: 'source-refusal',
            generation: 1,
            format: 'md',
            text: 'Before\n',
          })
          editor.setEditingMode('source')
          const transfer = new DataTransfer()
          transfer.items.add(
            new File([new Uint8Array([1, 2, 3])], 'shot.png', {
              type: 'image/png',
            }),
          )
          const area = root.querySelector('textarea')!
          const event =
            kind === 'drop'
              ? new DragEvent('drop', {
                  dataTransfer: transfer,
                  bubbles: true,
                  cancelable: true,
                })
              : new ClipboardEvent('paste', {
                  clipboardData: transfer,
                  bubbles: true,
                  cancelable: true,
                })
          area.dispatchEvent(event)
          await new Promise((resolve) => setTimeout(resolve, 50))
          return {
            errors,
            prevented: event.defaultPrevented,
            text: editor.snapshot().text,
          }
        } finally {
          await editor.destroy()
          root.remove()
        }
      },
      { moduleUrl, kind },
    )
    expect(result.errors).toEqual(['image-unsupported'])
    expect(result.prevented).toBe(true)
    expect(result.text).toBe('Before\n')
  })

for (const imageDrops of ['refuse', 'host'] as const)
  for (const surface of ['formatted', 'source'] as const)
    test(`a ${surface} drop of an image file with only a file adapter and imageDrops ${imageDrops} is ${imageDrops === 'refuse' ? 'refused' : 'left to the host'}`, async ({
      page,
    }) => {
      await page.goto('/')
      await page.waitForFunction(() => Boolean(window.inkkitPlayground))
      const results = await page.evaluate(
        async ({ moduleUrl, imageDrops, surface }) => {
          const { InkKitEditor } = (await import(
            moduleUrl
          )) as typeof import('../../src/core')
          const root = document.createElement('div')
          document.body.append(root)
          const errors: string[] = []
          const editor = await InkKitEditor.mount(
            root,
            { changed() {}, error: (error) => errors.push(error.code) },
            {
              files: {
                resolve: async () => ({ kind: 'missing' }),
                imageDrops,
              },
            },
          )
          try {
            editor.loadDocument({
              documentId: 'drop-refusal',
              generation: 1,
              format: 'md',
              text: 'Before\r\n',
            })
            if (surface === 'source') editor.setEditingMode('source')
            const drop = async (text: string) => {
              errors.length = 0
              const transfer = new DataTransfer()
              if (text) transfer.setData('text/plain', text)
              transfer.items.add(
                new File([new Uint8Array([1, 2, 3])], 'shot.png', {
                  type: 'image/png',
                }),
              )
              const target =
                surface === 'source'
                  ? root.querySelector('textarea')!
                  : root.querySelector('.ProseMirror')!
              const rect = target.getBoundingClientRect()
              const event = new DragEvent('drop', {
                dataTransfer: transfer,
                bubbles: true,
                cancelable: true,
                clientX: rect.left + 20,
                clientY: rect.top + 10,
              })
              target.dispatchEvent(event)
              await new Promise((resolve) => setTimeout(resolve, 50))
              return {
                errors: [...errors],
                prevented: event.defaultPrevented,
                text: editor.snapshot().text,
              }
            }
            return { alone: await drop(''), withText: await drop('Café 😀') }
          } finally {
            await editor.destroy()
            root.remove()
          }
        },
        { moduleUrl, imageDrops, surface },
      )
      if (imageDrops === 'host') {
        expect(results.alone.errors).toEqual([])
        // ProseMirror takes a formatted drop even when it inserts nothing; the textarea doesn't.
        if (surface === 'source') expect(results.alone.prevented).toBe(false)
        expect(results.alone.text).toBe('Before\r\n')
        expect(results.withText.errors).toEqual([])
        return
      }
      expect(results.alone).toEqual({
        errors: ['image-unsupported'],
        prevented: true,
        text: 'Before\r\n',
      })
      if (surface === 'formatted')
        // The text that came with the image is refused with it.
        expect(results.withText).toEqual({
          errors: ['image-unsupported'],
          prevented: true,
          text: 'Before\r\n',
        })
      else {
        // The text surface inserts the text, so the browser keeps the drop.
        expect(results.withText.errors).toEqual([])
        expect(results.withText.prevented).toBe(false)
      }
    })
