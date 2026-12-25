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
      <button id="interrupt" hidden>Stop and reset</button>
      <button id="store">${glyph("save")}Save notebook</button>
    </nav>
    <small id="kernel"></small>
    <div id="cells"></div>
    <nav class="book-tools"><button id="code">+ Code</button><button id="note">+ Markdown</button><button id="clear">Clear outputs</button></nav>`
  const get = selector => panel.querySelector(selector)
  const language = get("select")
  language.value = model.language || ""
  const rows = []
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, "0")).join("")
  let tab = newId()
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
    for (const el of panel.querySelectorAll("button, select, textarea")) el.disabled = locked
    get("#interrupt").hidden = !controller
    get("#interrupt").disabled = false
    get("#store").disabled = locked || !model.dirty || !language.value
    get("#all").disabled = locked || !language.value || !rows.some(row => row.run)
    get("#restart").disabled = locked || !previous
    get("#kernel").textContent = (controller ? "Running…" : previous ? "In memory · Cell [" + previous + "]" :
      "Fresh session · Shift + Enter runs a cell") + (model.dirty ? " · Unsaved changes" : "")
    for (const row of rows) if (row.run) row.run.disabled = locked || !language.value
    api.busy(locked)
  }
  function change() {
    model.dirty = true
    api.draft(model)
    refresh()
  }
  function reset() {
    controller?.abort()
    if (previous || controller) signal("reset", {}, new AbortController()).catch(() => {})
    tab = newId()
    trusted = false
    previous = 0
  }
  function paint(row) {
    const {cell, output, label, index} = row
    label.textContent = cell.type === "code" ? "In [" + (cell.count ?? " ") + "]" : "Markdown"
    output.replaceChildren()
    if (cell.output) add(output, "pre", cell.output).className = "output"
    for (const image of cell.images || []) {
      const plot = add(output, "img")
      plot.alt = "Plot from cell " + (index+1)
      plot.src = "data:image/png;base64," + image
    }
  }
  async function execute(selected) {
    if (busy() || !language.value || disposed) return
    if (!trusted && !window.confirm("Run " + language.selectedOptions[0].text +
      " code on the project host? Only run notebooks you trust. Later cells in this session will run without another prompt.")) return
    trusted = true
    const current = controller = new AbortController()
    refresh()
    try {
      for (const row of selected) {
        const {cell, index} = row
        api.status("Running cell " + (index+1) + "…")
        row.box.toggleAttribute("data-running", true)
        const result = await signal("execute", {source:cell.source, previous, confirmed:true}, current)
        if (current.signal.aborted || disposed) return
        previous = cell.count = result.count
        cell.result = result
        cell.output = [result.stdout, result.stderr, result.value, result.problem].filter(Boolean).join("\n")
        cell.images = result.images
        row.box.removeAttribute("data-running")
        paint(row)
        change()
        api.status("Cell " + (index+1) + (result.problem ? " failed." : " finished."), !!result.problem)
        if (result.problem) break
      }
    } catch (error) {
      if (!disposed && !current.signal.aborted) {
        reset()
        api.status(error.message, true)
      }
    } finally {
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
        cells:model.cells.map(({type, source, result, clear}) => ({type, source, result, clear}))}, result => {
        if (disposed) return
        model.revision = result.revision
        for (const cell of model.cells) { delete cell.result; delete cell.clear }
        model.dirty = false
        api.draft(null)
        api.status("Saved " + api.path)
      })
    } finally {
      saving = false
      if (!disposed) refresh()
    }
  }
  function append(cell) {
    const index = rows.length
    const box = add(get("#cells"), "section")
    const bar = add(box, "nav")
    const label = add(bar, "small")
    const run = cell.type === "code" ? add(bar, "button", "Run cell") : null
    if (run) run.insertAdjacentHTML("afterbegin", glyph("run"))
    box.dataset.cell = cell.type
    const editor = add(box, "textarea")
    editor.setAttribute("aria-label", cell.type + " cell " + (index+1))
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
    if (cell.type === "markdown") {
      // Plain text only. A notebook may contain HTML from an untrusted author.
      const note = add(box, "button")
      note.className = "note-text"
      note.title = "Edit Markdown"
      const preview = () => {
        note.replaceChildren()
        const paragraphs = editor.value.trim().split(/\n\s*\n/)
        for (const [i, text] of paragraphs.entries()) {
          const heading = /^#{1,6} +/.test(text) || (!i && !index && paragraphs.length > 1 && text.length < 90)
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
      if (editor.value) preview()
      else note.hidden = true
    }
    const output = add(box, "div")
    const surface = run ? codeSurface(editor, () => language.value) : null
    const row = {box, cell, label, index, output, run, editor, surface, observer}
    rows.push(row)
    paint(row)
    if (run) run.onclick = () => execute([row])
    editor.oninput = () => {
      surface?.refresh()
      cell.source = editor.value
      if (run) {
        Object.assign(cell, {output:"", images:[], count:null, clear:true})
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
    return editor
  }
  for (const cell of model.cells) append(cell)
  for (const [id, type] of [["#code","code"],["#note","markdown"]]) get(id).onclick = () => {
    const cell = {type, source:""}
    model.cells.push(cell)
    append(cell).focus()
    change()
  }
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
      Object.assign(row.cell, {images:[], output:"", count:null, clear:true})
      delete row.cell.result
      paint(row)
    }
    change()
    api.status("Outputs cleared. The interpreter still has its variables.")
  }
  get("#store").onclick = save
  get("#all").onclick = () => execute(rows.filter(row => row.run))
  get("#restart").onclick = () => { reset(); refresh(); api.status("Variables cleared. Saved output is still visible.") }
  get("#interrupt").onclick = () => { reset(); api.status("Stopped. Run earlier cells again to restore variables.") }
  refresh()
  return {busy, dispose() {
    disposed = true
    for (const row of rows) {
      row.surface?.dispose()
      row.observer?.disconnect()
    }
    reset()
  }}
}
