import { createSearch } from '@withmarfa/docs-kit/server'
import { source } from './source'

export const { searchServer } = createSearch(source, {
  kindOf: (page) => (page.path.startsWith('guides/') ? 'guide' : 'reference'),
  kindWeights: { guide: 5, reference: 0 },
  isConcept: (page) => page.path.startsWith('(home)/concepts/'),
})
