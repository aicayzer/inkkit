import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts: its Cloudflare and TanStack Start plugins have no place in a test that reads pages as files.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
})
