import { htmlText } from 'micromark-core-commonmark'
import type {
  Construct,
  Event,
  Extension,
  State,
  Tokenizer,
} from 'micromark-util-types'

// micromark 4.0.3 reads an unclosed `<!--` to the end of its text, again for every opener. The scan ends only at `-->`, which text after the first failed opener cannot hold either, so later openers in the same text are not read.
// The disabled name would also disable the construct when it is tried from here.
const reader: Construct = { ...htmlText, name: 'inkkitHtmlTextReader' }
const failedAt = new WeakMap<Event[], number>()

const opening: Tokenizer = function (effects, ok, nok) {
  const marks = [60, 33, 45, 45]
  let index = 0
  return start
  function start(code: number | null): State | undefined {
    if (index === 0) effects.enter('data')
    if (code !== marks[index++]) return nok(code)
    effects.consume(code)
    if (index < marks.length) return start
    effects.exit('data')
    return ok
  }
}

const comment: Construct = {
  name: 'inkkitHtmlText',
  add: 'after',
  tokenize(effects, ok, nok) {
    const context = this
    let offset = 0
    return start
    function start(code: number | null): State | undefined {
      return effects.check(
        { tokenize: opening, partial: true },
        opener,
        other,
      )(code)
    }
    function opener(code: number | null): State | undefined {
      offset = context.now().offset
      const failed = failedAt.get(context.events)
      return failed !== undefined && offset > failed
        ? nok(code)
        : effects.attempt(reader, ok, unclosed)(code)
    }
    function unclosed(code: number | null): State | undefined {
      failedAt.set(context.events, offset)
      return nok(code)
    }
    function other(code: number | null): State | undefined {
      return effects.attempt(reader, ok, nok)(code)
    }
  },
}

export const htmlTextComments: Extension = {
  disable: { null: ['htmlText'] },
  text: { 60: comment },
}
