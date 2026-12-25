(() => {
  const inline = document.getElementById("aura-report")
  const host = inline || document.createElement("div")
  if (!inline) document.body.append(host)
  const light = document.documentElement.hasAttribute("data-ds-theme-source") && !document.body.hasAttribute("data-ds-dark-theme")
  host.dataset.theme = light ? "light" : "dark"
  try { host.dataset.theme = localStorage.getItem("aura.study.theme") || host.dataset.theme } catch { /* Private window. */ }
  if (inline && window.matchMedia?.("(prefers-color-scheme: light)").matches) host.dataset.theme = "light"
  window.addEventListener("aura:theme", event => {
    host.dataset.theme = event.detail === "light" ? "light" : "dark"
  })
  const root = host.attachShadow({mode: "open"})
  root.innerHTML = `
    <style>
      :host{all:initial;color-scheme:dark;--sky:#1e2028;--paper:#181a20;--edge:#383c49;
        --ink:#e1e4ed;--dim:#a2a8bb;--signal:#b6a6ff;--change:#f0bd7e;
        font:13px/1.5 system-ui,sans-serif;color:var(--ink);display:block}
      :host([data-theme=light]){color-scheme:light;--sky:#fff;--paper:#f4f5f8;
        --ink:#252834;--edge:#d9dce5;--dim:#525b71;--signal:#6041bf;--change:#975211}
      *{box-sizing:border-box}
      button,select{border:1px solid var(--edge);background:var(--sky);color:var(--ink);
        padding:6px 10px;border-radius:6px;font:inherit;max-width:100%;min-width:0}
      button{cursor:pointer;touch-action:manipulation}
      @media(hover:hover){button:hover,select:hover{border-color:var(--signal)}}
      button:active{background:var(--edge)}
      @media(prefers-reduced-motion:no-preference){button:active:not(:focus-visible){transform:scale(.98)}}
      button:focus-visible,select:focus-visible{outline:2px solid var(--signal)}
      dialog{width:min(960px,96vw);max-height:90dvh;background:var(--sky);padding:0;
        color:var(--ink);border:1px solid var(--edge);border-radius:10px}
      dialog::backdrop{background:#050e17a6}
      article{max-width:1020px;margin:auto;padding:clamp(16px,3vw,26px)}
      header,nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
      header{padding-bottom:18px;border-bottom:1px solid var(--edge)}
      strong{letter-spacing:.18em;color:var(--signal)}nav{margin-left:auto}
      h1{font-size:21px;line-height:1.2;letter-spacing:-.03em;margin:25px 0 4px;overflow-wrap:anywhere}
      p,footer,label,small{color:var(--dim)}p{margin:0 0 20px}
      section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:14px}
      select{width:100%;margin-top:5px;padding:11px;background:var(--paper);font-variant-numeric:tabular-nums}
      label{min-width:0;font-size:13px}
      .run-id{display:block;overflow-wrap:anywhere;margin-top:6px;font:12px/1.5 ui-monospace,monospace;user-select:all}
      table{width:100%;table-layout:fixed;border-collapse:collapse;margin:22px 0}
      td,th{border-bottom:1px solid var(--edge);text-align:left;padding:10px 6px;overflow-wrap:anywhere;
        vertical-align:top;font-weight:400;font-size:13px}
      th{color:var(--dim);width:26%}
      td{font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap}
      thead th{font-weight:600;color:var(--ink);background:var(--paper)}
      tr[data-change] td{color:var(--change)}
      tr[data-metric] td{font-size:17px}
      #notice,[data-caution]{color:var(--change)}footer{font-size:.8125rem;overflow-wrap:anywhere}
      #check{margin:18px 0 0;border-left:3px solid var(--signal);padding:3px 12px}
      #check[data-caution]{border-color:var(--change)}
      #review summary{color:var(--signal);width:fit-content}
      #request{padding:12px;background:var(--paper);border-radius:6px;color:var(--ink);
        font-size:14px;overflow-wrap:anywhere;user-select:all;margin:4px 0 12px}
      #review small{display:block;margin-top:8px}
      [data-single] label:last-child,[data-single] tr>:last-child{display:none}
      [data-single] th:first-child{width:38%}
      details{margin-top:14px}summary{cursor:pointer;color:var(--dim);padding:8px 0}
      details td{font-size:.75rem}details table{margin-top:4px}
      @media(pointer:coarse){button,select,summary{min-height:44px}select{font-size:1rem}}
      [hidden]{display:none!important}
      @media(max-width:540px){td,th{font-size:12px;padding:8px 3px}nav{margin-left:0}button{min-height:44px}}
    </style>
    <dialog aria-label="Research runs"></dialog>
    <article>
      <header>
        <svg width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="var(--signal)" stroke-width="1.6" aria-hidden="true">
          <circle cx="16" cy="16" r="10"/><ellipse cx="16" cy="16" rx="16" ry="5" transform="rotate(-35 16 16)"/>
          <circle cx="23" cy="8" r="2.2" fill="var(--signal)"/>
        </svg><strong>AURA</strong><span>Research runs</span>
        <nav><input type="file" hidden accept=".json">
          <button id="refresh" hidden>Refresh</button>
          <button id="load">Open runs.json</button><button id="close">Close</button>
        </nav>
      </header>
      <h1>Compare runs</h1>
      <p id="summary" role="status">Choose the runs.json file in your project's .aura folder.</p>
      <p id="notice" role="alert" hidden></p>
      <section hidden>
        <label>Run A<select id="a"></select><span class="run-id" id="id-a"></span></label>
        <label>Run B<select id="b"></select><span class="run-id" id="id-b"></span></label>
      </section>
      <div id="check" role="status" hidden></div>
      <details id="review" hidden>
        <summary>Review with two agents</summary>
        <p id="request"></p>
        <button id="copy-request">Copy request</button>
        <small role="status" id="copy-status"></small>
      </details>
      <table id="results" hidden aria-label="Run details">
        <thead><tr><th>Field</th><th>Run A</th><th>Run B</th></tr></thead>
        <tbody></tbody>
      </table>
      <details id="files" hidden><summary>Check source and file hashes</summary>
        <table aria-label="File hashes"><thead><tr><th>SHA-256</th><th>Run A</th><th>Run B</th></tr></thead>
          <tbody id="hashes"></tbody></table>
      </details>
      <footer aria-live="polite">AURA reads the file on this device.</footer>
    </article>`
  const get = selector => root.querySelector(selector)
  const dialog = get("dialog")
  if (inline) {
    get("#close").hidden = true
  } else {
    dialog.append(get("article"))
    window.addEventListener("aura:show-runs", () => {
      if (dialog.open) return
      get("#refresh").hidden = false
      dialog.showModal()
      openWorkspace()
    })
    window.addEventListener("aura:session-changed", () => {
      if (dialog.open) openWorkspace()
      else clearPanel()
    })
    dialog.addEventListener("close", () => { if (!dialog.open) clearPanel() })
    get("#close").onclick = () => dialog.close()
    get("#refresh").onclick = () => openWorkspace(baseline)
  }

  let runs = []
  let pending
  let baseline
  const a = get("#a"), b = get("#b")
  const fields = run => new Map([
    ["Status", run.status],
    ...Object.entries(run.metrics || {}).map(([key, value]) => ["Result · " + key, value]),
    ["Script", run.script], ["Arguments", JSON.stringify(run.args)], ["Runtime", run.runtime],
    ["Source SHA-256", run.source],
    ...Object.entries(run.files).map(([key, value]) => ["File · " + key, value])
  ])

  const request = get("#request"), copyStatus = get("#copy-status")
  get("#copy-request").onclick = async () => {
    const text = request.textContent
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      if (text === request.textContent) copyStatus.textContent = "Copied. Paste it in this project's Standard chat."
    } catch {
      if (text === request.textContent) copyStatus.textContent = "Select the request above and copy it by hand."
    }
  }

  function compare(workspace) {
    const first = runs[a.selectedIndex], second = runs[b.selectedIndex]
    const canReview = workspace && first.id !== second.id && [first, second].every(run =>
      run.status === "done" && /^\d{8}T\d{12}Z-[a-f0-9]{8}$/.test(run.id))
    get("#review").hidden = !canReview
    if (!canReview) get("#review").open = false
    request.textContent = canReview ?
      `Compare runs ${first.id} and ${second.id} in .aura/runs/. ` +
      "Use two separate subagents. Ask aura-critic to test the claim against the data and suggest another explanation. " +
      "Ask aura-repro to check what changed and what is needed to repeat the runs. " +
      "Give both agents the two run IDs. Wait for both reports, cite the files and explain any disagreement. " +
      "Read files only. Do not run code, edit files or search the web." : ""
    copyStatus.textContent = canReview ?
      "Paste this into Standard chat. Check it before you send it to your AI provider." : ""
    get("#id-a").textContent = first.id
    get("#id-b").textContent = second.id
    const left = fields(first), right = fields(second)
    const body = get("tbody")
    body.replaceChildren()
    get("#hashes").replaceChildren()
    let changes = 0
    let changedFiles = 0
    for (const key of new Set([...left.keys(), ...right.keys()])) {
      const x = left.get(key), y = right.get(key)
      const hash = key === "Source SHA-256" || key.startsWith("File · ")
      const row = (hash ? get("#hashes") : body).insertRow()
      if (x !== y) {
        row.dataset.change = ""
        changes++
        if (hash) changedFiles++
      }
      if (key.startsWith("Result · ")) row.dataset.metric = ""
      const label = document.createElement("th")
      label.scope = "row"
      label.textContent = key + (x !== y ? " ≠" : "")
      row.append(label)
      for (const item of [x, y]) row.insertCell().textContent = item ?? "—"
    }
    const check = get("#check")
    let warning = ""
    if (first.status !== "done" || second.status !== "done") {
      warning = "A run did not finish. Check its log before you compare results."
    } else if (a.selectedIndex === b.selectedIndex) {
      warning = "Choose two different runs to compare them."
    } else if (changedFiles) {
      warning = "The script or a tracked file changed. Check the hashes below."
    } else if (!first.inputs?.length || !second.inputs?.length) {
      warning = "A run has no listed data files. Use --input to record your data files."
    } else if (first.runtime !== second.runtime) {
      warning = "The software versions differ. Check how this affects the result."
    }
    check.toggleAttribute("data-caution", Boolean(warning))
    const pair = first.repeat_of === second.id || second.repeat_of === first.id
    const output = pair && first.stdout_sha256 && second.stdout_sha256
    if (!warning && output && first.stdout_sha256 !== second.stdout_sha256) {
      check.setAttribute("data-caution", "")
      warning = "The repeat run printed different output. Check the numbers and both stdout.txt files."
    }
    check.textContent = warning || (output ?
      "The repeat run printed the same output. The script and tracked files match." :
      "The script and tracked files match. The software version is the same.")
    get("footer").textContent = runs.length === 1 ? "One run saved." :
      "Fields that differ: " + changes + ". A dash means no value was saved."
  }

  function show(data, workspace = false, preferred) {
    if (data?.schema !== "aura.runs.v1" || typeof data.project !== "string" ||
        !Array.isArray(data.runs) || !data.runs.every(r => r && typeof r.id === "string" &&
          typeof r.script === "string" && Array.isArray(r.args) && r.files && typeof r.files === "object")) {
      throw Error("Invalid file")
    }
    runs = data.runs
    get("#notice").hidden = true
    get("h1").textContent = data.project
    get("#summary").textContent = runs.length ?
      (runs.length === 1 ? "One run saved. Run another test to compare results." :
        runs.length + " runs saved. The newest run comes first.") :
      "No runs yet. Run a script with AURA to record your first calculation."
    get("section").hidden = get("table").hidden = !runs.length
    get("article").toggleAttribute("data-single", runs.length === 1)
    get("#check").hidden = runs.length < 2
    get("#files").hidden = !runs.length
    get("#files").open = false
    for (const select of [a, b]) {
      select.replaceChildren()
      for (const run of runs) {
        const when = run.started ? new Date(run.started).toLocaleString() : run.id
        const label = [run.script, ...run.args].join(" ") + " · " + when + (run.repeat_of ? " · Repeat" : "")
        select.add(new Option(label, run.id))
      }
      select.disabled = runs.length < 2
      select.onchange = () => {
        if (select === a && workspace) baseline = a.value
        compare(workspace)
      }
    }
    if (!runs.length) {
      get("footer").textContent = workspace ? "Click Refresh after your first run." : "AURA reads the file on this device."
      return
    }
    const parent = runs.findIndex(run => run.id === runs[0].repeat_of)
    const saved = runs.findIndex(run => run.id === preferred)
    if (saved >= 0) baseline = preferred
    a.selectedIndex = saved >= 0 ? saved : parent > 0 ? parent : Math.min(1, runs.length - 1)
    b.selectedIndex = 0
    compare(workspace)
  }

  function clearPanel() {
    pending?.abort()
    pending = undefined
    baseline = undefined
    runs = []
    get("#review").open = false
    for (const node of root.querySelectorAll("select, tbody, .run-id, #notice, #check, #request, #copy-status, footer")) {
      node.replaceChildren()
    }
    for (const node of root.querySelectorAll("section, #results, details, #notice, #check")) node.hidden = true
    get("h1").textContent = "Compare runs"
    get("#summary").textContent = ""
    get("#refresh").textContent = "Refresh"
    get("article").removeAttribute("aria-busy")
  }

  async function load(read, workspace, preferred) {
    clearPanel()
    pending = new AbortController()
    const { signal } = pending
    get("article").setAttribute("aria-busy", "true")
    get("#summary").textContent = "Reading runs…"
    try {
      const result = read(signal)
      if (!result) {
        get("#summary").textContent = "Open a session in your project or choose a runs.json file."
        return
      }
      const text = await result
      if (signal.aborted) return
      show(JSON.parse(text), workspace, preferred)
      if (!inline) {
        get("#summary").textContent = (workspace ? "Current workspace · " : "Local file · ") +
          get("#summary").textContent
        if (!workspace) get("#refresh").textContent = "Open workspace runs"
      }
    } catch {
      if (signal.aborted) return
      clearPanel()
      get("#notice").textContent = workspace ?
        "Could not read .aura/runs.json in this workspace. Check the project folder or open the file yourself." :
        "Could not read this file. Choose a runs.json file from AURA."
      get("#notice").hidden = false
      if (workspace) get("#summary").textContent = "For a new study, run aura-run attach . in the project folder, then click Refresh."
    } finally {
      if (!signal.aborted) get("article").removeAttribute("aria-busy")
    }
  }

  function openWorkspace(preferred) {
    return load(signal => {
      const request = { signal }
      window.dispatchEvent(new CustomEvent("aura:read-runs", { detail: request }))
      return request.result
    }, true, preferred)
  }

  const file = get("input")
  get("#load").onclick = () => file.click()
  file.onchange = () => {
    const selected = file.files[0]
    file.value = ""
    if (selected) return load(() => selected.text(), false)
  }
  if (inline) show(JSON.parse(document.getElementById("aura-data").textContent))
})()
