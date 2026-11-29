import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function scope(paths, { versionOnly = false } = {}) {
  const prose = (path) =>
    /^(README|AGENTS|CLAUDE)\.md$/.test(path) || /^docs\/.*\.md$/.test(path)
  // The documentation site: its pages, components, scripts and Worker.
  const site = (path) => path.startsWith('site/')
  const routing = (path) =>
    ['scripts/ci-scope.mjs', 'scripts/ci-scope.test.mjs'].includes(path)
  // A release pull request changes only the version; the tag runs every lane.
  const version = (path) => versionOnly && path === 'package.json'
  // The Swift package reads the shared RTF fixtures; the workflow edits that
  // define its job must also run it.
  const swift = (path) =>
    path === 'Package.swift' ||
    path === '.github/workflows/ci.yml' ||
    path.startsWith('apple/') ||
    path.startsWith('test/formats/rtf/fixtures/')
  const swiftOnly = (path) =>
    path === 'Package.swift' || path.startsWith('apple/')
  // Files the browser suites cannot read: they serve the playground and src
  // through vite.browser.config.mjs, not the packed build. Any other path runs
  // them, so a new file errs towards running.
  const notBrowser = (path) =>
    prose(path) ||
    site(path) ||
    routing(path) ||
    version(path) ||
    swiftOnly(path) ||
    // Unit test files and the rich-text formats' tests and fixtures. Shared
    // case lists and helpers elsewhere in test/ are also read by browser specs.
    /^test\/[^/]+\.test\.ts$/.test(path) ||
    path.startsWith('test/formats/') ||
    (path.startsWith('scripts/') &&
      !path.startsWith('scripts/interop/consumer/') &&
      !/^scripts\/(browser-fixture.*|test-browser|install-browsers)\.mjs$/.test(
        path,
      )) ||
    [
      '.github/workflows/release.yml',
      'vitest.config.ts',
      'vite.package.config.ts',
      'tsconfig.build.json',
      'playwright.built.config.ts',
      'playwright.playground.config.ts',
      'playwright.diagnostics.config.ts',
      'playwright.measure.config.ts',
      'NOTICE',
      'LICENSE',
    ].includes(path)
  // The playground specs run in their own lane.
  const playground = (path) =>
    path.startsWith('playground/') ||
    path === 'src/style.css' ||
    path.startsWith('src/themes/') ||
    path.startsWith('scripts/interop/consumer/') ||
    /^test\/browser\/(playground-.*|fixtures)\.(spec\.)?ts$/.test(path) ||
    /^(playwright.*\.ts|vite.*\.(ts|mjs)|pnpm-lock\.yaml)$/.test(path) ||
    (path === 'package.json' && !versionOnly) ||
    /^scripts\/(browser-fixture.*|test-browser|ci-scope)\.mjs$/.test(path) ||
    path === '.github/workflows/ci.yml'
  const editor = (path) =>
    !prose(path) &&
    !site(path) &&
    !routing(path) &&
    !version(path) &&
    !swiftOnly(path)
  return {
    editor: paths.length === 0 || paths.some(editor),
    browser: paths.length === 0 || paths.some((path) => !notBrowser(path)),
    // The site builds from the package, and its reference from the package's
    // declarations, so an editor change builds it too.
    site:
      paths.length === 0 || paths.some((path) => site(path) || editor(path)),
    swift: paths.length === 0 || paths.some(swift),
    playground: paths.length === 0 || paths.some(playground),
  }
}

// Whether the only lines a pull request changes in package.json are its version.
export function onlyVersionChanged(diff) {
  const changed = diff
    .split('\n')
    .filter((line) => /^[-+]/.test(line) && !/^(---|\+\+\+) /.test(line))
  return (
    changed.length === 2 &&
    changed[0].startsWith('-') &&
    changed[1].startsWith('+') &&
    changed.every((line) => /^[-+]\s*"version": "[^"]+",?$/.test(line))
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { EVENT, BASE, HEAD, GITHUB_OUTPUT } = process.env
  let result = {
    editor: true,
    browser: true,
    site: true,
    swift: true,
    playground: true,
  }
  // Tags, manual/reusable release runs and missing history retain every gate.
  if (EVENT === 'pull_request' && BASE && !/^0+$/.test(BASE) && HEAD) {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
    const paths = git(
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      `${BASE}...${HEAD}`,
    )
      .split('\0')
      .filter(Boolean)
    const versionOnly =
      paths.includes('package.json') &&
      onlyVersionChanged(
        git('diff', '--unified=0', `${BASE}...${HEAD}`, '--', 'package.json'),
      )
    result = scope(paths, { versionOnly })
  }
  appendFileSync(
    GITHUB_OUTPUT,
    Object.entries(result)
      .map(([lane, on]) => `${lane}=${on}\n`)
      .join(''),
  )
}
