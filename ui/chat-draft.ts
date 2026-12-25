      // Only the retained input for this session may append the user's review request.
      const addReview = (event: Event): void => {
        if (!(event instanceof CustomEvent)) return
        const request = event.detail as { session?: string; text?: string; applied?: boolean } | undefined
        if (!request || request.applied || request.session !== String(binding.sessionId)
          || typeof request.text !== 'string' || !request.text.trim() || !shell.canInsertReferences()) return
        request.applied = shell.requestDraftInitialization({
          prompt: request.text, whenDraftExists: 'append',
        }) === 'applied'
      }
      window.addEventListener('aura:draft-review', addReview)
