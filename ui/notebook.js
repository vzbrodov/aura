// One interpreter per open notebook. Disk writes only happen on Save.
function mountNotebook(panel, model, api) {
  const add = (parent, tag, text) => {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    parent.append(node)
    return node
  }
  panel.replaceChildren()
  panel.hidden = false
  panel.innerHTML = `
    <nav class="book-tools" aria-label="Notebook">
      <select aria-label="Interpreter">
        <option value="">Choose language</option>
        <option value="python">Python</option><option value="julia">Julia</option>
      </select>
      <button id="all">${glyph("run")}Run all</button><button id="restart">${glyph("reload")}Restart</button>
      <button id="check-outputs" title="Run all cells in a fresh interpreter and compare outputs">${glyph("repro")}Check outputs</button>
      <button id="interrupt" hidden>Stop and reset</button>
      <button id="store">${glyph("save")}Save notebook</button>
    </nav>
    <div class="bar book-session">
      <small id="kernel"></small>
      <button id="choose-inputs" aria-expanded="false" aria-controls="input-picker">${glyph("input")}<span>Check inputs</span></button>
    </div>
    <div id="input-picker" role="group" aria-label="Notebook check inputs" hidden>
      <div class="bar">
        <input type="search" id="input-filter" aria-label="Filter data files" placeholder="Filter CSV, TSV and FITS files">
        <button id="clear-inputs">Clear all</button><button id="inputs-done">Done</button>
      </div>
      <div id="input-options"></div>
      <div class="bar"><small id="input-count" role="status"></small><small id="input-note"></small></div>
      <div class="bar input-memory">
        <label><input type="checkbox" id="remember-inputs" aria-describedby="input-privacy">Save paths in notebook</label>
        <small id="input-privacy"></small>
      </div>
    </div>
    <label id="check-input" hidden><input type="checkbox"><span>Track input during checks</span> <code></code></label>
    <div id="output-check" role="status" hidden></div>
    <div id="cells"></div>
    <nav class="book-tools"><button id="code">+ Code</button><button id="note">+ Markdown</button><button id="clear">Clear outputs</button></nav>`
  const get = selector => panel.querySelector(selector)
  const language = get("select")
  language.value = model.language || ""
  const rows = []
  const check = notebookCheck(get("#output-check"), add, api)
  const dirty = () => model.dirty || model.pendingInputs !== undefined
  const inputs = notebookInputs(get, add, api, model, () => {
    api.draft(dirty() ? model : null)
    refresh()
  })
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, "0")).join("")
  let tab = newId(), checkTab
  let previous = 0, trusted = false, controller, disposed = false, saving = false
  const busy = () => !!controller || saving
  const signal = (action, extra, abort) => {
    const detail = {
      signal: abort.signal,
      payload: JSON.stringify({action, path: api.path, tab, language:language.value, ...extra})
    }
    window.dispatchEvent(new CustomEvent("aura:cell", {detail}))
    if (!detail.result) return Promise.reject(Error("Open a local project first."))
    return detail.result.then(text => {
      const result = JSON.parse(text)
      if (result.error) throw Error(result.error)
      return result
    })
  }
  function refresh() {
    const locked = busy()
    if (locked) inputs.close()
    for (const el of panel.querySelectorAll("button, select, textarea, input")) el.disabled = locked
    if (!locked) inputs.sync()
    get("#interrupt").hidden = !controller
    get("#interrupt").textContent = checkTab ? "Stop check" : "Stop and reset"
    get("#interrupt").disabled = false
    get("#store").disabled = locked || !dirty() || !language.value
    get("#all").disabled = get("#check-outputs").disabled = locked || !language.value || !rows.some(row => row.run)
    get("#restart").disabled = locked || !previous
    get("#code").disabled = get("#note").disabled = locked || rows.length >= 1000
    get("#kernel").textContent = (controller && !checkTab ? "Running…" : previous ? "In memory · Cell [" + previous + "]" :
      "Fresh session · Shift + Enter runs a cell") + (dirty() ? " · Unsaved changes" : "")
    for (const row of rows) if (row.run) row.run.disabled = locked || !language.value
    api.busy(locked)
  }
  function change() {
    check.clear()
    model.dirty = true
    api.draft(model)
    refresh()
  }
  function closeCheck() {
    if (!checkTab) return
    signal("reset", {tab:checkTab}, new AbortController()).catch(() => {})
    checkTab = undefined
  }
  function reset() {
    controller?.abort()
    if (previous || (controller && !checkTab)) signal("reset", {}, new AbortController()).catch(() => {})
    closeCheck()
    tab = newId()
    trusted = false
    previous = 0
  }
  function paint(row) {
    const {cell, output, label, index} = row
    label.textContent = cell.type === "code" ? "In [" + (cell.count ?? " ") + "]" :
      cell.type === "raw" ? "Raw" : "Markdown"
    output.replaceChildren()
    if (cell.output) add(output, "pre", cell.output).className = "output"
    for (const image of cell.images || []) {
      const plot = add(output, "img")
      plot.alt = "Plot from cell " + (index+1)
      plot.src = "data:image/png;base64," + image
    }
  }
  async function execute(selected, checking = false) {
    if (busy() || !language.value || disposed || !selected.length) return
    const name = language.selectedOptions[0].text
    const tracked = checking ? inputs.paths().map(path => ({path, afterSha256:null})) : []
    let started = false, executed = false
    if (checking) {
      if (!window.confirm("Run all current " + name + " cells in a fresh interpreter on the project host? " +
        "This compares visible text and PNGs without replacing your results or variables. " +
        "The code can still change files and access the network. Only run notebooks you trust." +
        (tracked.length ? "\n\nFiles to hash before and after execution\n" + tracked.map(item => item.path).join("\n") : ""))) return
      checkTab = newId()
    } else {
      if (!trusted && !window.confirm("Run " + name +
        " code on the project host? Only run notebooks you trust. Later cells in this session will run without another prompt.")) return
      trusted = true
      check.clear()
    }
    let count = checking ? 0 : previous
    let failure
    const current = controller = new AbortController()
    refresh()
    try {
      if (checking) {
        for (const input of tracked) {
          api.status("Reading " + input.path + " before check…")
          try {
            input.beforeSha256 = await inputs.fingerprint(input.path, current.signal)
          } catch (error) {
            throw Error(input.path + " · " + error.message)
          }
          if (current.signal.aborted || disposed) return
        }
        check.start(selected, name, !!dirty(), tracked)
        started = true
      }
      for (const row of selected) {
        const {cell, index} = row
        api.status((checking ? "Checking" : "Running") + " cell " + (index+1) + "…")
        row.box.toggleAttribute("data-running", true)
        const result = await signal("execute", {tab:checkTab || tab, source:cell.source, previous:count, confirmed:true}, current)
        if (current.signal.aborted || disposed) return
        count = result.count
        const text = [result.stdout, result.stderr, result.value, result.problem].filter(Boolean).join("\n")
        row.box.removeAttribute("data-running")
        if (checking) {
          check.record(row, text, result.images || [], result.problem)
          if (result.problem) failure = "Check failed at cell " + (index+1)
        } else {
          previous = count
          Object.assign(cell, {count, result, output:text, images:result.images, hiddenOutput:false})
          paint(row)
          change()
          api.status("Cell " + (index+1) + (result.problem ? " failed." : " finished."), !!result.problem)
        }
        if (result.problem) break
      }
      executed = true
      for (const input of tracked) {
        api.status("Reading " + input.path + " after check…")
        try {
          const after = await inputs.fingerprint(input.path, current.signal)
          if (!current.signal.aborted) input.afterSha256 = after
        } catch {
          // Execution results are still useful if the input disappeared.
        }
        if (disposed || current.signal.aborted) break
      }
      if (checking && !disposed) api.status(failure || "Output check complete.", !!failure)
    } catch (error) {
      if (!disposed && !current.signal.aborted) {
        if (checking) failure = "Check interrupted · " + error.message
        else reset()
        api.status(checking && !started ? "Check not started. " + error.message : error.message, true)
      }
    } finally {
      if (checking) {
        if (started) {
          closeCheck()
          if (!disposed) check.finish(current.signal.aborted && !executed ? "stopped" : failure ? "interrupted" : "completed", failure)
        } else checkTab = undefined
      }
      controller = undefined
      if (!disposed) {
        for (const row of rows) row.box.removeAttribute("data-running")
        refresh()
      }
    }
  }
  async function save() {
    if (get("#store").disabled || disposed) return
    saving = true
    refresh()
    api.status("Saving notebook…")
    try {
      await api.save({action:"save", path:api.path, revision:model.revision, language:model.language,
        checkInputs:model.pendingInputs,
        order:model.cells.map(cell => cell.origin),
        cells:model.cells.map(({type, source, result, clear}) => ({type, source, result, clear}))}, result => {
        if (disposed) return
        model.revision = result.revision
        inputs.saved()
        for (const [index, cell] of model.cells.entries()) {
          cell.origin = index
          if (result.cellKeys) cell.cellKey = result.cellKeys[index]
          delete cell.result
          delete cell.clear
        }
        model.dirty = false
        api.draft(null)
        api.status("Saved " + api.path)
      })
    } finally {
      saving = false
      if (!disposed) refresh()
    }
  }
  function renumber() {
    for (const [index, row] of rows.entries()) {
      const wasFirst = row.index === 0
      row.index = index
      if (row.editor.hidden && wasFirst !== (index === 0)) row.preview?.()
      row.editor.setAttribute("aria-label", row.cell.type + " cell " + (index+1))
      row.actions.setAttribute("aria-label", "Actions for cell " + (index+1))
      row.actions.querySelector('[value="up"]').disabled = index === 0
      row.actions.querySelector('[value="down"]').disabled = index === rows.length - 1
      row.actions.querySelector("optgroup").disabled = rows.length >= 1000
      for (const plot of row.output.querySelectorAll("img")) plot.alt = "Plot from cell " + (index+1)
    }
  }
  function arrange(focus) {
    model.cells = rows.map(row => row.cell)
    renumber()
    change()
    focus.focus()
    focus.scrollIntoView?.({block:"nearest"})
  }
  function insert(type, index) {
    if (busy() || rows.length >= 1000) return
    const row = addRow({type, source:"", origin:null}, index)
    arrange(row.editor)
  }
  function disposeRow(row) {
    row.surface?.dispose()
    row.observer?.disconnect()
  }
  function editRow(row, action) {
    if (busy() || disposed || !action) return
    const {index, box} = row
    if (action === "delete") {
      if (!window.confirm("Delete cell " + (index+1) + " and its outputs? Save to remove it from the file.")) return
      disposeRow(row)
      box.remove()
      rows.splice(index, 1)
      arrange((rows[index] || rows[index-1])?.actions || get("#code"))
    } else if (action === "up" || action === "down") {
      const target = index + (action === "up" ? -1 : 1)
      if (!rows[target]) return
      rows.splice(index, 1)
      rows.splice(target, 0, row)
      get("#cells").insertBefore(box, rows[target+1]?.box || null)
      arrange(row.actions)
    } else {
      const [type, side] = action.split("-")
      insert(type, side === "above" ? index : index+1)
    }
  }
  function addRow(cell, index) {
    const box = add(get("#cells"), "section")
    if (rows[index]) rows[index].box.before(box)
    const bar = add(box, "nav")
    const label = add(bar, "small")
    const run = cell.type === "code" ? add(bar, "button", "Run cell") : null
    if (run) run.insertAdjacentHTML("afterbegin", glyph("run"))
    const actions = add(bar, "select")
    actions.innerHTML = `
      <option value="" disabled selected>Actions</option>
      <optgroup label="Insert">
        <option value="code-above">Code above</option>
        <option value="markdown-above">Markdown above</option>
        <option value="code-below">Code below</option>
        <option value="markdown-below">Markdown below</option>
      </optgroup>
      <option value="up">Move up</option>
      <option value="down">Move down</option>
      <option value="delete">Delete cell…</option>`
    actions.onchange = () => {
      const action = actions.value
      actions.value = ""
      editRow(row, action)
    }
    box.dataset.cell = cell.type
    const editor = add(box, "textarea")
    editor.value = cell.source
    editor.spellcheck = false
    const resize = () => {
      editor.rows = Math.min(22, Math.max(2, editor.value.split("\n").length))
      if (run || !editor.clientWidth) return
      // Notes wrap as the center column changes width.
      editor.style.height = "auto"
      editor.style.height = Math.min(540, editor.scrollHeight + 2) + "px"
    }
    let observer
    if (!run && typeof ResizeObserver === "function") {
      let width
      observer = new ResizeObserver(() => {
        if (width === editor.clientWidth) return
        width = editor.clientWidth
        resize()
      })
      observer.observe(editor)
    }
    resize()
    const output = add(box, "div")
    const surface = run ? codeSurface(editor, () => language.value) : null
    const row = {box, cell, label, index, output, run, editor, surface, observer, actions}
    rows.splice(index, 0, row)
    if (cell.type === "markdown") {
      // Plain text only. A notebook may contain HTML from an untrusted author.
      const note = document.createElement("button")
      output.before(note)
      note.className = "note-text"
      note.title = "Edit Markdown"
      const preview = () => {
        note.replaceChildren()
        const paragraphs = editor.value.trim().split(/\n\s*\n/)
        for (const [i, text] of paragraphs.entries()) {
          const heading = /^#{1,6} +/.test(text) || (!i && !row.index && paragraphs.length > 1 && text.length < 90)
          add(note, heading ? "strong" : "span", text.replace(/^#{1,6} +/, "") || "Add a note…")
        }
        note.hidden = false
        editor.hidden = true
      }
      note.onclick = () => {
        note.hidden = true
        editor.hidden = false
        resize()
        editor.focus()
      }
      editor.onblur = preview
      row.preview = preview
      if (editor.value) preview()
      else note.hidden = true
    }
    paint(row)
    if (run) run.onclick = () => execute([row])
    editor.oninput = () => {
      surface?.refresh()
      cell.source = editor.value
      if (run) {
        Object.assign(cell, {output:"", images:[], count:null, clear:true, hiddenOutput:false})
        delete cell.result
      }
      resize()
      paint(row)
      change()
    }
    editor.onkeydown = event => {
      if (event.key === "Enter" && event.shiftKey && run) {
        event.preventDefault()
        execute([row])
      }
      if (studyShortcut(event, "s")) {
        event.preventDefault()
        save()
      }
    }
    return row
  }
  for (const [index, cell] of model.cells.entries()) {
    // A restored draft can already contain moves and unsaved insertions.
    if (cell.origin === undefined) cell.origin = index
    addRow(cell, index)
  }
  renumber()
  get("#code").onclick = () => insert("code", rows.length)
  get("#note").onclick = () => insert("markdown", rows.length)
  language.onchange = () => {
    reset()
    model.language = language.value
    for (const row of rows) row.surface?.refresh()
    change()
  }
  get("#clear").onclick = () => {
    if (!window.confirm("Clear all cell results? Save the notebook to remove them from the file.")) return
    for (const row of rows) {
      if (!row.run) continue
      Object.assign(row.cell, {images:[], output:"", count:null, clear:true, hiddenOutput:false})
      delete row.cell.result
      paint(row)
    }
    change()
    api.status("Outputs cleared. The interpreter still has its variables.")
  }
  get("#store").onclick = save
  get("#all").onclick = () => execute(rows.filter(row => row.run))
  get("#check-outputs").onclick = () => execute(rows.filter(row => row.run), true)
  get("#restart").onclick = () => { reset(); refresh(); api.status("Variables cleared. Saved output is still visible.") }
  get("#interrupt").onclick = () => {
    if (checkTab) {
      controller.abort()
      api.status("Check stopped. Your session is unchanged.")
    } else {
      reset()
      api.status("Stopped. Run earlier cells again to restore variables.")
    }
  }
  refresh()
  return {busy, setInput:inputs.setInput, dispose() {
    disposed = true
    inputs.close()
    for (const row of rows) disposeRow(row)
    reset()
  }}
}
