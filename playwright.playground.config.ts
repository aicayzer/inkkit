import { defineConfig } from '@playwright/test'
import normal from './playwright.config'

export default defineConfig(normal, {
  testIgnore: [],
  testMatch: [/playground-(tools|themes)\.spec/],
  outputDir: '_local/playwright/playground/results',
  reporter: [['list']],
})
