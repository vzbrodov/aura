// Identify the ordered code, including edits that are not on disk. The file
// revision used by Study is tied to a directory and is not a content hash.
async function notebookHash(value) {
  try {
    if (!crypto.subtle) return null
    const bytes = new TextEncoder().encode(JSON.stringify(value))
    const digest = await crypto.subtle.digest("SHA-256", bytes)
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("")
  } catch {
    return null
  }
}

function checkInputStatus(input) {
  if (!input.afterSha256) return "Final input hash unavailable"
  return input.beforeSha256 === input.afterSha256 ? "Hashes match within this check" : "Input changed during check"
}

function checkExport(summary, add, report, ready, status) {
  const toggle = add(summary, "button", "Export")
  toggle.id = "export-check"
  toggle.setAttribute("aria-expanded", "false")
  toggle.setAttribute("aria-controls", "check-formats")
  const options = document.createElement("div")
  options.id = "check-formats"
  options.hidden = true
  toggle.onclick = () => {
    options.hidden = !options.hidden
    toggle.setAttribute("aria-expanded", String(!options.hidden))
  }
  const label = add(options, "label")
  const include = add(label, "input")
  include.type = "checkbox"
  label.append("Include output excerpts")
  label.hidden = !report.cells.some(entry => entry.excerpts)
  const note = add(options, "small")
  const describe = () => {
    note.textContent = include.checked ? "Excerpts can contain private data. Check the file before sharing." :
      "Includes the notebook path, " + (report.inputs.length ? "tracked input paths, " : "") +
      "statuses and hashes. No code, output text or plots."
  }
  include.onchange = describe
  describe()
  for (const format of ["html", "json"]) {
    const button = add(options, "button", "Download " + format.toUpperCase())
    button.onclick = async () => {
      const withExcerpts = include.checked
      try {
        await ready
        if (!options.isConnected) return
        const cells = report.cells.map(({excerpts, ...cell}) =>
          withExcerpts && excerpts ? {...cell, excerpts} : cell)
        const {inputs, ...base} = report
        // Preserve the original v1 shape for zero or one tracked file.
        const snapshot = {...base, cells, ...(inputs.length > 1 ? {inputs} : {input:inputs[0]})}
        const html = format === "html"
        const content = html ? checkReportHTML({...report, cells}) : JSON.stringify(snapshot, null, 2) + "\n"
        const type = html ? "text/html" : "application/json"
        const link = document.createElement("a")
        const name = report.notebook.split("/").pop().replace(/\.ipynb$/i, "")
          .replace(/[^\p{L}\p{N}_.-]/gu, "_").slice(0, 80)
        link.download = (name || "notebook") + "-check-" + report.started.replace(/[:.]/g, "-") + "." + format
        link.href = URL.createObjectURL(new Blob([content], {type:type + ";charset=utf-8"}))
        setTimeout(() => URL.revokeObjectURL(link.href), 30000)
        link.click()
        status("Requested download of " + link.download)
      } catch {
        status("Could not export this check. Try another format.", true)
      }
    }
  }
  return options
}

// Build a self-contained, printable document. All project text is inserted as
// text nodes, including strings that look like markup or closing tags.
function checkReportHTML(report) {
  const doc = document.implementation.createHTMLDocument()
  doc.documentElement.lang = "en"
  doc.head.innerHTML = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <style>
      *{box-sizing:border-box}
      body{margin:auto;max-width:920px;padding:clamp(18px,5vw,52px);background:#fff;color:#252834;
        font:15px/1.55 system-ui,sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
      header{display:flex;align-items:center;gap:12px;border-bottom:1px solid #d9dce5;padding-bottom:16px}
      header b{color:#6041bf;letter-spacing:.16em}
      h1{font-size:clamp(22px,4vw,32px);letter-spacing:-.035em;line-height:1.25;margin:28px 0 8px}
      p,footer{color:#525b71;margin:0}h2{font-size:17px;margin:28px 0 10px}
      ul{display:flex;flex-wrap:wrap;gap:6px 24px;list-style:none;padding:0;margin:12px 0 24px}
      li{display:flex;align-items:baseline;gap:6px;font-size:14px}
      li b{font-size:22px}table{border-collapse:collapse;width:100%;font-size:14px;table-layout:fixed}
      thead th:first-child{width:4.5em}thead th:nth-child(2){width:10em}
      th,td{padding:10px 8px;border-bottom:1px solid #d9dce5;text-align:left;vertical-align:top}
      thead{background:#f4f5f8}tbody th{font:14px/1.6 ui-monospace,monospace}
      td:nth-child(2){font-weight:600}tr{break-inside:avoid}
      [data-state=same]{color:#097358}[data-state=changed]{color:#975211}[data-state=failed]{color:#b5294a}
      pre{margin:6px 0;padding:6px 10px;background:#f4f5f8;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 ui-monospace,monospace}
      section{margin-top:16px;break-inside:avoid}section code{font-size:13px}
      footer{font-size:13px;margin-top:24px}footer p{margin-top:8px}
      @media(max-width:520px){body{font-size:14px}th,td{padding:8px 4px;font-size:13px}ul{gap:4px 16px}
        thead th:first-child{width:3.2em}thead th:nth-child(2){width:7.8em}}
      @media print{body{padding:0}h2{break-after:avoid}thead{display:table-header-group}}
    </style>`
  doc.title = "AURA · " + report.notebook
  const add = (parent, tag, text) => {
    const node = doc.createElement(tag)
    if (text !== undefined) node.textContent = text
    parent.append(node)
    return node
  }
  const body = doc.body
  const header = add(body, "header")
  add(header, "b", "AURA")
  header.append("Notebook output check")
  add(body, "h1", report.notebook)
  add(body, "p", report.language + " · " + (report.unsaved ? "Unsaved edits included" : "Saved notebook") +
    " · " + report.started.replace("T", " ").slice(0, 19) + " UTC")
  const titles = {completed:"Check completed", failed:"Cell execution failed", interrupted:"Check interrupted", stopped:"Check stopped"}
  const states = {same:"Matched", changed:"Changed", failed:"Failed", new:"No baseline", hidden:"Hidden output",
    skipped:"Not run", unconfirmed:"Unconfirmed"}
  add(body, "h2", titles[report.status])
  const totals = add(body, "ul")
  for (const [state, n] of Object.entries(report.counts)) {
    if (!n) continue
    const item = add(totals, "li")
    add(item, "b", n).dataset.state = state
    item.append(states[state])
  }
  const table = add(body, "table")
  const heading = add(add(table, "thead"), "tr")
  for (const title of ["Cell", "Result", "Details"]) add(heading, "th", title).scope = "col"
  const rows = add(table, "tbody")
  const details = {same:"Visible outputs match", failed:"Execution stopped here", skipped:"No execution requested",
    unconfirmed:"No result received before the check ended", hidden:"Previous output could not be compared", new:"No previous result"}
  for (const entry of report.cells) {
    const row = add(rows, "tr")
    add(row, "th", entry.cell).scope = "row"
    add(row, "td", states[entry.state]).dataset.state = entry.state
    const cell = add(row, "td", details[entry.state] || entry.reason.replace(/^text/, "Text") +
      (entry.firstChangedLine ? " · First difference on line " + entry.firstChangedLine : ""))
    for (const [key, value] of Object.entries(entry.excerpts || {})) {
      add(cell, "pre", ({previous:"Previous", fresh:"Fresh", error:"Error"})[key] + "\n" + (value || "[Empty]"))
    }
  }
  if (report.inputs.length) {
    add(body, "h2", report.inputs.length === 1 ? "Tracked input" : "Tracked inputs")
    add(body, "p", "Study samples each selected file twice. It cannot tell which files the code read.")
    for (const input of report.inputs) {
      const section = add(body, "section")
      add(section, "strong", input.path + " · " + checkInputStatus(input))
      add(section, "p", "SHA-256 before execution")
      add(section, "code", input.beforeSha256)
      add(section, "p", "SHA-256 after execution")
      add(section, "code", input.afterSha256 || "Unavailable")
    }
  }
  const footer = add(body, "footer")
  add(footer, "p", "Cell numbers include Markdown and raw cells. Only code cells are checked. Study compares visible text and PNG bytes in a fresh interpreter. Matching outputs do not verify the input files or environment.")
  add(footer, "p", "Finished " + report.finished + " · Code SHA-256")
  add(footer, "code", report.codeSha256 || "Unavailable in this browser")
  return "<!doctype html>\n" + doc.documentElement.outerHTML
}
