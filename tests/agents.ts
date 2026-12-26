
// Run with the app's web-agent-presets fixture after the host build.
it('AURA science agents use the selected child tools', async () => {
  const runId = randomUUID()
  const parent = await ctx.agents.create({
    sessionId: brandString<SessionId>(`aura-parent-${runId}`),
    meta: { agentPreset: 'standard' },
    setup: scope => ctx.agentPresets.mount(scope, 'standard').then(() => undefined),
  })
  try {
    const roles = ['aura-literature', 'aura-code', 'aura-critic', 'aura-repro']
    const delegate = toolSchemas(ctx, parent.agent).find(tool => tool.name === 'subagent')
    expect(delegate).toHaveProperty('parameters.properties.agent_preset.enum', roles)
    for (const agentPreset of roles) {
      const child = await parent.agent.ctx.agents.create({
        sessionId: brandString<SessionId>(`${agentPreset}-${runId}`),
        meta: childSessionMeta(parent.agent, 1, agentPreset),
        setup: scope => applyChildComposition(scope, parent.agent, { agentPreset }),
      })
      try {
        const names = await toolNames(ctx, child.agent)
        // Search tools depend on ripgrep and the configured web provider.
        const required = ['read', 'read_image']
        if (agentPreset === 'aura-code') required.push('write', 'edit', 'apply_patch')
        const allowed = [...required, 'glob', 'grep']
        if (agentPreset === 'aura-literature') allowed.push('web_search')
        expect(names).toEqual(expect.arrayContaining(required))
        expect(names.filter(name => !allowed.includes(name))).toEqual([])
        expect(child.agent.session.header.agentPreset).toBe(agentPreset)
      } finally {
        await child.dispose()
      }
    }
  } finally {
    await parent.dispose()
  }
})
