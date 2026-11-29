import react from '@vitejs/plugin-react'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import mdx from 'fumadocs-mdx/vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import { buildDefines, prerenderFilter } from '@withmarfa/docs-kit/vite'

export default defineConfig({
  define: buildDefines({
    commitEnv: 'BUILD_COMMIT',
    posthogKeyEnv: 'POSTHOG_PROJECT_KEY_SITES',
  }),
  server: { port: 3100 },
  // InkKit's oldest supported engines. A lower target makes Lightning CSS
  // rewrite `light-dark()` into variables that InkKit's `color-scheme` never
  // sets, which empties every themed color.
  build: { cssTarget: ['chrome123', 'safari17.5', 'firefox125'] },
  plugins: [
    mdx(),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tanstackStart({
      pages: [
        { path: '/' },
        { path: '/llms.txt' },
        { path: '/llms-full.txt' },
        { path: '/sitemap.xml' },
      ],
      prerender: {
        enabled: true,
        // `/version.json` must answer from the Worker, never a frozen file, and
        // the search API answers its query.
        filter: prerenderFilter({ files: ['version.json'], trees: ['/api'] }),
      },
    }),
    react(),
  ],
  resolve: {
    tsconfigPaths: true,
    dedupe: ['react', 'react-dom'],
  },
})
