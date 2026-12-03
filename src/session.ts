import {
  InkKitError,
  type DocumentContext,
  type DocumentVersion,
} from './types'

export interface SessionCapture extends DocumentVersion {
  readonly key: string
  isCurrent(options?: { editability?: boolean }): boolean
  isLoaded(): boolean
}

/** Each load brings a greater `generation`; `revision` counts content changes within it. Asynchronous work captures the session and asks the capture whether it is still current. */
export class DocumentSession {
  private documentId = ''
  private loaded?: number
  private revisions = 0
  private modes = 0
  private editability = 0
  private operations = 0

  get generation(): number | undefined {
    return this.loaded
  }

  get revision(): number {
    return this.revisions
  }

  version(): DocumentVersion {
    return {
      documentId: this.documentId,
      generation: this.loaded ?? 0,
      revision: this.revisions,
    }
  }

  checkLoad(generation: number, name: string): void {
    if (this.loaded !== undefined && generation <= this.loaded)
      throw new InkKitError(
        'invalid-argument',
        `${name} must be greater than the loaded generation, ${this.loaded}`,
      )
  }

  load(documentId: string, generation: number): void {
    this.checkLoad(generation, 'generation')
    this.documentId = documentId
    this.loaded = generation
    this.revisions = 0
  }

  changed(): void {
    this.revisions += 1
  }

  mark(): { revision: number; modes: number; editability: number } {
    return {
      revision: this.revisions,
      modes: this.modes,
      editability: this.editability,
    }
  }

  restore(mark: ReturnType<DocumentSession['mark']>): void {
    this.revisions = mark.revision
    this.modes = mark.modes
    this.editability = mark.editability
  }

  modeChanged(): void {
    this.modes += 1
  }

  editabilityChanged(): void {
    this.editability += 1
  }

  close(): void {
    this.loaded = undefined
  }

  context(): DocumentContext {
    return {
      documentId: this.documentId,
      generation: this.loaded ?? 0,
      operationId: `${this.loaded ?? 0}:${++this.operations}`,
    }
  }

  capture(): SessionCapture {
    const { documentId, generation, revision } = this.version()
    const loaded = this.loaded
    const modes = this.modes
    const editability = this.editability
    const isLoaded = () => loaded !== undefined && loaded === this.loaded
    return Object.freeze({
      documentId,
      generation,
      revision,
      key: `${generation}:${revision}:${modes}`,
      isLoaded,
      isCurrent: (options?: { editability?: boolean }) =>
        isLoaded() &&
        revision === this.revisions &&
        modes === this.modes &&
        (!options?.editability || editability === this.editability),
    })
  }
}
