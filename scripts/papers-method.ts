  /** Search or update the local owner's reading list in this session. */
  @Remote
  async auraPapers(workspaceFileScope: WorkspaceFileScope, payload: string, signal: AbortSignal): Promise<string> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') {
      throw new RemoteError('gateway/forbidden', 'Only the owner can manage papers.', {})
    }
    const fs = this.ctx.fs
    const root = await fs.resolve(workspaceFileScope.workspaceRoot, { signal })
    const cwd = fs.processPath(root)
    if (fs.processPathFromHostPath(cwd) !== cwd) {
      return JSON.stringify({ error: 'Open a local project to manage papers.' })
    }
    return runAuraPapers(cwd, payload, signal)
  }
