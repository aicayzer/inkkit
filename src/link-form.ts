import { withoutLeadingBOM } from './bom'
import type { Link, Nodes, Root } from 'mdast'

/** `literal` is a bare URL, `www.` or email address, `angle` one in angle brackets, `null` link syntax including references. Editing keeps each form. */
export type LinkForm = 'literal' | 'angle' | null

interface Located {
  position?: { start: { offset?: number } }
}

export function linkForm(node: Located, source: string): LinkForm {
  const start = node.position?.start.offset
  // GFM finds addresses after punctuation in a later pass that gives them no position; nothing else makes a link without one.
  if (start == null) return 'literal'
  const first = source[start]
  return first === '<' ? 'angle' : first === '[' ? null : 'literal'
}

/** Set on the transaction that inserts HTML paste, whose links the editor keeps where the reader would not link their text. */
export const importedLinksMeta = 'inkkitImportedLinks'

export function followsText(text: string, href: string): boolean {
  return (
    href === text ||
    (href === `http://${text}` && /^www\./i.test(text)) ||
    href === `mailto:${text}`
  )
}

export function remarkLinkForms() {
  return (tree: Root, file: { value?: unknown }) => {
    // Positions count from after a byte order mark.
    const source = withoutLeadingBOM(String(file.value ?? ''))
    const visit = (node: Nodes) => {
      if (node.type === 'link')
        (node as Link).data = {
          ...node.data,
          inkkitLinkForm: linkForm(node, source),
        } as Link['data']
      if ('children' in node) node.children.forEach(visit)
    }
    visit(tree)
  }
}
