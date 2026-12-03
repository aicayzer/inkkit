import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'

// GitHub's Ubuntu image can use an Azure mirror list, so a retry uses Ubuntu's archive.
export function fallbackSources(source) {
  return source.replace(
    /(?:https?:\/\/azure\.archive\.ubuntu\.com\/ubuntu\/?|mirror\+file:\/{1,3}etc\/apt\/apt-mirrors\.txt)/g,
    'http://archive.ubuntu.com/ubuntu/',
  )
}

export function useFallbackMirror({
  platform = process.platform,
  read = readFileSync,
  run = spawnSync,
} = {}) {
  if (platform !== 'linux') return
  for (const path of [
    '/etc/apt/sources.list',
    '/etc/apt/sources.list.d/ubuntu.sources',
  ]) {
    let source
    try {
      source = read(path, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') continue
      throw error
    }
    const fallback = fallbackSources(source)
    if (fallback === source) continue
    const result = run('sudo', ['-n', 'tee', path], {
      input: fallback,
      stdio: ['pipe', 'ignore', 'inherit'],
      timeout: 30_000,
    })
    if (result.status !== 0)
      throw Error(
        `Could not configure Ubuntu fallback mirror: ${result.error?.message ?? result.status}`,
      )
  }
}

// A stalled mirror can hang `playwright install --with-deps` for 30 minutes. Playwright runs apt through sudo, so the kill leaves the dpkg lock held;
// let dpkg recover or every later attempt fails with "Could not get lock".
export function releasePackageLock() {
  if (process.platform !== 'linux') return
  for (const command of [
    ['pkill', '-KILL', '-x', 'apt-get'],
    ['pkill', '-KILL', '-x', 'dpkg'],
    ['dpkg', '--configure', '-a'],
  ])
    spawnSync('sudo', ['-n', ...command], { stdio: 'ignore', timeout: 60_000 })
}

// A short network timeout makes apt give up on a stalled connection and retry.
export function configureApt() {
  if (process.platform !== 'linux') return
  spawnSync('sudo', ['-n', 'tee', '/etc/apt/apt.conf.d/99inkkit-timeouts'], {
    input:
      'Acquire::http::Timeout "20";\nAcquire::https::Timeout "20";\nAcquire::Retries "5";\n',
    stdio: ['pipe', 'ignore', 'ignore'],
    timeout: 30_000,
  })
}

export async function installBrowsers({
  engines,
  withDeps = true,
  command = [
    process.execPath,
    'node_modules/@playwright/test/cli.js',
    'install',
    ...(withDeps ? ['--with-deps'] : []),
    ...engines,
  ],
  attempts = 3,
  timeoutMs = 300_000,
  recover = releasePackageLock,
  prepare = withDeps ? configureApt : () => {},
  fallback = withDeps ? useFallbackMirror : () => {},
  log = (message) => process.stderr.write(`${message}\n`),
} = {}) {
  await prepare()
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const outcome = await new Promise((done) => {
      const child = spawn(command[0], command.slice(1), {
        detached: true,
        stdio: 'inherit',
      })
      const timer = setTimeout(() => {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
        }
        done('timed out')
      }, timeoutMs)
      child.on('error', () => {
        clearTimeout(timer)
        done('failed to start')
      })
      child.on('exit', (code, signal) => {
        clearTimeout(timer)
        done(code === 0 ? 'ok' : `exited with ${signal ?? `code ${code}`}`)
      })
    })
    if (outcome === 'ok') return 0
    log(`Browser install attempt ${attempt}/${attempts} ${outcome}.`)
    if (attempt < attempts) {
      await recover()
      if (attempt === 1) await fallback()
    }
  }
  return 1
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  // `--no-deps` skips system packages: the Ubuntu image has them, and the mirror is what stalls.
  const args = process.argv.slice(2)
  const withDeps = !args.includes('--no-deps')
  const engines = args.filter((arg) => arg !== '--no-deps')
  if (engines.length === 0) throw Error('Name at least one engine to install.')
  process.exitCode = await installBrowsers({ engines, withDeps })
}
