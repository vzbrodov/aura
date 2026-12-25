  @Remote
  async auraPapers(workspaceFileScope: WorkspaceFileScope, payload: string, signal: AbortSignal): Promise<string> {
    return this.auraRequest(workspaceFileScope, 'papers', payload, signal)
  }

  @Remote
  async auraStudy(workspaceFileScope: WorkspaceFileScope, payload: string, signal: AbortSignal): Promise<string> {
    return this.auraRequest(workspaceFileScope, 'study', payload, signal)
  }

  @Remote
  async auraRun(workspaceFileScope: WorkspaceFileScope, payload: string, signal: AbortSignal): Promise<string> {
    return this.auraRequest(workspaceFileScope, 'run', payload, signal)
  }

  @Remote
  async auraCell(workspaceFileScope: WorkspaceFileScope, payload: string, signal: AbortSignal): Promise<string> {
    return this.auraRequest(workspaceFileScope, 'cell', payload, signal)
  }

  private async auraRequest(scope: WorkspaceFileScope, service: 'study' | 'papers' | 'run' | 'cell', payload: string, signal: AbortSignal): Promise<string> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') {
      throw new RemoteError('gateway/forbidden', 'Only the owner can use this project service.', {})
    }
    const fs = this.ctx.fs
    const root = await fs.resolve(scope.workspaceRoot, { signal })
    const cwd = fs.processPath(root)
    if (fs.processPathFromHostPath(cwd) !== cwd) {
      return JSON.stringify({ error: 'Open a local project folder.' })
    }
    return runAuraProject(cwd, service, payload, signal, String(scope.sessionId))
  }
