// A report is local data. Read only the fields needed for this comparison.
// Saved paths are labels only. Never open them or import excerpts or errors.
const checkStates = {
  same:"Matched", changed:"Changed", new:"No baseline", hidden:"Hidden",
  failed:"Failed", skipped:"Not run", unconfirmed:"Unconfirmed"
}

function readCheckReport(text, current) {
  const invalid = () => { throw Error("Choose a valid AURA notebook check JSON file.") }
  let data
  try { data = JSON.parse(text) } catch { invalid() }
  const hash = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value)
  const date = value => typeof value === "string" && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  if (data?.schema !== current.schema || !Array.isArray(data.cells) || !data.cells.length ||
      data.cells.length > 1000 || !date(data.started) || !date(data.finished) ||
      typeof data.unsaved !== "boolean" || !data.counts ||
      !["completed","failed","interrupted","stopped"].includes(data.status) ||
      (data.codeSha256 !== null && !hash(data.codeSha256))) invalid()
  if (data.notebook !== current.notebook) throw Error("Choose a report for the same notebook path.")
  if (data.language !== current.language) throw Error("Choose a report for the same notebook language.")
  if (data.inputs !== undefined && (!Array.isArray(data.inputs) || !data.inputs.length ||
      data.inputs.length > maxCheckInputs || data.input !== undefined)) invalid()
  const paths = new Set()
  const inputs = (data.inputs || (data.input === undefined ? [] : [data.input])).map(item => {
    const {path, beforeSha256, afterSha256} = item || {}
    if (typeof path !== "string" || path.length > 4096 || paths.has(path) || !checkInputFile(path) ||
        /[\\\x00-\x1f\x7f]/.test(path) || path.split("/").some(part => !part || part.startsWith(".")) ||
        !hash(beforeSha256) || (afterSha256 !== null && !hash(afterSha256))) invalid()
    paths.add(path)
    return {path, beforeSha256, afterSha256}
  })
  const counts = Object.fromEntries(Object.keys(checkStates).map(key => [key, 0]))
  const keys = new Set()
  let last = 0, ended = false
  const cells = data.cells.map(entry => {
    if (!entry || !Number.isInteger(entry.cell) || entry.cell <= last || entry.cell > 1000 ||
        typeof entry.state !== "string" || !Object.hasOwn(checkStates, entry.state) ||
        (entry.state === "skipped") !== ended) invalid()
    const {cell, state, cellKey, sourceSha256, outputSha256} = entry
    if (cellKey != null) {
      if (!hash(cellKey) || keys.has(cellKey)) invalid()
      keys.add(cellKey)
    }
    if (sourceSha256 != null && !hash(sourceSha256)) invalid()
    if (outputSha256 != null && (!hash(outputSha256) || ended || state === "failed" || state === "unconfirmed")) invalid()
    last = cell
    counts[state]++
    if (state === "failed" || state === "unconfirmed") ended = true
    return {cell, state, cellKey, sourceSha256, outputSha256}
  })
  if (Object.keys(counts).some(key => data.counts[key] !== counts[key]) ||
      (data.status === "failed") !== !!counts.failed ||
      (ended ? data.status === "completed" : data.status !== "completed")) invalid()
  return {cells, inputs, codeSha256:data.codeSha256, started:data.started, status:data.status, unsaved:data.unsaved}
}

function compareCheckInputs(saved, current) {
  const before = new Map(saved.map(input => [input.path, input]))
  const now = new Map(current.map(input => [input.path, input]))
  const paths = new Set([...now.keys(), ...before.keys()])
  return [...paths].map(path => {
    const old = before.get(path), next = now.get(path)
    if (!old) return {path, text:"Current check only", summary:"No input tracked in saved check"}
    if (!next) return {path, text:"Saved check only", summary:"No input tracked in current check"}
    const issues = []
    if (old.afterSha256 !== old.beforeSha256) issues.push("Saved check · " + checkInputStatus(old))
    if (next.afterSha256 !== next.beforeSha256) issues.push("Current check · " + checkInputStatus(next))
    if (issues.length) {
      const text = issues.join(" · ")
      return {path, text, summary:"Input comparison inconclusive · " + text}
    }
    if (old.beforeSha256 !== next.beforeSha256) return {path, text:"Changed", summary:"Input changed between checks"}
    return {path, text:"Same", summary:"Same input across checks", same:true}
  })
}

function uniqueSources(cells) {
  const sources = new Map()
  for (const cell of cells) {
    const hash = cell.sourceSha256
    if (hash) sources.set(hash, sources.has(hash) ? null : cell)
  }
  return sources
}

function compareCheckCells(saved, current) {
  const known = saved.codeSha256 && current.codeSha256
  const sameCode = known && saved.codeSha256 === current.codeSha256
  const index = cells => new Map(cells.filter(c => c.cellKey).map(c => [c.cellKey, c]))
  const oldIds = index(saved.cells), newIds = index(current.cells)
  const byId = oldIds.size && newIds.size
  // Never let a missing ID elsewhere override an identified cell move.
  const byOrder = sameCode && saved.cells.length === current.cells.length &&
    (oldIds.size < saved.cells.length || newIds.size < current.cells.length) &&
    saved.cells.every((old, i) => {
      const now = current.cells[i]
      if (old.cellKey && now.cellKey) return old.cellKey === now.cellKey
      return !oldIds.has(now.cellKey) && !newIds.has(old.cellKey)
    })
  const oldSources = uniqueSources(saved.cells), newSources = uniqueSources(current.cells)
  const positional = !byId && !byOrder && !(oldSources.size && newSources.size)
  const numbered = new Map(saved.cells.map(cell => [cell.cell, cell]))
  const earlier = new Set(saved.cells)
  let matchedSource = false
  const rows = current.cells.map((now, i) => {
    let before = byOrder ? saved.cells[i] : positional ? numbered.get(now.cell) : oldIds.get(now.cellKey)
    if (!before && newSources.get(now.sourceSha256) === now) {
      const candidate = oldSources.get(now.sourceSha256)
      // Reserve every known ID for its own match, even if the code moved elsewhere.
      if (candidate && !(candidate.cellKey && now.cellKey) && !newIds.has(candidate.cellKey)) {
        before = candidate
        matchedSource = true
      }
    }
    earlier.delete(before)
    const source = !positional && before?.sourceSha256 && now.sourceSha256 ?
      before.sourceSha256 === now.sourceSha256 ? "Same" : "Edited" : "—"
    const output = !positional && before?.outputSha256 && now.outputSha256 ?
      before.outputSha256 === now.outputSha256 ? "Same" : "Different" : "—"
    return {before, now, source, output}
  })
  for (const before of earlier) rows.push({before, source:"—", output:"—"})
  const reordered = rows.every(row => row.source === "Same") &&
    rows.some((row, i) => row.before !== saved.cells[i])
  const code = reordered ? "Code cells reordered" :
    !known ? "Code hash unavailable" : sameCode ? "Same code" : "Code changed"
  const method = byOrder ? "Paired by code order" : positional ? "By cell number only. Edits may have shifted cells." :
    byId ? "Paired by cell ID" + (matchedSource ? " or unique code" : "") :
    matchedSource ? "Paired by unique code" : "No unique code matches"
  return {rows, code, method, positional}
}

function checkCompare(summary, add, report, ready) {
  const choose = add(summary, "button", "Compare")
  choose.id = "compare-check"
  choose.title = "Compare with a saved JSON check"
  const input = add(summary, "input")
  input.type = "file"
  input.accept = ".json,application/json"
  input.hidden = true
  const panel = document.createElement("div")
  panel.id = "check-comparison"
  panel.hidden = true
  let generation = 0
  choose.onclick = () => input.click()
  function reset() {
    generation++
    panel.replaceChildren()
    panel.hidden = true
  }
  function render(saved) {
    const {rows, code, method, positional} = compareCheckCells(saved, report)
    const transitions = rows.filter(r => r.before && r.now && r.before.state !== r.now.state).length
    const sources = rows.filter(r => r.source !== "—")
    const edits = sources.filter(r => r.source === "Edited").length
    const outputs = rows.filter(r => r.output !== "—")
    const unpaired = rows.filter(r => !r.before || !r.now).length
    const head = add(panel, "div")
    head.className = "bar"
    add(head, "strong", code)
    const files = compareCheckInputs(saved.inputs, report.inputs)
    const unchanged = []
    if (files.length === 1) {
      const file = files[0]
      add(head, "strong", file.summary).toggleAttribute("data-warning", !file.same)
    } else if (saved.inputs.length === 1 && report.inputs.length === 1) {
      add(head, "strong", "Different input paths").setAttribute("data-warning", "")
    }
    add(head, "small", method)
    const remove = add(head, "button")
    remove.className = "icon"
    remove.setAttribute("aria-label", "Remove comparison")
    remove.innerHTML = glyph("close")
    remove.onclick = () => { reset(); choose.focus() }
    const stamp = saved.started.slice(0,19).replace("T"," ") + " UTC"
    add(panel, "small", "Saved check · " + stamp + " · " + saved.status + (saved.unsaved ? " · Included unsaved edits" : ""))
    const showFiles = files.length > 1 || (files.length && !report.inputs.length)
    if (showFiles) {
      const list = add(panel, "div")
      list.className = "input-diff"
      for (const {path, text, same} of files) {
        const row = add(list, "div")
        add(row, "bdi", path)
        add(row, "small", text).toggleAttribute("data-warning", !same)
        if (same) unchanged.push(row)
      }
    }
    const stats = [transitions + (transitions === 1 ? " status change" : " status changes")]
    if (edits) stats.push(edits + (edits === 1 ? " edited cell" : " edited cells"))
    if (unpaired) stats.push(unpaired + " unpaired")
    if (outputs.length) stats.push(outputs.filter(r => r.output === "Different").length + " of " + outputs.length +
      (outputs.length === 1 ? " fresh output differs" : " fresh outputs differ"))
    const controls = add(panel, "div")
    controls.className = "bar check-stats"
    add(controls, "p", stats.join(" · "))
    const scroll = add(panel, "div")
    scroll.className = "check-rows"
    const table = add(scroll, "table")
    table.setAttribute("aria-label", "Notebook check comparison")
    const heading = add(add(table, "thead"), "tr")
    const headers = ["Cell", "Saved", "Current"]
    if (sources.length) headers.push("Code")
    if (outputs.length) headers.push("Output")
    for (const name of headers) add(heading, "th", name).scope = "col"
    const body = add(table, "tbody")
    for (const {before, now, source, output} of rows) {
      const row = add(body, "tr")
      const number = add(row, "th")
      number.scope = "row"
      const moved = before && now && before.cell !== now.cell
      if (!moved && before?.state === now?.state && source !== "Edited" && output !== "Different") unchanged.push(row)
      if (now) {
        const jump = add(number, "button", moved ? before.cell + " → " + now.cell : now.cell)
        jump.setAttribute("aria-label", "Go to cell " + now.cell)
        jump.onclick = () => {
          const target = summary.parentElement.querySelector("#cells section:nth-child(" + now.cell + ")")
          target.querySelector("textarea").focus({preventScroll:true})
          target.scrollIntoView?.({block:"center"})
        }
      } else number.textContent = before.cell
      add(row, "td", before ? checkStates[before.state] : "—")
      const result = add(row, "td", now ? checkStates[now.state] : "—")
      if (before?.state !== now?.state) result.dataset.change = now?.state || "removed"
      if (sources.length) {
        const value = add(row, "td", source)
        if (source === "Edited") value.dataset.change = "edited"
      }
      if (outputs.length) {
        const value = add(row, "td", output)
        if (output === "Different") value.dataset.change = "different"
      }
    }
    if (unchanged.length && unchanged.length < rows.length + (showFiles ? files.length : 0)) {
      const label = add(controls, "label")
      const filter = add(label, "input")
      filter.type = "checkbox"
      filter.onchange = () => {
        for (const row of unchanged) row.hidden = filter.checked
        scroll.hidden = !body.querySelector("tr:not([hidden])")
      }
      label.append("Changes only")
    }
    add(panel, "small", "Each status compares a run with its own notebook." +
      (sources.length ? " Code compares cell text." : "") +
      (outputs.length ? " Output compares fresh results." :
        positional ? " Output comparison requires reliable cell pairing." : " No paired output hashes available.") +
      " A dash means unavailable.")
  }
  input.onchange = async () => {
    const file = input.files[0]
    if (!file) return
    input.value = ""
    reset()
    const owner = generation
    panel.hidden = false
    panel.textContent = "Reading report…"
    try {
      if (file.size > 4 * 1024 * 1024) throw Error("Choose a JSON report up to 4 MiB.")
      const [text] = await Promise.all([file.text(), ready])
      if (owner !== generation || !summary.contains(panel)) return
      const saved = readCheckReport(text, report)
      panel.replaceChildren()
      render(saved)
    } catch (error) {
      if (owner !== generation || !summary.contains(panel)) return
      panel.replaceChildren()
      add(panel, "p", error.message || "Could not open the report.").setAttribute("role", "alert")
    }
  }
  return panel
}
