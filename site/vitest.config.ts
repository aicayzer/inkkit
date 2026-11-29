import { defineConfig } from 'vitest/config'

// Apart from vite.config.ts, whose Cloudflare and TanStack Start plugins have
// no place in a test that reads the pages as files.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
})
