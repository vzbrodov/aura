// One process per open notebook. An idle process never outlives its time limit.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'

type Interpreter = {
  child: ChildProcessWithoutNullStreams
  language: string
  count: number
  pending?: (message: string) => void
  timer?: NodeJS.Timeout
}
const interpreters = new Map<string, Interpreter>()
const failure = (error: string) => JSON.stringify({ error })

function dispose(key: string, state: Interpreter, reason: string): void {
  if (interpreters.get(key) !== state) return
  interpreters.delete(key)
  clearTimeout(state.timer)
  if (state.child.pid && state.child.exitCode === null && state.child.signalCode === null) {
    try { process.kill(-state.child.pid, 'SIGKILL') } catch { state.child.kill('SIGKILL') }
  }
  state.pending?.(failure(reason))
}

function interpreter(key: string, language: string, cwd: string, root: string, env: NodeJS.ProcessEnv): Interpreter {
  const julia = language === 'julia'
  if (julia && env.HOME && isAbsolute(env.HOME)) {
    // Prefer the user's PATH. App menus may omit Juliaup's default directory.
    env.PATH = (env.PATH || '/usr/bin:/bin') + ':' + join(env.HOME, '.juliaup/bin')
  }
  const local = join(cwd, '.venv/bin/python')
  const executable = julia ? 'julia' : existsSync(local) ? local : '/usr/bin/python3'
  const args = julia ? ['--startup-file=no', '--project=.', join(root, 'scripts/cells.jl')]
    : ['-I', '-u', join(root, 'scripts/cells.py')]
  const child = spawn(executable, args, { cwd, detached: true, env: { ...env, MPLBACKEND: 'Agg' } })
  const state: Interpreter = { child, language, count: 0 }
  interpreters.set(key, state)
  let frame = ''
  const broken = () => dispose(key, state, julia
    ? 'Julia stopped. Check your Juliaup installation or PATH.'
    : 'Python stopped. Check the project environment and restart the notebook.')
  child.once('error', broken)
  child.once('exit', broken)
  child.stdin.on('error', broken)
  child.stderr.resume()
  child.stdout.setEncoding('ascii')
  child.stdout.on('data', (chunk: string) => {
    frame += chunk
    if (!state.pending || frame.length > 3 * 1024 * 1024) {
      dispose(key, state, 'Interpreter output exceeded the limit. Restart and try a smaller result.')
      return
    }
    if (!frame.includes('\n')) return
    const fields = frame.slice(0, -1).split('\t')
    frame = ''
    if (fields.length < 4 || fields.some(item => !/^[a-zA-Z0-9+/]*={0,2}$/.test(item))) {
      broken()
      return
    }
    const [stdout, stderr, value, problem] = fields.slice(0, 4).map(part => Buffer.from(part, 'base64').toString('utf8'))
    const images = fields.slice(4)
    state.pending(JSON.stringify({ stdout, stderr, value, problem, images, count: state.count }))
    state.timer = setTimeout(() => dispose(key, state, 'Notebook expired.'), 20 * 60 * 1000)
    state.timer.unref()
  })
  return state
}

function runCell(cwd: string, root: string, env: NodeJS.ProcessEnv, session: string, payload: string, signal: AbortSignal): Promise<string> {
  const cmd = JSON.parse(payload)
  if (!session || !cmd || typeof cmd.tab !== 'string' || !/^[a-f0-9-]{36}$/.test(cmd.tab)
    || typeof cmd.path !== 'string' || !/\.ipynb$/i.test(cmd.path) || cmd.path.split('/').some((part: string) => !part || part.startsWith('.'))) {
    return Promise.resolve(failure('Open a project notebook first.'))
  }
  const key = JSON.stringify([session, cwd, cmd.tab, cmd.path])
  let state = interpreters.get(key)
  if (cmd.action === 'reset') {
    if (state) dispose(key, state, 'Notebook stopped.')
    return Promise.resolve('{}')
  }
  if (cmd.action !== 'execute' || cmd.confirmed !== true || typeof cmd.source !== 'string'
      || !['python', 'julia'].includes(cmd.language)) return Promise.resolve(failure('Confirm the cell and language first.'))
  if (state?.pending) return Promise.resolve(failure('Wait for this notebook to finish.'))
  if (state && state.language !== cmd.language) return Promise.resolve(failure('Restart to change languages.'))
  if (!state && cmd.previous !== 0) return Promise.resolve(failure('The interpreter closed. Restart and run the earlier cells again.'))
  if (!state && interpreters.size >= 8) return Promise.resolve(failure('Close another notebook first.'))
  const current = state ?? interpreter(key, cmd.language, cwd, root, env)
  clearTimeout(current.timer)
  current.count++
  return new Promise(resolve => {
    const cancel = () => dispose(key, current, 'Cell stopped. Variables were cleared.')
    current.pending = message => {
      signal.removeEventListener('abort', cancel)
      delete current.pending
      resolve(message)
    }
    signal.addEventListener('abort', cancel, { once: true })
    current.child.stdin.write(Buffer.from(cmd.source).toString('base64') + '\n')
  })
}
