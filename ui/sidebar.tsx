      <nav className="aura-nav" aria-label="Research" data-wide={wide || undefined}>
        {wide && <span>Research</span>}
        {([
          ['Study', 'aura:show-study', 'M2 3h12v10H2zM6 3v10M8 10l2-3 1 1 2-3'],
          ['Research runs', 'aura:show-runs', 'M2 2v12h12M5 10l3-4 2 2 4-5'],
          ['Papers', 'aura:show-papers', 'M4.5 1.5h9v10h-9zM2 5v9h8M7 5h4M7 8h2.5'],
        ] as const).map(([label, action, path]) => (
          <button key={action} type="button" aria-label={label} aria-haspopup="dialog" title={label}
            onClick={() => window.dispatchEvent(new Event(action))}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none"
              strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={path} />
            </svg>
            {wide && label}
          </button>
        ))}
      </nav>
