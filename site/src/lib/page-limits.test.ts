import * as vitest from 'vitest'
import path from 'node:path'
import {
  definePageLimitsSuite,
  type Limits,
} from '@withmarfa/docs-kit/page-limits'
import config from './page-limits.json'

definePageLimitsSuite({
  vitest,
  contentDir: path.resolve('content/docs'),
  limits: config as Limits,
  // The reference pages include files that `scripts/reference.mjs` writes.
  check: { generatedRoot: 'generated/' },
})
