import react from '@vitejs/plugin-react'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import mdx from 'fumadocs-mdx/vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import { execSync } from 'node:child_process'

/** The commit this build is from, which `/version.json` serves. */
function buildCommit(): string {
  if (process.env.BUILD_COMMIT) return process.env.BUILD_COMMIT
  try {
    const head = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
    const dirty = execSync('git status --porcelain', {
      encoding: 'utf8',
    }).trim()
    return dirty ? `${head}-dirty` : head
  } catch {
    return 'unknown'
  }
}

export default defineConfig({
  define: {
    __BUILD_COMMIT__: JSON.stringify(buildCommit()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __POSTHOG_KEY__: JSON.stringify(
      process.env.POSTHOG_PROJECT_KEY_SITES ?? '',
    ),
  },
  server: { port: 3100 },
  plugins: [
    mdx(),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tanstackStart({
      pages: [{ path: '/' }, { path: '/llms.txt' }, { path: '/llms-full.txt' }],
      prerender: {
        enabled: true,
        // `/version.json` must answer from the Worker, never a frozen file.
        filter: (page: { path: string }) => !page.path.endsWith('version.json'),
      },
    }),
    react(),
  ],
  resolve: {
    tsconfigPaths: true,
    dedupe: ['react', 'react-dom'],
  },
})
