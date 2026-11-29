// Writes the API reference from the built type definitions, so it says what the package says.
// It fails when an export, or a member of a type a host implements or calls, has no doc comment,
// and when a hand-written page leaves out a code from a closed list.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { API, SymbolFlags } from 'typescript/unstable/sync'
import { SyntaxKind } from 'typescript/unstable/ast'

const site = resolve(import.meta.dirname, '..')
const root = resolve(site, '..')
const out = resolve(site, 'generated/reference')

// The types whose every member a host reads, calls or implements.
const fullyDocumented = new Set([
  'InkKitEditor',
  'EditorOptions',
  'EditorEvents',
  'ImageAdapter',
  'FileAdapter',
  'WikiLinkAdapter',
  'FindSession',
])

const isPrivate = (member) =>
  member.kind === SyntaxKind.Constructor ||
  member.modifiers?.some((m) =>
    [SyntaxKind.PrivateKeyword, SyntaxKind.ProtectedKeyword].includes(m.kind),
  ) ||
  member.name?.kind === SyntaxKind.PrivateIdentifier

/** The doc comment before a node, as plain Markdown, or undefined. */
function docOf(node) {
  const match = node.getFullText().match(/^\s*\/\*\*([\s\S]*?)\*\//)
  if (!match) return undefined
  return match[1]
    .split('\n')
    .map((line) => line.replace(/^\s*\* ?/, '').trimEnd())
    .join('\n')
    .trim()
    .replace(/\n(?!\n)/g, ' ')
}

/** A node's own text with its leading comment and the `export` and `declare` keywords removed. */
function codeOf(node) {
  return node
    .getText()
    .replace(/^export (declare )?/, '')
    .replace(/^declare /, '')
}

function dedent(text) {
  const lines = text.split('\n')
  const indents = lines
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => line.match(/^ */)[0].length)
  const cut = indents.length ? Math.min(...indents) : 0
  return [lines[0], ...lines.slice(1).map((line) => line.slice(cut))].join('\n')
}

/** A class or interface as published, without its private members. */
function declarationText(node) {
  if (!node.members) return codeOf(node)
  const full = node.getSourceFile().text
  let text = ''
  let cursor = node.getStart()
  for (const member of node.members) {
    if (!isPrivate(member)) continue
    text += full.slice(cursor, member.pos)
    cursor = member.end
  }
  text += full.slice(cursor, node.end)
  return text.replace(/^export (declare )?/, '').replace(/\n\s*\n/g, '\n')
}

function load() {
  const api = new API({ cwd: root })
  const config = resolve(site, 'scripts/api-tsconfig.json')
  const snapshot = api.updateSnapshot({ openProjects: [config] })
  try {
    const project = snapshot.getProject(config)
    const source = project.program.getSourceFile(
      resolve(root, 'dist/index.d.ts'),
    )
    if (!source)
      throw new Error('Run `pnpm build` first: dist/index.d.ts is missing.')
    const exports = project.checker.getExportsOfModule(
      project.checker.getSymbolAtLocation(source),
    )
    return exports.map((symbol) => {
      const target =
        symbol.flags & SymbolFlags.Alias
          ? project.checker.getAliasedSymbol(symbol)
          : symbol
      const node = target.declarations[0].resolve(project)
      // Overloads share one entry: the first doc comment, and every signature.
      const members = []
      for (const member of node.members ?? []) {
        if (isPrivate(member)) continue
        const name = member.name.getText()
        const code = dedent(member.getText())
        const seen = members.find((m) => m.name === name)
        if (seen) {
          seen.code += `\n${code}`
          seen.doc ??= docOf(member)
        } else members.push({ name, doc: docOf(member), code })
      }
      return {
        name: symbol.name,
        file: node.getSourceFile().fileName.split('/').pop(),
        kind: SyntaxKind[node.kind],
        doc: docOf(node),
        code: dedent(declarationText(node)),
        members,
      }
    })
  } finally {
    snapshot.dispose()
    api.close()
  }
}

function problems(entries) {
  const found = []
  for (const entry of entries) {
    if (!entry.doc) found.push(`${entry.name} has no doc comment`)
    if (fullyDocumented.has(entry.name))
      for (const member of entry.members)
        if (!member.doc)
          found.push(`${entry.name}.${member.name} has no doc comment`)
  }
  const closedLists = [
    ['editorErrorCodes', 'content/docs/reference/errors.mdx'],
    ['formatLossCodes', 'content/docs/(home)/concepts/formats.mdx'],
  ]
  const types = readFileSync(resolve(root, 'src/types.ts'), 'utf8')
  for (const [list, page] of closedLists) {
    const body = types.match(new RegExp(`${list} = \\[([\\s\\S]*?)\\]`))?.[1]
    if (!body) throw new Error(`src/types.ts has no ${list}`)
    const text = readFileSync(resolve(site, page), 'utf8')
    for (const [, code] of body.matchAll(/'([^']+)'/g))
      if (!text.includes(`\`${code}\``))
        found.push(`${page} leaves out \`${code}\``)
  }
  return found
}

const fence = (code) => `\`\`\`ts\n${code}\n\`\`\``

function editorPage(entries) {
  const editor = entries.find((entry) => entry.name === 'InkKitEditor')
  const parts = [`## InkKitEditor\n\n${editor.doc}`]
  for (const member of editor.members)
    parts.push(
      `### ${member.name}\n\n${fence(member.code)}\n\n${member.doc ?? ''}`.trim(),
    )
  for (const name of ['EditorOptions', 'EditorEvents']) {
    const entry = entries.find((e) => e.name === name)
    parts.push(`## ${name}\n\n${entry.doc}\n\n${fence(entry.code)}`)
  }
  return parts.join('\n\n') + '\n'
}

function typesPage(entries) {
  const skip = new Set(['InkKitEditor', 'EditorOptions', 'EditorEvents'])
  const parts = []
  for (const entry of entries) {
    if (skip.has(entry.name)) continue
    parts.push(`## ${entry.name}\n\n${entry.doc ?? ''}\n\n${fence(entry.code)}`)
  }
  return parts.join('\n\n') + '\n'
}

function labelsTable() {
  const source = readFileSync(resolve(root, 'src/labels.ts'), 'utf8')
  const body = source.match(/defaultLabels[^{]*\{([\s\S]*?)\n\}/)[1]
  const rows = [...body.matchAll(/^\s+(\w+):\s*([\s\S]*?),?$/gm)].map(
    ([, key, value]) => `| \`${key}\` | ${value.replace(/\|/g, '\\|')} |`,
  )
  return ['| Label | Default |', '| --- | --- |', ...rows].join('\n') + '\n'
}

/** Each `--inkkit-*` token the stylesheet reads, with the fallback it uses where it first reads it. */
function tokensTable() {
  const css = readFileSync(resolve(root, 'src/style.css'), 'utf8')
  const tokens = new Map()
  for (const match of css.matchAll(/var\(\s*(--inkkit-[a-z0-9-]+)\s*(,)?/g)) {
    const [, name, comma] = match
    if (tokens.has(name)) continue
    let fallback = ''
    if (comma) {
      let depth = 1
      let i = match.index + match[0].length
      const start = i
      for (; i < css.length && depth; i++)
        if (css[i] === '(') depth++
        else if (css[i] === ')') depth--
      fallback = css
        .slice(start, i - 1)
        .replace(/\s+/g, ' ')
        .trim()
    }
    tokens.set(name, fallback)
  }
  // A fallback to a private `--_inkkit-*` value shows that value, which is what a host sees.
  const privateValue = (name) =>
    css
      .match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]
      .replace(/\s+/g, ' ')
      .trim()
  const resolvePrivate = (value, depth = 0) =>
    depth > 3
      ? value
      : value.replace(/var\((--_inkkit-[a-z0-9-]+)\)/g, (whole, name) => {
          const found = privateValue(name)
          return found ? resolvePrivate(found, depth + 1) : whole
        })
  const rows = [...tokens]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, raw]) => {
      const fallback = resolvePrivate(raw)
      const value = fallback ? `\`${fallback.replace(/\|/g, '\\|')}\`` : 'None'
      return `| \`${name}\` | ${value} |`
    })
  return ['| Token | Default |', '| --- | --- |', ...rows].join('\n') + '\n'
}

const entries = load()
const found = problems(entries)
mkdirSync(out, { recursive: true })
writeFileSync(resolve(out, 'editor.md'), editorPage(entries))
writeFileSync(resolve(out, 'types.md'), typesPage(entries))
writeFileSync(resolve(out, 'labels.md'), labelsTable())
writeFileSync(resolve(out, 'tokens.md'), tokensTable())
if (found.length) {
  console.error(found.join('\n'))
  if (process.argv.includes('--check')) process.exitCode = 1
}
