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
