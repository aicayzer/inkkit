import { editorViewCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import { rawOffset } from '../source'
import { printableText } from '../print'
import type { FormatHandler, FormatSource } from './types'

function paragraph(ctx: Ctx, text: string): FormatSource {
  const { schema } = ctx.get(editorViewCtx).state
  return {
    baseline: schema.topNodeType.create(
      null,
      schema.nodes.paragraph!.create(
        null,
        text ? schema.text(text) : undefined,
      ),
    ),
  }
}

/** `test/formats/boundary.test.ts` checks that it imports no Markdown parsing or preservation. */
export const textFormat: FormatHandler = {
  format: 'txt',
  promise: 'exact',
  literalOnly: true,
  sourceMode: false,
  formattedLabel: 'formattedEditor',
  literalLabel: 'plainTextEditor',
  headings: false,
  nativeCopy: true,
  keepsInsertedLineEndings: false,
  markdownInput: false,
  load: (ctx) => paragraph(ctx, ''),
  parse: paragraph,
  pendingExport: () => undefined,
  literalPaste: (input) => input.text,
  print: async ({ text }) => printableText(text),
  async clipboard({ snapshot, all, version, output }) {
    const text = all
      ? snapshot.text
      : snapshot.text.slice(
          rawOffset(snapshot.text, output.element().selectionStart),
          rawOffset(snapshot.text, output.element().selectionEnd),
        )
    const pre = document.createElement('pre')
    pre.textContent = text
    return {
      ...version,
      text,
      html: pre.outerHTML,
      markdown: text,
      images: [],
      diagrams: [],
    }
  },
}
