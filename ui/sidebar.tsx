      <div className={css.newSessionRow}>
        <button
          type="button"
          className={css.newSession}
          aria-label="Study"
          aria-haspopup="dialog"
          title="Study"
          onClick={() => { window.dispatchEvent(new Event('aura:show-study')) }}
        >
          <span className={css.newSessionContent}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M2 3h12v10H2zM6 3v10M8 10l2-3 1 1 1-2" />
            </svg>
            {wide && <span className={clsx(css.newSessionLabel, css.wide)}>Study</span>}
          </span>
        </button>
      </div>
      <div className={css.newSessionRow}>
        <button
          type="button"
          className={css.newSession}
          aria-label="Research runs"
          aria-haspopup="dialog"
          title="Research runs"
          onClick={() => { window.dispatchEvent(new Event('aura:show-runs')) }}
        >
          <span className={css.newSessionContent}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M2 2v12h12M5 10l3-4 2 2 4-5" />
            </svg>
            {wide && <span className={clsx(css.newSessionLabel, css.wide)}>Research runs</span>}
          </span>
        </button>
      </div>
      <div className={css.newSessionRow}>
        <button
          type="button"
          className={css.newSession}
          aria-label="Papers"
          aria-haspopup="dialog"
          title="Papers"
          onClick={() => { window.dispatchEvent(new Event('aura:show-papers')) }}
        >
          <span className={css.newSessionContent}>
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4.5 1.5h9v10h-9zM2 5v9h8M7 5h4M7 8h2.5" />
            </svg>
            {wide && <span className={clsx(css.newSessionLabel, css.wide)}>Papers</span>}
          </span>
        </button>
      </div>
