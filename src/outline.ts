import { leadingBOMLength } from './bom'
import type { Ctx } from '@milkdown/kit/ctx'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { clipboardText } from './clipboard'
import { revealCalloutAncestors } from './callouts'
import { InkKitError, type DocumentVersion, type Heading } from './types'
import { Preservation } from './preserve'

export interface OutlineContext extends DocumentVersion {
  key: string
}
interface LocatedHeading {
  node: ProseNode
  position: number
}
interface SourceNode {
  type: string
  depth?: number
  position?: { start: { offset?: number } }
  children?: SourceNode[]
}
function formattedLocations(doc: ProseNode): LocatedHeading[] {
  const headings: LocatedHeading[] = []
  doc.descendants((node, position) => {
    if (node.type.name === 'heading') headings.push({ node, position })
  })
  return headings
}
function sourceLocations(ctx: Ctx, source: string): LocatedHeading[] {
  const cached = sourceOutlines.get(ctx)
  if (cached?.source === source) return cached.headings
  const preservation = Preservation.read(ctx, source)
  const tree = preservation.sourceTree as unknown as SourceNode
  const positions: { position: number; level: number }[] = []
  const bom = leadingBOMLength(source)
  const visit = (node: SourceNode) => {
    if (node.type === 'heading' && node.position?.start.offset != null)
      positions.push({
        position: node.position.start.offset + bom,
        level: node.depth!,
      })
    node.children?.forEach(visit)
  }
  visit(tree)
  const parsed = formattedLocations(preservation.baseline)
  if (
    positions.length !== parsed.length ||
    positions.some(
      (item, index) => item.level !== parsed[index]!.node.attrs.level,
    )
  )
    throw new InkKitError(
      'preservation',
      'The current Markdown headings cannot be located safely',
    )
  const headings = parsed.map((heading, index) => ({
    ...heading,
    position: positions[index]!.position,
  }))
  sourceOutlines.set(ctx, { source, headings })
  return headings
}
const sourceOutlines = new WeakMap<
  Ctx,
  { source: string; headings: LocatedHeading[] }
>()
function entry(heading: LocatedHeading, context: OutlineContext): Heading {
  return Object.freeze({
    id: `heading:${context.key}:${heading.position}`,
    level: Number(heading.node.attrs.level),
    text: clipboardText(heading.node.content),
    documentId: context.documentId,
    generation: context.generation,
    revision: context.revision,
  })
}
export function collectFormattedHeadings(
  doc: ProseNode,
  context: OutlineContext,
): readonly Heading[] {
  return Object.freeze(
    formattedLocations(doc).map((item) => entry(item, context)),
  )
}
export function collectSourceHeadings(
  ctx: Ctx,
  source: string,
  context: OutlineContext,
): readonly Heading[] {
  return Object.freeze(
    sourceLocations(ctx, source).map((item) => entry(item, context)),
  )
}
function currentLocation(
  locations: LocatedHeading[],
  requested: Heading,
  context: OutlineContext,
): number {
  for (const location of locations) {
    const current = entry(location, context)
    if (
      current.id === requested.id &&
      current.documentId === requested.documentId &&
      current.generation === requested.generation &&
      current.revision === requested.revision &&
      current.level === requested.level &&
      current.text === requested.text
    )
      return location.position
  }
  throw new InkKitError('stale-document', 'The heading is no longer current')
}
export function sourceHeadingPosition(
  ctx: Ctx,
  source: string,
  requested: Heading,
  context: OutlineContext,
): number {
  return currentLocation(sourceLocations(ctx, source), requested, context)
}
export function navigateFormattedHeading(
  view: EditorView,
  requested: Heading,
  context: OutlineContext,
  placeAtStart?: (position: number) => void,
): boolean {
  const position = currentLocation(
    formattedLocations(view.state.doc),
    requested,
    context,
  )
  revealCalloutAncestors(view, position + 1)
  const selected = view.state.tr.setSelection(
    TextSelection.create(view.state.doc, position + 1),
  )
  view.dispatch(placeAtStart ? selected : selected.scrollIntoView())
  view.focus()
  placeAtStart?.(position + 1)
  return true
}
