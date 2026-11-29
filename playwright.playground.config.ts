import { defineConfig } from '@playwright/test'
import normal from './playwright.config'

// The playground controls, which only playground and
// preset changes can break.
export default defineConfig(normal, {
  testIgnore: [],
  testMatch: [/playground-(tools|themes)\.spec/],
  outputDir: '_local/playwright/playground/results',
  reporter: [['list']],
})
