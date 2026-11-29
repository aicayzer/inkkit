/**
 * The colors InkKit's editor gives code (`src/style.css` and the Standard
 * theme): One Light and One Dark hues without the blues, at AA contrast. The
 * site's code blocks use them too, so code reads the same in the docs as in
 * the editor beside them. Names, types and operators stay in the text color.
 */
type Palette = {
  text: string
  background: string
  comment: string
  keyword: string
  string: string
  number: string
  title: string
  attr: string
}

const light: Palette = {
  text: '#1f1f1f',
  background: '#ffffff',
  comment: '#6e6e6e',
  keyword: '#a626a4',
  string: '#3b763a',
  number: '#8d6001',
  title: '#8d6101',
  attr: '#c82c1e',
}

const dark: Palette = {
  text: '#e4e4e4',
  background: '#181818',
  comment: '#99999a',
  keyword: '#c77bde',
  string: '#98c379',
  number: '#d19a66',
  title: '#e5c07b',
  attr: '#e37981',
}

// TextMate scopes for each of InkKit's highlight classes, in the order the
// editor's stylesheet lists them. A later rule wins over an earlier one.
function theme(name: string, type: 'light' | 'dark', c: Palette) {
  return {
    name,
    type,
    colors: {
      'editor.foreground': c.text,
      'editor.background': c.background,
    },
    tokenColors: [
      { settings: { foreground: c.text } },
      {
        scope: ['comment', 'punctuation.definition.comment', 'markup.quote'],
        settings: { foreground: c.comment, fontStyle: 'italic' },
      },
      {
        scope: [
          'keyword',
          'storage',
          'constant.language',
          'support.type.primitive',
          'support.type.builtin',
          'support.class.builtin',
          'support.class.promise',
        ],
        settings: { foreground: c.keyword },
      },
      {
        scope: ['keyword.operator', 'storage.type.function.arrow'],
        settings: { foreground: c.text },
      },
      {
        scope: [
          'string',
          'string.regexp',
          'punctuation.definition.string',
          'markup.inserted',
        ],
        settings: { foreground: c.string },
      },
      {
        scope: [
          'constant.numeric',
          'constant.character',
          'markup.underline.link',
          'markup.list punctuation.definition.list',
        ],
        settings: { foreground: c.number },
      },
      {
        scope: [
          'entity.name.function',
          'entity.name.class',
          'entity.name.tag',
          'entity.name.section',
          'markup.heading',
          'entity.other.attribute-name.class',
          'entity.other.attribute-name.id',
        ],
        settings: { foreground: c.title },
      },
      {
        scope: [
          'entity.other.attribute-name',
          'support.type.property-name',
          'variable.other.constant.property',
          'markup.deleted',
        ],
        settings: { foreground: c.attr },
      },
      { scope: 'markup.italic', settings: { fontStyle: 'italic' } },
      { scope: 'markup.bold', settings: { fontStyle: 'bold' } },
    ],
  }
}

export const codeThemes = {
  light: theme('inkkit-light', 'light', light),
  dark: theme('inkkit-dark', 'dark', dark),
}
