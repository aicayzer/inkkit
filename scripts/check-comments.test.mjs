import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  'check-comments.mjs',
)
const dir = mkdtempSync(join(tmpdir(), 'check-comments-'))
test.after(() => rmSync(dir, { recursive: true, force: true }))

// A fixture writes "@" for "/", "%" for "#" and "{at}" for "@", so no line of this file is itself a comment.
const fixture = (text) =>
  text.replaceAll('@', '/').replaceAll('%', '#').replaceAll('{at}', '@')

let counter = 0
const git = (repo, ...args) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()

function repository() {
  const repo = join(dir, `repo-${counter++}`)
  mkdirSync(repo)
  git(repo, 'init', '-q')
  git(repo, 'config', 'user.email', 'test@example.invalid')
  git(repo, 'config', 'user.name', 'test')
  return repo
}

function commit(repo, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), `${fixture(content)}\n`)
  }
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'change')
}

function run(repo, { env = {}, args = [] } = {}) {
  const result = spawnSync('node', [script, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, BASE: '', HEAD: '', ...env },
  })
  const flagged = [
    ...result.stdout.matchAll(/^::error file=([^,]*),line=(\d+)::/gm),
  ].map((match) => `${match[1]}:${match[2]}`)
  return { status: result.status, flagged, out: result.stdout + result.stderr }
}

// The lines the last commit added: a base commit with one code line, then the content.
function verdict(path, content) {
  const repo = repository()
  commit(repo, { [path]: 'const base = 1' })
  const base = git(repo, 'rev-parse', 'HEAD')
  commit(repo, { [path]: content })
  const { flagged, status } = run(repo, {
    env: { BASE: base, HEAD: git(repo, 'rev-parse', 'HEAD') },
  })
  return { flagged, status }
}

const cases = [
  [
    'an issue number in a line comment',
    'a.ts',
    '@@ fixes %123\nconst x = 1',
    ['a.ts:1'],
  ],
  [
    'an issue number in a block comment',
    'a.ts',
    '@* one\n * see %1234\n */',
    ['a.ts:2'],
  ],
  [
    'an organisation issue reference',
    'a.ts',
    '@@ see withmarfa/inkkit%12',
    ['a.ts:1'],
  ],
  [
    'an issue link',
    'a.ts',
    '@@ https://github.com/withmarfa/inkkit/issues/12',
    ['a.ts:1'],
  ],
  [
    'a pull request link in YAML',
    'a.yml',
    '% https://github.com/withmarfa/inkkit/pull/9',
    ['a.yml:1'],
  ],
  [
    'an outside bug link',
    'a.ts',
    '@@ https://bugs.webkit.org/show_bug.cgi?id=123456',
    [],
  ],
  [
    'a hex colour next to a colour word',
    'a.ts',
    '@@ the colour %000 on black',
    [],
  ],
  ['a hex colour after a colon', 'a.ts', '@@ hex: %1234', []],
  ['a hex colour in a function', 'a.ts', '@@ rgb(%123)', []],
  ['a quoted hex colour', 'a.ts', '@@ the colour `%123`', []],
  [
    'an issue number is not a colour for the text',
    'a.ts',
    '@@ see %123 for the text',
    ['a.ts:1'],
  ],
  [
    'a number next to border is an issue',
    'a.ts',
    '@@ the border %123',
    ['a.ts:1'],
  ],
  [
    'a number next to theme is an issue',
    'a.ts',
    '@@ see %1234 for the theme',
    ['a.ts:1'],
  ],
  [
    'a number next to hex but not after it',
    'a.ts',
    '@@ %123 is not a hex',
    ['a.ts:1'],
  ],
  [
    'a colour and then an issue in one line',
    'a.ts',
    '@@ colour %123, also %456',
    ['a.ts:1'],
  ],
  ['a hex colour with letters', 'a.ts', '@@ use %ff0000', []],
  ['a hex colour in a CSS declaration', 'a.css', '@* accent: %111; *@', []],
  ['a hex colour in a CSS function', 'a.css', '@* mix(%111, %222) *@', []],
  ['a bare number in CSS is an issue', 'a.css', '@* see %123 *@', ['a.css:1']],
  [
    'a number in parentheses in CSS',
    'a.css',
    '@* fixes (see %123) *@',
    ['a.css:1'],
  ],
  ['a bare number in CSS prose', 'a.css', '@* %111 *@', ['a.css:1']],
  ['a prefixed pull request number', 'a.ts', '@@ see PR%123', ['a.ts:1']],
  ['a prefixed issue number', 'a.ts', '@@ issue%9', ['a.ts:1']],
  ['a number in a string', 'a.ts', "const id = '%123'", []],
  ['a TODO', 'a.mjs', '@@ TODO later', ['a.mjs:1']],
  ['a FIXME in shell', 'a.sh', '% FIXME', ['a.sh:1']],
  ['a lower-case todo word', 'a.ts', '@@ a todo list', []],
  ['the word previously', 'a.swift', '@@ Previously this did x', ['a.swift:1']],
  ['used to be', 'a.py', '% used to be slower', ['a.py:1']],
  ['no longer is allowed', 'a.ts', '@@ no longer needed', []],
  ['a shebang', 'a.sh', '%!/usr/bin/env bash', []],
  ['a trailing comment', 'a.ts', 'const x = 1 @@ TODO', []],
  [
    'a five-line TSDoc paragraph',
    'a.ts',
    '@**\n * one\n * two\n * three\n * four\n * five\n */',
    ['a.ts:2'],
  ],
  [
    'a four-line TSDoc paragraph',
    'a.ts',
    '@**\n * one\n * two\n * three\n * four\n */',
    [],
  ],
  [
    'paragraphs split by a blank line',
    'a.ts',
    '@**\n * one\n * two\n * three\n *\n * four\n * five\n * six\n */',
    [],
  ],
  [
    'a list and tags are not paragraph lines',
    'a.ts',
    '@**\n * Summary.\n *\n * - a\n * - b\n * - c\n * - d\n * - e\n * {at}param x one\n *   two\n *   three\n *   four\n *   five\n * {at}returns six\n */',
    [],
  ],
  [
    'a code fence is not a paragraph',
    'a.ts',
    '@**\n * ```ts\n * a\n * b\n * c\n * d\n * e\n * ```\n */',
    [],
  ],
  [
    'a five-line plain block comment',
    'a.ts',
    '@*\n one\n two\n three\n four\n five\n */',
    [],
  ],
  [
    'a five-line DocC paragraph',
    'a.swift',
    '@@@ one\n@@@ two\n@@@ three\n@@@ four\n@@@ five\nfunc f() {}',
    ['a.swift:1'],
  ],
  [
    'a four-line DocC paragraph and a list',
    'a.swift',
    '@@@ one\n@@@ two\n@@@ three\n@@@ four\n@@@\n@@@ - a\n@@@ - b\n@@@ - c\n@@@ - d\n@@@ - e\nfunc f() {}',
    [],
  ],
  [
    'a long run of // lines in TypeScript',
    'a.ts',
    '@@ one\n@@ two\n@@ three\n@@ four\n@@ five\n@@ six',
    [],
  ],
  [
    'a star list line in a template string',
    'a.ts',
    'const s = `\n* see %123\n`',
    [],
  ],
  [
    'a TODO in a wrangler config',
    'site/wrangler.jsonc',
    '@@ TODO',
    ['site/wrangler.jsonc:1'],
  ],
  ['a generated file', 'site/src/routeTree.gen.ts', '@@ TODO', []],
  ['a built file', 'dist/a.js', '@@ TODO', []],
  ['Markdown', 'a.md', '<!-- TODO -->\n@@ TODO', []],
  ['an agent file', '.claude/a.ts', '@@ TODO', []],
]

for (const [name, path, content, expected] of cases)
  test(name, () => {
    const { flagged, status } = verdict(path, content)
    assert.deepEqual(flagged, expected)
    assert.equal(status, expected.length > 0 ? 1 : 0)
  })

test('only added lines are checked', () => {
  const repo = repository()
  commit(repo, { 'a.ts': '@@ TODO old\nconst x = 1' })
  const base = git(repo, 'rev-parse', 'HEAD')
  commit(repo, { 'a.ts': '@@ TODO old\nconst x = 2\n@@ TODO new' })
  const { flagged } = run(repo, {
    env: { BASE: base, HEAD: git(repo, 'rev-parse', 'HEAD') },
  })
  assert.deepEqual(flagged, ['a.ts:3'])
})

test('--all checks every line', () => {
  const repo = repository()
  commit(repo, { 'a.ts': '@@ TODO old\nconst x = 1' })
  assert.deepEqual(run(repo, { args: ['--all'] }).flagged, ['a.ts:1'])
})

test('a renamed file reports its own added lines', () => {
  const repo = repository()
  commit(repo, { 'a.ts': 'const x = 1\nconst y = 2\nconst z = 3\nconst w = 4' })
  const base = git(repo, 'rev-parse', 'HEAD')
  git(repo, 'mv', 'a.ts', 'b.ts')
  commit(repo, {
    'b.ts': 'const x = 1\nconst y = 2\n@@ TODO\nconst z = 3\nconst w = 4',
  })
  const { flagged } = run(repo, {
    env: { BASE: base, HEAD: git(repo, 'rev-parse', 'HEAD') },
  })
  assert.deepEqual(flagged, ['b.ts:3'])
})

test('an added line that looks like a file header keeps the file', () => {
  const repo = repository()
  commit(repo, { 'a.ts': '-- old\nconst x = 1\nconst y = 2' })
  const base = git(repo, 'rev-parse', 'HEAD')
  commit(repo, { 'a.ts': '++ new\nconst x = 1\nconst y = 2\n@@ TODO' })
  const { flagged } = run(repo, {
    env: { BASE: base, HEAD: git(repo, 'rev-parse', 'HEAD') },
  })
  assert.deepEqual(flagged, ['a.ts:4'])
})

test('with no base it passes and says so', () => {
  const repo = repository()
  commit(repo, { 'a.ts': '@@ TODO' })
  for (const base of ['', '0000000000000000000000000000000000000000']) {
    const { status, out } = run(repo, { env: { BASE: base } })
    assert.equal(status, 0)
    assert.match(out, /no base commit/)
  }
})

test('with a base it cannot fetch it passes and says so', () => {
  const repo = repository()
  commit(repo, { 'a.ts': '@@ TODO' })
  const { status, out } = run(repo, { env: { BASE: 'f'.repeat(40) } })
  assert.equal(status, 0)
  assert.match(out, /is not available/)
})

test('an unreadable diff fails', () => {
  const repo = repository()
  commit(repo, { 'a.ts': 'const x = 1' })
  const base = git(repo, 'rev-parse', 'HEAD')
  const { status, out } = run(repo, {
    env: { BASE: base, HEAD: 'no-such-ref' },
  })
  assert.equal(status, 2)
  assert.match(out, /cannot read the diff/)
})
