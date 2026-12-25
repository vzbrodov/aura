  // Read only the run index of the active session through the app's file service.
  ctx.effect(() => {
    const current = ctx.uiSession.adapter.current
    let session = current.getSnapshot().key
    const unsubscribe = current.subscribe(() => {
      const next = current.getSnapshot().key
      if (next === session) return
      session = next
      window.dispatchEvent(new Event('aura:session-changed'))
    })
    const read = (event: Event): void => {
      if (!(event instanceof CustomEvent) || !session) return
      const request = event.detail as { signal: AbortSignal; result?: Promise<string> } | undefined
      if (!(request?.signal instanceof AbortSignal)) return
      const files = ctx.remote.workspaceFiles
      const id = session as Parameters<typeof files.readBytes>[0]
      request.result = (async () => {
        const result = await files.readBytes(id, '.aura/runs.json', {}, request.signal)
        request.signal.throwIfAborted()
        if (!result.ok || !result.value.eof) throw new Error('Cannot read the run index.')
        return new TextDecoder('utf-8', { fatal: true }).decode(result.value.data)
      })()
    }
    window.addEventListener('aura:read-runs', read)
    return () => {
      window.removeEventListener('aura:read-runs', read)
      unsubscribe()
      window.dispatchEvent(new Event('aura:session-changed'))
    }
  }, 'AURA research runs')
