import { ctxOf } from './editor-access'
import { editorViewCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote'
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table'
import { gfmAutolinkLiteralFromMarkdown } from 'mdast-util-gfm-autolink-literal'
import { gfmFootnote } from 'micromark-extension-gfm-footnote'
import { gfmTable } from 'micromark-extension-gfm-table'
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { InkKitEditor } from '../src/editor'
import { isSafeLinkTarget, isScriptAddress } from '../src/link-safety'

// A mounted editor that tests paste and drop into.

export interface Session {
  editor: InkKitEditor
  view: EditorView
  ctx: Ctx
  errors: string[]
  /** The codes of the same errors, in the same order. */
  codes: string[]
}

export async function withEditor<T>(
  run: (session: Session) => Promise<T>,
  options: Parameters<typeof InkKitEditor.mount>[2] = {},
) {
  const errors: string[] = []
  const codes: string[] = []
  const root = document.createElement('div')
  document.body.append(root)
  const editor = await InkKitEditor.mount(
    root,
    {
      changed() {},
      copy() {},
      openLink() {},
      error: (error) => {
        errors.push(error.message)
        codes.push(error.code)
      },
    },
    options,
  )
  try {
    const ctx = ctxOf(editor)
    return await run({
      editor,
      ctx,
      view: ctx.get(editorViewCtx),
      errors,
      codes,
    })
  } finally {
    await editor.destroy()
    root.remove()
  }
}

let generation = 0
/** Loads `text` and returns the generation it was loaded as. */
export function load(session: Session, text = ''): number {
  session.errors.length = 0
  session.codes.length = 0
  session.editor.loadDocument({
    documentId: 'note',
    generation: ++generation,
    format: 'md',
    text,
  })
  return generation
}

/** Addresses that HTML import refuses, in a GitHub Flavored Markdown or
 *  strict CommonMark reading of the Markdown, or one with raw HTML off. */
export function unsafeAddresses(markdown: string): string[] {
  const found: string[] = []
  const visit = (node: Nodes) => {
    if (
      (node.type === 'link' || node.type === 'definition') &&
      !isSafeLinkTarget(node.url)
    )
      found.push(node.url)
    if (node.type === 'image' && isScriptAddress(node.url)) found.push(node.url)
    if ('children' in node) node.children.forEach(visit)
  }
  visit(
    fromMarkdown(markdown, {
      extensions: [gfmAutolinkLiteral(), gfmFootnote(), gfmTable()],
      mdastExtensions: [
        gfmAutolinkLiteralFromMarkdown(),
        gfmFootnoteFromMarkdown(),
        gfmTableFromMarkdown(),
      ],
    }),
  )
  visit(fromMarkdown(markdown))
  visit(
    fromMarkdown(markdown, {
      extensions: [{ disable: { null: ['htmlFlow', 'htmlText'] } }],
    }),
  )
  return found
}
