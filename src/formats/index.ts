import type { DocumentFormat } from '../types'
import { markdownFormat } from './markdown'
import { richTextFormat } from './rich-text'
import { textFormat } from './text'
import type { FormatHandler } from './types'

export type {
  FormatHandler,
  FormatSource,
  FormatOutput,
  SavedText,
} from './types'

export const documentFormats = [
  'md',
  'txt',
  'rtf',
] as const satisfies readonly DocumentFormat[]

export const defaultFormats = [
  'md',
  'txt',
] as const satisfies readonly DocumentFormat[]

export const formatHandlers: Readonly<Record<DocumentFormat, FormatHandler>> = {
  md: markdownFormat,
  txt: textFormat,
  rtf: richTextFormat,
}
const everyFormat: [
  Exclude<DocumentFormat, (typeof documentFormats)[number]>,
] extends [never]
  ? true
  : never = true
void everyFormat
