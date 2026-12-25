import { memo, useState, useSyncExternalStore } from 'react'

const starters = [
  ['Compare runs', 'Compare the last two saved runs in this project. What changed in the inputs, code and results? Cite the run IDs.'],
  ['Check a hypothesis', 'Read question.md. What else could explain the result? Suggest one test that could tell the explanations apart.'],
  ['Check sources', 'Which papers in the project library support the claim in question.md? Give their citation keys and point out any gaps.'],
] as const

function subscribe(refresh: () => void) {
  window.addEventListener('aura:study-changed', refresh)
  return () => window.removeEventListener('aura:study-changed', refresh)
}

// Read a label only. Switching sessions must never move file contents into chat.
function currentFile(session: string) {
  const detail = { session, label: '' }
  window.dispatchEvent(new CustomEvent('aura:study-file', { detail }))
  return detail.label
}

export const StudyBar = memo(function StudyBar({ session, suggest }: { session: string; suggest: boolean }) {
  const label = useSyncExternalStore(subscribe, () => currentFile(session), () => '')
  const leaf = label.lastIndexOf('/') + 1
  const [failed, setFailed] = useState(false)
  function draft(text: string) {
    const detail = { session, text, applied: false }
    window.dispatchEvent(new CustomEvent('aura:draft-review', { detail }))
    setFailed(!detail.applied)
  }
  return (
    <div className="aura-study-bar">
      <button type="button" aria-haspopup="dialog" title={label || 'Open Study'}
        onClick={() => window.dispatchEvent(new Event('aura:show-study'))}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
          <path d="M1.5 2.5h13v11h-13zM6 3v10M8 10l2-3 1 1 2-3" />
        </svg>
        {label ? 'Back to Study' : 'Open Study'}
        {label && <span dir="auto"><span>{label.slice(0, leaf)}</span>{label.slice(leaf)}</span>}
      </button>
      {suggest && !label && <div className="aura-starters" role="group" aria-label="Draft a question">
        {starters.map(([name, text]) => (
          <button key={name} type="button" title={text} onClick={() => draft(text)}>{name}</button>
        ))}
        {failed && <span role="status">Could not add this draft. Try again in Standard mode.</span>}
      </div>}
    </div>
  )
})
