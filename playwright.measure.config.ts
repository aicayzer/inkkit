import { defineConfig } from '@playwright/test'
import normal from './playwright.config'

export default defineConfig(normal, {
  testDir: './scripts/measure-browser',
  testIgnore: [],
  outputDir: '_local/playwright/measure/results',
  reporter: [['list']],
})
