// Check results are separate from the notebook's editable cells and outputs.
function notebookCheck(summary, add, api) {
  const labels = {
    same:"matched", changed:"changed", new:"without prior results",
    hidden:"with hidden output", failed:"failed", unconfirmed:"without a response", skipped:"not run"
  }
  let counts, firstIssue, previews, remaining, report, hashes
  function clear() {
    if (summary.hidden) return
    api.review(null)
    for (const preview of previews) preview.remove()
    previews = []
    report = null
    firstIssue = null
    summary.replaceChildren()
    summary.hidden = true
  }
  function start(selected, language, unsaved, inputs) {
    clear()
    counts = {same:0, changed:0, new:0, hidden:0, failed:0, unconfirmed:0, skipped:selected.length}
    report = {
      schema:"aura.notebook-check.v1", notebook:api.path, language, unsaved,
      started:new Date().toISOString(), counts, inputs,
      cells:selected.map(({index, cell}) => ({cell:index+1, cellKey:cell.cellKey || undefined, state:"skipped"}))
    }
    const snapshot = report
    hashes = [notebookHash([language, selected.map(row => row.cell.source)])
      .then(hash => { snapshot.codeSha256 = hash })]
    // Include skipped cells too, so edits after a failure are still visible.
    selected.forEach(({cell}, i) => {
      hashes.push(notebookHash(cell.source).then(hash => { snapshot.cells[i].sourceSha256 = hash }))
    })
    previews = []
    remaining = 4 * 1024 * 1024
    summary.hidden = false
    summary.textContent = "Checking outputs in a fresh interpreter…"
  }
  function record(row, text, images, problem) {
    const {cell, box, index} = row
    const before = cell.images || []
    const sameImages = before.length === images.length && before.every((image, i) => image === images[i])
    const original = cell.output || ""
    const sameText = original === text
    const state = problem ? "failed" : cell.hiddenOutput ? "hidden" :
      cell.count == null && !cell.output && !before.length ? "new" :
      sameText && sameImages ? "same" : "changed"
    const entry = report.cells[report.cells.length - counts.skipped]
    entry.state = state
    if (!problem) hashes.push(notebookHash([text, images]).then(hash => { entry.outputSha256 = hash }))
    counts[state]++
    counts.skipped--
    const preview = add(box, "div")
    previews.push(preview)
    preview.dataset.comparison = state
    if (state === "same") {
      add(preview, "small", "Output matched")
      return
    }
    if (!firstIssue || problem) firstIssue = {preview, index}
    const details = add(preview, "details")
    const title = add(details, "summary")
    title.innerHTML = glyph("forward")
    const reason = state === "changed" ? [!sameText && "text", !sameImages && "PNG"].filter(Boolean).join(" and ") + " changed" :
      state === "hidden" ? "previous output hidden" : state === "new" ? "no previous result" : "failed"
    title.append("Fresh run · " + reason)
    details.open = !!problem
    // Bound the extra DOM retained when a notebook produces many large plots.
    let offset = 0, line
    if (state === "changed" && !sameText) {
      while (offset < text.length && original[offset] === text[offset]) offset++
      line = text.slice(0, offset).split("\n").length
      add(details, "small", "First difference on output line " + line)
    }
    entry.reason = reason
    if (problem) entry.excerpts = {error:problem.slice(-240)}
    if (state === "changed") {
      entry.textChanged = !sameText
      entry.pngChanged = !sameImages
    }
    if (line) {
      entry.firstChangedLine = line
      const start = Math.max(0, offset-60)
      const excerpt = value => (start ? "…" : "") + value.slice(start, start+160) + (value.length > start+160 ? "…" : "")
      entry.excerpts = {previous:excerpt(original), fresh:excerpt(text)}
    }
    if (text) {
      const limit = Math.min(8192, remaining)
      const start = Math.max(0, Math.min(text.length-limit, offset-Math.floor(limit/2)))
      const trimmed = text.slice(start, start+limit)
      remaining -= trimmed.length
      add(details, "pre", (start ? "[Earlier text omitted]\n" : "") + trimmed +
        (start+limit < text.length ? "\n[Preview shortened]" : ""))
    }
    if (!text && !images.length) add(details, "small", "No output")
    for (const image of images) {
      if (image.length > remaining) {
        add(details, "small", "Plot preview limit reached.")
        break
      }
      remaining -= image.length
      const plot = add(details, "img")
      plot.alt = "Fresh plot from cell " + (index+1)
      plot.src = "data:image/png;base64," + image
    }
  }
  function finish(status, failure) {
    report.finished = new Date().toISOString()
    report.status = counts.failed ? "failed" : status
    // A stopped or lost request might already have produced side effects.
    if ((status === "stopped" || status === "interrupted") && !counts.failed && counts.skipped) {
      report.cells[report.cells.length - counts.skipped].state = "unconfirmed"
      counts.unconfirmed++
      counts.skipped--
    }
    const message = status === "stopped" ? "Check stopped" : failure || "Output check"
    const totals = Object.entries(counts).filter(([, n]) => n)
      .map(([key, n]) => n + " " + labels[key])
    summary.replaceChildren()
    add(summary, "span", message + " · " + totals.join(" · "))
    const inputs = report.inputs
    if (firstIssue) {
      const {preview, index} = firstIssue
      const jump = add(summary, "button", "View cell " + (index+1))
      jump.onclick = () => {
        preview.querySelector("details").open = true
        preview.querySelector("summary").focus({preventScroll:true})
        preview.scrollIntoView?.({block:"center"})
      }
    }
    if (report.status === "completed" || report.status === "failed") {
      const button = add(summary, "button", "Review check")
      button.id = "review-check"
      button.insertAdjacentHTML("afterbegin", glyph("repro"))
      button.onclick = () => {
        const findings = ["failed", "changed", "new", "hidden"].flatMap(state =>
          report.cells.filter(item => item.state === state))
        api.review({
          summary:"Fresh " + report.language + " run · " + totals.join(" · ") +
            inputs.map(input => "\nTracked input " + JSON.stringify(input.path) + " · " + checkInputStatus(input)).join(""),
          findings:findings.slice(0, 8).map(({cell, reason, firstChangedLine, excerpts}) => ({
            finding:"Cell " + cell + " · " + reason + (firstChangedLine ? " on output line " + firstChangedLine : ""),
            sample:excerpts?.error ? "Error " + JSON.stringify(excerpts.error) :
              excerpts ? "Previous " + JSON.stringify(excerpts.previous) + "\nFresh " + JSON.stringify(excerpts.fresh) : ""
          })),
          omitted:Math.max(0, findings.length - 8)
        })
      }
    }
    const ready = Promise.all(hashes)
    const comparison = checkCompare(summary, add, report, ready)
    const options = checkExport(summary, add, report, ready, api.status)
    const dismiss = add(summary, "button")
    dismiss.className = "icon"
    dismiss.setAttribute("aria-label", "Dismiss output check")
    dismiss.innerHTML = glyph("close")
    dismiss.onclick = clear
    let group = summary
    if (inputs.length > 1) {
      const warnings = inputs.filter(item => item.beforeSha256 !== item.afterSha256).length
      group = add(summary, "details")
      group.className = "tracked-group"
      const title = add(group, "summary")
      title.innerHTML = glyph("forward")
      title.append(inputs.length + " inputs · " + (warnings ? warnings + (warnings === 1 ? " needs review" : " need review") : "Hashes match within this check"))
      title.toggleAttribute("data-warning", !!warnings)
      group.open = !!warnings
    }
    for (const input of inputs) {
      const line = add(group, "small", input.path + " · " + checkInputStatus(input))
      line.className = "tracked-input"
      line.toggleAttribute("data-warning", input.beforeSha256 !== input.afterSha256)
    }
    summary.append(comparison, options)
  }
  return {start, record, finish, clear}
}
