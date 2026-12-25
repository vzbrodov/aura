  // Bind each request to the active session. The host resolves its project folder.
  ctx.effect(() => {
    const current = ctx.uiSession.adapter.current
    let session = current.getSnapshot().key
    const unsubscribe = current.subscribe(() => {
      const next = current.getSnapshot().key
      if (next === session) return
      window.dispatchEvent(new Event('aura:leave-session'))
      session = next
      window.dispatchEvent(new Event('aura:session-changed'))
    })
    const read = (event: Event): void => {
      if (!(event instanceof CustomEvent) || !session) return
      const request = event.detail as { signal: AbortSignal; payload?: string; session?: string; result?: Promise<string> } | undefined
      if (!(request?.signal instanceof AbortSignal)) return
      const files = ctx.remote.workspaceFiles
      const path = event.type === 'aura:read-papers' ? '.aura/papers.json' : '.aura/runs.json'
      const id = session as Parameters<typeof files.readBytes>[0]
      if (event.type === 'aura:study' || event.type === 'aura:manage-papers' || event.type === 'aura:run' || event.type === 'aura:cell') {
        const method = event.type === 'aura:cell' ? 'auraCell' : event.type === 'aura:study' ? 'auraStudy' : event.type === 'aura:run' ? 'auraRun' : 'auraPapers'
        request.session = String(session)
        if (typeof request.payload !== 'string' || typeof files[method] !== 'function') return
        const response = files[method](id, request.payload, request.signal)
        request.result = response.then(result => {
          request.signal.throwIfAborted()
          if (!result.ok) throw new Error('Project service unavailable.')
          return result.value
        })
        return
      }
      request.result = (async () => {
        const result = await files.readBytes(id, path, {}, request.signal)
        request.signal.throwIfAborted()
        if (!result.ok || !result.value.eof) throw new Error('Cannot read the project index.')
        return new TextDecoder('utf-8', { fatal: true }).decode(result.value.data)
      })()
    }
    window.addEventListener('aura:read-runs', read)
    window.addEventListener('aura:read-papers', read)
    window.addEventListener('aura:manage-papers', read)
    window.addEventListener('aura:study', read)
    window.addEventListener('aura:run', read)
    window.addEventListener('aura:cell', read)
    return () => {
      window.dispatchEvent(new Event('aura:leave-session'))
      window.removeEventListener('aura:read-runs', read)
      window.removeEventListener('aura:read-papers', read)
      window.removeEventListener('aura:manage-papers', read)
      window.removeEventListener('aura:study', read)
      window.removeEventListener('aura:run', read)
      window.removeEventListener('aura:cell', read)
      unsubscribe()
      window.dispatchEvent(new Event('aura:session-changed'))
    }
  }, 'AURA project files')
