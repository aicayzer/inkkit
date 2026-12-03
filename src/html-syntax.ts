const blockNames = new Set(
  (
    'address article aside base basefont blockquote body caption center col ' +
    'colgroup dd details dialog dir div dl dt fieldset figcaption figure ' +
    'footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe ' +
    'legend li link main menu menuitem nav noframes ol optgroup option p ' +
    'param search section summary table tbody td tfoot th thead title tr ' +
    'track ul'
  ).split(' '),
)

const attribute = String.raw`\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:[^\s"'=<>\x60]+|'[^']*'|"[^"]*"))?`
const loneTag = new RegExp(
  String.raw`^ {0,3}<(?:/([A-Za-z][A-Za-z0-9-]*)\s*|([A-Za-z][A-Za-z0-9-]*)(?:${attribute})*\s*/?)>[ \t]*$`,
)
const rawElement = /^ {0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/i
const blockElement = /^ {0,3}<\/?([A-Za-z][A-Za-z0-9-]*)(?:[ \t]|\/?>|$)/
const declaration = /^ {0,3}<(?:!--|\?|![A-Za-z]|!\[CDATA\[)/

export function continuesParagraph(line: string): boolean {
  const match = loneTag.exec(line)
  const name = (match?.[1] ?? match?.[2])?.toLowerCase()
  return (
    name !== undefined && !blockNames.has(name) && !rawElement.test(`<${name}>`)
  )
}

export function startsHTMLBlock(text: string): boolean {
  const line = text.split(/\r\n|\r|\n/, 1)[0]!
  if (rawElement.test(line) || declaration.test(line)) return true
  const name = blockElement.exec(line)?.[1]?.toLowerCase()
  return (name !== undefined && blockNames.has(name)) || loneTag.test(line)
}
