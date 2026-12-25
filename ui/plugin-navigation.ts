      const showProjectPlugins = (event: Event): void => {
        openList()
        event.preventDefault()
      }
      window.addEventListener('aura:open-plugins', showProjectPlugins)
      yield () => window.removeEventListener('aura:open-plugins', showProjectPlugins)
