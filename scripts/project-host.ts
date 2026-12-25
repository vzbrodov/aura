import { execFile } from 'node:child_process'
import { isAbsolute, join } from 'node:path'

const papers = __AURA_PAPERS_PROGRAM__

export function runAuraProject(cwd: string, service: 'study' | 'papers' | 'run' | 'cell', payload: string, signal: AbortSignal, session = ''): Promise<string> {
  signal.throwIfAborted()
  if (Buffer.byteLength(payload) > (service === 'study' ? 6 * 1024 * 1024 : service === 'cell' ? 2 * 1024 * 1024 : 16384)) {
    return Promise.resolve(JSON.stringify({ error: 'The request is too large.' }))
  }
  // Only the app launcher supplies this path. Never resolve helpers in the workspace.
  const root = process.env.AURA_APP_ROOT || '/opt/aura'
  if (!isAbsolute(root)) throw new Error('The AURA installation path must be absolute.')
  const args = service === 'papers' ? ['-c', papers]
    : [join(root, 'scripts', service === 'run' ? 'launch.py' : 'study.py')]
  const env: NodeJS.ProcessEnv = {}
  const names = service === 'run' || service === 'cell' ? ['HOME', 'PATH', 'LANG', 'XDG_CACHE_HOME', 'JULIA_DEPOT_PATH']
    : service === 'papers' ? ['HOME', 'XDG_CACHE_HOME', 'ADS_API_TOKEN', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
      'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy'] : []
  for (const name of names) {
    if (process.env[name] !== undefined) env[name] = process.env[name]
  }
  if (service === 'cell') return runCell(cwd, root, env, session, payload, signal)
  return new Promise(resolve => {
    const child = execFile('/usr/bin/python3', ['-I', '-S', '-B', '-X', 'utf8', ...args], {
      cwd, env, signal, timeout: service === 'run' ? 0 : 40000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8',
    }, (error, stdout) => {
      if (error) resolve(JSON.stringify({ error: error.killed
        ? 'The request timed out. Try again.'
        : 'Could not open the project service. Check Python 3 and the project folder.' }))
      else resolve(stdout)
    })
    child.stdin?.on('error', () => { child.kill() })
    child.stdin?.end(payload)
  })
}
