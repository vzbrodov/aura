// Only explicitly remembered paths go into the notebook on Save.
const maxCheckInputs = 16
const checkInputFile = path => /\.(csv|tsv|fits|fit|fts)$/i.test(path)

function notebookInputs(get, add, api, model, edited) {
  const selected = new Set(model.pendingInputs ?? model.checkInputs)
  const remember = get("#remember-inputs"), privacy = get("#input-privacy")
  remember.checked = selected.size > 0
  const toggle = get("#choose-inputs"), panel = get("#input-picker")
  const search = get("#input-filter"), list = get("#input-options")
  const shortcut = get("#check-input input"), file = get("#check-input code")
  const clear = get("#clear-inputs"), note = get("#input-note")
  let paths = [], request, message
  function sync() {
    const missing = (model.unavailableInputs || []).filter(path => selected.has(path)).length
    const warning = model.inputSettingsError ? "Invalid list" : missing ? missing + " unavailable" : ""
    toggle.querySelector("span").textContent = "Check inputs" + (selected.size ? " · " + selected.size : "") +
      (warning ? " · " + warning : remember.checked && selected.size && !model.pendingInputs ? " · Saved" : "")
    toggle.title = selected.size ? [...selected].join("\n") : "Select data files to hash before and after each check"
    toggle.toggleAttribute("data-selected", !!selected.size)
    toggle.toggleAttribute("data-warning", !!warning)
    remember.disabled = !!model.inputSettingsError || (!selected.size && !remember.checked)
    privacy.textContent = model.inputSettingsError ? "Invalid AURA metadata. Saved paths were ignored and will be preserved." :
      model.pendingInputs?.length === 0 ? "Save notebook to remove the stored paths." :
      remember.checked ? "Anyone with the notebook can see these paths." : "Selection stays in this tab."
    privacy.toggleAttribute("data-warning", !!model.inputSettingsError)
    shortcut.checked = selected.has(file.textContent)
    get("#check-input span").textContent = remember.checked ? "Track and save input path" : "Track input during checks"
    shortcut.disabled = !shortcut.checked && selected.size >= maxCheckInputs
    clear.disabled = !selected.size
    for (const box of list.querySelectorAll("input")) {
      box.checked = selected.has(box.value)
      box.disabled = !box.checked && selected.size >= maxCheckInputs
    }
    get("#input-count").textContent = selected.size + " selected · Limit " + maxCheckInputs
  }
  function updateDraft() {
    const next = remember.checked ? [...selected] : []
    const original = model.checkInputs || []
    const changed = next.length !== original.length || next.some(path => !original.includes(path))
    const pending = model.pendingInputs !== undefined
    if (changed) model.pendingInputs = next
    else delete model.pendingInputs
    if (pending || changed) edited()
    else sync()
  }
  function saved() {
    if (model.pendingInputs !== undefined) {
      model.checkInputs = model.pendingInputs
      remember.checked = model.checkInputs.length > 0
      delete model.pendingInputs
    }
  }
  async function fingerprint(path, signal) {
    const unavailable = new Set(model.unavailableInputs)
    try {
      const hash = await api.fingerprint(path, signal)
      unavailable.delete(path)
      return hash
    } catch (error) {
      unavailable.add(path)
      throw error
    } finally {
      if (!signal.aborted) model.unavailableInputs = [...unavailable]
    }
  }
  function change(path, checked) {
    if (!checked) selected.delete(path)
    else if (selected.size < maxCheckInputs) selected.add(path)
    updateDraft()
  }
  function render() {
    const query = search.value.trim().toLowerCase()
    const matches = [...new Set([...selected, ...paths])].filter(path => path.toLowerCase().includes(query))
    list.replaceChildren()
    for (const path of matches.slice(0, 100)) {
      const label = add(list, "label")
      const box = add(label, "input")
      box.type = "checkbox"
      box.value = path
      box.onchange = () => change(path, box.checked)
      fileIcon(add(label, "bdi", path), path)
      if (model.unavailableInputs?.includes(path)) add(label, "small", "Unavailable")
    }
    note.textContent = message || (!matches.length ? (query ? "No matching files" : "No CSV, TSV or FITS files found") :
      matches.length > 100 ? "First 100 shown. Filter by name to narrow the list." : "Study hashes each file before and after execution.")
    sync()
  }
  function close() {
    request?.abort()
    request = undefined
    panel.hidden = true
    toggle.setAttribute("aria-expanded", "false")
    list.replaceChildren()
    paths = []
  }
  toggle.onclick = async () => {
    if (!panel.hidden) return close()
    panel.hidden = false
    toggle.setAttribute("aria-expanded", "true")
    search.value = ""
    search.focus()
    message = "Reading project file names…"
    render()
    const owner = request = new AbortController()
    try {
      const result = await api.files(owner.signal, [...selected])
      if (owner.signal.aborted) return
      paths = result.paths.filter(checkInputFile)
      model.unavailableInputs = result.unavailableInputs || []
      message = result.limited ? "Partial list. Use the file explorer to select other inputs." : ""
    } catch (error) {
      if (owner.signal.aborted) return
      message = error.message
    }
    render()
  }
  search.oninput = render
  clear.onclick = () => {
    selected.clear()
    remember.checked = false
    updateDraft()
    render()
    search.focus()
  }
  remember.onchange = updateDraft
  get("#inputs-done").onclick = () => { close(); toggle.focus() }
  panel.onkeydown = event => {
    if (event.key !== "Escape" || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    get("#inputs-done").click()
  }
  shortcut.onchange = () => change(file.textContent, shortcut.checked)
  function setInput(path) {
    close()
    file.textContent = path
    get("#check-input").hidden = !checkInputFile(path)
    sync()
  }
  return {setInput, close, sync, saved, fingerprint, paths:() => [...selected]}
}
