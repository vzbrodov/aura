import { execFile } from 'node:child_process'

// The build embeds both trusted services. Papers also runs in the terminal app.
// The workspace supplies data only. Never import a module from the project.
const papers = __AURA_PAPERS_PROGRAM__
const study = __AURA_STUDY_PROGRAM__

export function runAuraProject(cwd: string, service: 'study' | 'papers', payload: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  const program = service === 'study' ? study : papers
  if (Buffer.byteLength(payload) > (service === 'study' ? 2 * 1024 * 1024 : 16384)) {
    return Promise.resolve(JSON.stringify({ error: 'The request is too large.' }))
  }
  const env: NodeJS.ProcessEnv = {}
  for (const name of ['HOME', 'XDG_CACHE_HOME', 'ADS_API_TOKEN', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
    'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy']) {
    if (service === 'papers' && process.env[name] !== undefined) env[name] = process.env[name]
  }
  return new Promise(resolve => {
    const child = execFile('/usr/bin/python3', ['-I', '-S', '-B', '-X', 'utf8', '-c', program], {
      cwd, env, signal, timeout: 40000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8',
    }, (error, stdout) => {
      // Never return the host environment, process arguments or stderr to the client.
      if (error) resolve(JSON.stringify({ error: error.killed
        ? 'The request timed out. Try again.'
        : 'Could not open the project service. Check Python 3 and the project folder.' }))
      else resolve(stdout)
    })
    child.stdin?.on('error', () => { child.kill() })
    child.stdin?.end(payload)
  })
}
