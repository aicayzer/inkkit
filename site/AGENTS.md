# InkKit's documentation site

The site at inkkit.withmarfa.com: Fumadocs on TanStack Start, served by one Cloudflare Worker. Its layout, styles, search, Markdown copies, `llms.txt` and Worker stages come from `@withmarfa/docs-kit`, which docs.marfa.so also uses; a gap in the kit goes to the kit, not around it in `site/`. The top bar, with its mark and "by WithMarfa", is the kit's, set up in `src/components/site.tsx`. InkKit's own pieces are the landing page (`src/components/home.tsx`), the playground (`src/routes/playground.tsx` and `src/components/live-editor.tsx`), the redirect in `src/server.ts` and `version.json`. The root `AGENTS.md` still applies.

## Pages

- Pages are in `content/docs/`. The landing page is `index.mdx` at `/`, outside both sidebars. The two sections are folders with their own `meta.json`: `docs/` (`/docs`, the overview, guides and concepts) and `reference/` (`/reference`, the lookup pages). The playground at `/playground` is a route, not a page. Agents read the pages first, as the Markdown copies at `<page>.md` and `llms.txt`, so give the right context and nothing more.
- A page that moves keeps its old address only through a redirect in `src/server.ts`, and only when something outside the site links to it, such as the NOTICE in a published package.
- Write to the [Marfa docs style guide](https://github.com/withmarfa/docs/blob/main/STYLE.md): one job per page, the everyday path first, American English. Frontmatter holds `title`, `description`, `job` and `kind` (`concept`, `how-to`, `tutorial` or `reference`).
- Never restate the API. The reference pages include files that `scripts/reference.mjs` writes from the package's doc comments, `src/style.css` and `src/labels.ts`; change those sources, not a page. The Styling and Labels pages group their entries by name, and `pnpm test:docs` fails on a token or label that no group in `scripts/reference.mjs` takes.
- A new or rewritten page goes to a fresh reviewer who asks what can go, what is said twice and what an agent would miss, and the cuts repeat until a round finds nothing. The writer never reviews its own page.

## Checks

- `pnpm test:docs` at the root writes the reference, fails on an export or host-facing member with no doc comment or a code missing from the Errors or Markdown support page, and type-checks every TypeScript sample against the built package. Run `pnpm build` first.
- `pnpm --filter inkkit-site test` checks every page against `src/lib/page-limits.json`: a word limit by kind, a cap on terminal lines, and a limit and reason for each reference page. A page that grows past its limit needs a cut or a reasoned entry there.
- `pnpm --filter inkkit-site dev` serves the site on port 3100; `build` prerenders it. Judge the landing page and the playground by screenshots in light and dark, at desktop and phone width.
- A merge to `main` that touches the site or the package publishes it through `.github/workflows/site.yml`, which then checks that `/version.json` reports the commit.
