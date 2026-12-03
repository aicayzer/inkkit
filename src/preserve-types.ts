export interface Block {
  start: number
  end: number
  form: string
  ast: SourceNode
}

export interface SourceNode {
  type: string
  value?: string
  children?: SourceNode[]
  position?: { start: { offset?: number }; end: { offset?: number } }
  [key: string]: unknown
}

/** By parent, the original index of each moved child, by its current index. A parent is known by its type and where it starts in the source, since a list starts where its first item does. */
export type Reorder = Map<string, Map<number, number>>

export interface Neighbour {
  ordered: unknown
  marker: string
}

export type Gutters = readonly [authored: string, canonical: string]

export type Kept = 'unchanged' | 'moved' | 'edited' | 'canonical'

export interface Carried {
  moved: Map<number, number>
  children: boolean
  within: Set<number>
}

export const nothingCarried: Carried = {
  moved: new Map(),
  children: false,
  within: new Set(),
}

export interface Pairing {
  positions: Array<number | undefined>
  carried: Carried
}

export interface Run {
  previous?: number
  next?: number
}
