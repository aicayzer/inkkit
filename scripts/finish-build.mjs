import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rmdir,
  rm,
  writeFile,
} from 'node:fs/promises'
import { posix } from 'node:path'

await copyFile('src/style.css', 'dist/style.css')
await mkdir('dist/themes', { recursive: true })
for (const theme of ['standard', 'calm', 'essential'])
  await copyFile(`src/themes/${theme}.css`, `dist/themes/${theme}.css`)

// TypeScript resolves source imports with bundler semantics; native ESM
// consumers need the extension, and a folder import needs its index file.
const relative = /^\.\.?\//
const declarations = new Map()
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = posix.join(directory, entry.name)
    if (entry.isDirectory()) await collect(path)
    else if (entry.name.endsWith('.d.ts'))
      declarations.set(path, await readFile(path, 'utf8'))
  }
}
await collect('dist')

// The emitted file a relative specifier names, from the declaration `from`.
function resolveDeclaration(from, specifier) {
  const target = posix.join(posix.dirname(from), specifier)
  if (specifier.endsWith('.js')) return target.replace(/\.js$/, '.d.ts')
  if (declarations.has(`${target}.d.ts`)) return `${target}.d.ts`
  return `${target}/index.d.ts`
}

for (const [name, source] of declarations)
  declarations.set(
    name,
    source.replace(
      /(\bfrom\s*['"]|\bimport\s*['"]|\bimport\s*\(\s*['"])(\.\.?\/[^'"]+)(['"])/g,
      (match, prefix, target, quote) => {
        if (/\.[a-z]+$/.test(target)) return match
        const file = resolveDeclaration(name, target)
        const suffix = file.endsWith('/index.d.ts') ? '/index.js' : '.js'
        return `${prefix}${target}${suffix}${quote}`
      },
    ),
  )

// The JavaScript is bundled, so only the declarations the public entries
// reach ship, and they may not name a package hosts do not install.
const reached = new Set()
const pending = ['dist/index.d.ts', 'dist/core.d.ts']
while (pending.length) {
  const name = pending.pop()
  if (reached.has(name)) continue
  const source = declarations.get(name)
  if (source === undefined) throw new Error(`${name} was not emitted`)
  reached.add(name)
  for (const [, kind, target] of source.matchAll(
    /^\/\/\/\s*<reference\s+(types|path)="([^"]+)"/gm,
  ))
    if (kind === 'types' || !relative.test(target))
      throw new Error(
        `${name} references ${target}, which the package does not install`,
      )
  for (const [, specifier] of source
    .replace(/\/\*\*[\s\S]*?\*\//g, '')
    .matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g)) {
    if (relative.test(specifier))
      pending.push(resolveDeclaration(name, specifier))
    else
      throw new Error(
        `${name} imports ${specifier}, which the package does not install`,
      )
  }
}
const emptied = new Set()
for (const [name, source] of declarations)
  if (reached.has(name)) await writeFile(name, source)
  else {
    await rm(name)
    emptied.add(posix.dirname(name))
  }
for (const directory of [...emptied].sort().reverse())
  if (directory !== 'dist' && !(await readdir(directory)).length)
    await rmdir(directory)
