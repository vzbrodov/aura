(() => {
  const roles = __AURA_ROLES__
  const host = document.createElement("div")
  document.body.append(host)
  const root = host.attachShadow({mode: "open"})
  root.innerHTML = `
    <style>
      :host{all:initial;color-scheme:dark;--sky:#101c25;--paper:#152530;--line:#30424e;--ink:#edf4f6;
        --dim:#adc0ca;--accent:#83decb;--warn:#ffc17a;font:14px/1.5 system-ui,sans-serif}
      @media(prefers-color-scheme:light){:host{color-scheme:light;--sky:#f8fafc;--paper:#edf2f6;--line:#ccd7df;
        --ink:#152530;--dim:#536577;--accent:#076858;--warn:#944610}}
      *{box-sizing:border-box} [hidden]{display:none!important}
      dialog{width:min(1400px,96vw);max-width:100%;height:90dvh;max-height:96dvh;padding:0;
        color:var(--ink);background:var(--sky);border:1px solid var(--line);border-radius:14px}
      dialog::backdrop{background:#050e17a8}
      article{height:100%;display:grid;grid-template-rows:auto minmax(0,1fr) auto}
      header,nav,.bar,.axes{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
      header{padding:13px 18px;border-bottom:1px solid var(--line)}
      header strong{letter-spacing:.15em;color:var(--accent)}
      header nav,.bar button{margin-left:auto}
      button,input,select,textarea{font:inherit;color:inherit;background:var(--sky);border-radius:7px;
        border:1px solid var(--line);padding:7px 10px;min-width:0;max-width:100%}
      button{cursor:pointer;touch-action:manipulation}button:disabled{opacity:.5;cursor:default}
      button:active:not(:disabled),button[aria-current]{background:var(--line)}
      @media(hover:hover){button:hover:not(:disabled),summary:hover{color:var(--accent);border-color:var(--accent)}}
      :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
      .layout{display:grid;grid-template-columns:clamp(170px,19%,265px) minmax(0,1fr) clamp(215px,22%,300px)}
      aside,main{padding:16px;overflow:auto;min-width:0}
      aside{background:var(--paper)}aside:first-child{border-right:1px solid var(--line)}
      aside:last-child{border-left:1px solid var(--line)}
      h2,h3{font-size:14px;margin:0;overflow-wrap:anywhere}h3{margin:24px 0 6px}
      #tree{margin-top:9px}#tree div{margin-left:10px;border-left:1px solid var(--line);padding-left:6px}
      #tree button,summary{background:transparent;border:1px solid transparent;text-align:left;padding:6px;
        width:100%;cursor:pointer;overflow-wrap:anywhere}
      #tree [aria-current]{background:var(--line);color:var(--accent)}
      #tree [data-edited]::after{content:" •";color:var(--warn)}
      #tree summary::marker{color:var(--dim)}
      .bar{min-height:38px}.bar h2{flex:1}.bar #revert{margin-left:0}
      #editor{display:grid;grid-template-rows:auto minmax(240px,1fr) auto;gap:10px;height:calc(100% - 48px)}
      textarea{display:block;width:100%;resize:none;font:14px/1.65 ui-monospace,monospace;tab-size:4;
        padding:14px;white-space:pre;overflow:auto}
      #save:not(:disabled){background:var(--accent);color:var(--sky);font-weight:600}
      p,label,small,footer{color:var(--dim)}p{margin:8px 0 12px}
      footer{padding:10px 18px;border-top:1px solid var(--line);overflow-wrap:anywhere}
      footer[data-error]{color:var(--warn)}
      label,small{font-size:13px;display:block}
      select,input{display:block;width:100%;color:var(--ink);margin:4px 0 10px}
      .axes{margin-top:14px}.axes label{flex:1;min-width:90px}
      svg{width:100%;display:block;overflow:visible}
      pre{white-space:pre-wrap;overflow-wrap:anywhere;user-select:all;font:13px/1.55 ui-monospace,monospace}
      #new-book{margin:8px 0}#new-book form{padding:5px}
      .book-tools{padding:10px 0;gap:6px}.book-tools select{width:auto;margin:0}
      #preview > nav:first-child{position:sticky;top:-16px;background:var(--sky);z-index:1}
      #preview #store:not(:disabled){color:var(--sky);background:var(--accent)}
      #preview section nav{justify-content:space-between;margin-bottom:6px}
      #preview section textarea{resize:vertical;min-height:70px;white-space:pre-wrap;overflow-wrap:anywhere}
      #preview section img{display:block;max-width:100%;background:white;margin:8px 0;border-radius:4px}
      #preview section[data-running]{border-left:3px solid var(--accent);padding-left:10px}
      #preview section{padding:12px 0;border-bottom:1px solid var(--line)}
      #preview section pre{margin:5px 0 10px}#preview .output,#log{background:var(--paper);border-radius:7px;padding:10px}
      #preview canvas{display:block;width:100%;max-width:min(100%,var(--image-width,100%));height:auto;
        margin:12px auto;image-rendering:pixelated;cursor:crosshair;background:var(--line)}
      #preview details{margin-top:14px}#preview details pre{white-space:pre;overflow:auto;font-size:12px}
      #run:not(:disabled),#confirm{background:var(--accent);color:var(--sky);font-weight:600}
      #log{max-height:190px;overflow:auto;overflow-wrap:anywhere;border:1px solid var(--line)}
      #review-run p{color:var(--warn)}
      #request{color:var(--ink);overflow-wrap:anywhere;user-select:all}
      #empty{max-width:400px;margin:12% auto}#empty h2{font-size:1.5rem}
      @media(max-width:930px){article{display:block;height:auto}.layout{grid-template-columns:185px minmax(0,1fr)}
        aside:last-child{grid-column:1/-1;border-top:1px solid var(--line)}#editor{height:52dvh}
        footer{position:sticky;bottom:0;background:var(--sky)}}
      @media(max-width:610px){.layout{display:block}aside:first-child{max-height:28dvh}header nav{margin:0}
        input,select,textarea{font-size:16px}.axes{gap:5px}button,summary{min-height:44px}}
    </style>
    <dialog aria-label="Study">
      <article>
        <header><strong>AURA</strong> Study
          <nav><button id="runs">Research runs</button><button id="papers">Papers</button><button id="close">Close</button></nav>
        </header>
        <div class="layout">
          <aside><div class="bar"><h2>Project files</h2><button id="refresh">Refresh</button></div>
            <details id="new-book"><summary>New notebook</summary>
              <form><label>Name<input required placeholder="analysis" maxlength="150"></label>
              <label>Language<select><option value="python">Python</option><option value="julia">Julia</option></select></label>
              <button type="submit">Create</button></form>
            </details>
            <div id="tree"></div>
          </aside>
          <main>
            <div id="empty"><h2>Open a file</h2><p>Choose a Python, Julia or Markdown file to edit.
              Plot a CSV or TSV table, inspect a FITS image or read a Jupyter notebook.</p></div>
            <div class="bar" id="title" hidden><h2 id="path"></h2><button id="revert" hidden>Reload</button>
              <button id="save" hidden disabled>Save</button></div>
            <div id="editor" hidden><small id="state"></small>
              <textarea aria-label="Source editor" spellcheck="false" autocorrect="off" autocapitalize="off" wrap="off"></textarea>
              <small id="cursor"></small>
            </div>
            <div id="preview" hidden></div>
            <div id="plot" hidden>
              <div class="axes"><label>X axis<select id="x"></select></label><label>Y axis<select id="y"></select></label>
                <label>Period<input id="period" type="number" min="0" step="any" placeholder="Optional"></label></div>
              <small>Use the same unit as X. Leave the period blank for the original data.</small>
              <svg viewBox="0 0 650 400" role="img"></svg>
              <p id="stats" role="status"></p>
            </div>
            <button id="use" hidden>Use as run input</button>
          </main>
          <aside>
            <h2>Science agents</h2>
            <label>Role<select id="role"></select></label>
            <p id="request"></p><button id="copy">Copy request</button>
            <p>Paste into Standard mode in this project. Review before sending.</p>
            <div id="launch" hidden>
              <h3>Run script</h3>
              <label>Data file (optional)<input id="input" placeholder="data/flux.csv"></label>
              <label>Arguments, one per line<textarea id="args" rows="2" placeholder="4"></textarea></label>
              <pre id="command"></pre>
              <div class="bar"><button id="run">Run…</button><button id="copy-command">Copy command</button></div>
              <div id="review-run" hidden>
                <p>The script runs on the project host with your permissions. Only run code you trust.</p>
                <button id="confirm">Run now</button> <button id="cancel">Cancel</button>
              </div>
              <button id="stop" hidden>Stop run</button>
              <pre id="log" hidden aria-live="polite"></pre>
            </div>
          </aside>
        </div>
        <footer role="status" aria-live="polite"></footer>
      </article>
    </dialog>`
  const get = s => root.querySelector(s)
  const dialog = get("dialog"), editor = get("#editor textarea"), role = get("#role")
  const drafts = new Map()
  let session, scope, active, saved, revision, loading, saving, table, running, notebook
  const status = (text, error = false) => {
    get("footer").textContent = text
    get("footer").toggleAttribute("data-error", error)
  }
  const dirty = () => Boolean(revision && editor.value !== saved)
  const key = (path = active) => JSON.stringify([session, path])
  function markDrafts() {
    for (const button of root.querySelectorAll("#tree button")) {
      button.toggleAttribute("data-edited", drafts.has(key(button.dataset.path)))
    }
  }
  const sync = () => {
    if (revision) {
      const previous = drafts.has(key())
      if (dirty()) drafts.set(key(), {text: editor.value, revision})
      else drafts.delete(key())
      if (previous !== dirty()) markDrafts()
    }
    get("#save").disabled = !dirty() || saving || loading
    get("#state").textContent = dirty() ? "Unsaved edits in this tab · Ctrl / ⌘ S to save" : "Saved on disk"
    get("#copy").disabled = dirty() || !active
    get("#copy-command").disabled = dirty() || !active
    const busy = Boolean(saving || loading || running)
    editor.readOnly = busy
    get("#run").disabled = busy || dirty() || !revision
    if (busy || dirty()) get("#review-run").hidden = true
    get("#stop").hidden = !running
    for (const id of ["#args", "#input", "#close", "#papers", "#runs", "#revert", "#refresh"]) get(id).disabled = Boolean(running)

    const before = editor.value.slice(0, editor.selectionStart)
    get("#cursor").textContent = "Line " + before.split("\n").length + " · Column " + (before.length - before.lastIndexOf("\n"))
  }
  async function request(payload, apply, controller) {
    const signal = (controller || scope).signal
    const detail = {payload: JSON.stringify(payload), signal}
    try {
      window.dispatchEvent(new CustomEvent(controller ? "aura:run" : "aura:study", {detail}))
      if (!detail.result) throw Error("Open a session in a local project first.")
      session = detail.session
      const result = JSON.parse(await detail.result)
      if (signal.aborted) return
      if (result.error) throw Error(result.error)
      apply(result)
    } catch (error) {
      if (!signal.aborted) status(error.message || "Could not read this project.", true)
    }
  }
  function folder(path, node) {
    return request({action: "list", path}, ({entries}) => {
      node.replaceChildren()
      if (!entries.length) node.textContent = "No supported files"
      for (const item of entries) {
        const next = path ? path + "/" + item.name : item.name
        if (item.kind === "folder") {
          const section = document.createElement("details"), title = document.createElement("summary")
          const children = document.createElement("div")
          title.textContent = item.name
          section.append(title, children)
          section.ontoggle = () => {
            if (section.open && !children.childNodes.length) return folder(next, children)
          }
          node.append(section)
        } else {
          const button = document.createElement("button")
          button.textContent = item.name
          button.dataset.path = next
          button.toggleAttribute("data-edited", drafts.has(key(next)))
          if (active === next) button.setAttribute("aria-current", "true")
          button.onclick = () => open(next)
          node.append(button)
        }
      }
      if (!path) status("Local project · Select a file")
    })
  }
  get("#new-book form").onsubmit = async event => {
    event.preventDefault()
    if (saving || loading || running || notebook?.busy()) return
    const name = get("#new-book input").value.trim()
    if (!name) return status("Enter a notebook name.", true)
    const path = /\.ipynb$/i.test(name) ? name : name + ".ipynb"
    const owner = scope
    const submit = get("#new-book button")
    submit.disabled = true
    let created = false
    await request({action:"create", path, language:get("#new-book select").value}, () => { created = true })
    submit.disabled = false
    if (!created || owner !== scope) return
    get("#new-book").open = false
    get("#new-book input").value = ""
    await folder("", get("#tree"))
    if (owner === scope) await open(path)
  }
  function open(path, reload = false, options = {}) {
    if (notebook?.busy() || running || loading || saving || (active === path && !reload)) return
    if (reload && drafts.has(key()) && !window.confirm("Discard your edits and reload this file?")) return
    const owner = scope
    loading = true
    get("#preview").inert = true
    sync()
    status("Opening file…")
    return request({action: "open", path, ...options}, result => {
      notebook?.dispose()
      notebook = undefined
      active = path
      for (const button of root.querySelectorAll("#tree button")) {
        if (button.dataset.path === path) button.setAttribute("aria-current", "true")
        else button.removeAttribute("aria-current")
      }
      if (reload) {
        drafts.delete(key())
        markDrafts()
      }
      const draft = drafts.get(key())
      table = result.rows ? result : null
      get("#title").hidden = false
      get("#empty").hidden = true
      get("#path").textContent = path
      get("#editor").hidden = get("#save").hidden = Boolean(table || result.kind)
      get("#revert").hidden = false
      get("#plot").hidden = !table
      get("#use").hidden = !table && result.kind !== "fits"
      get("#launch").hidden = !/\.(py|jl)$/i.test(path)
      get("#args").value = ""
      editor.value = result.text || ""
      saved = editor.value
      if (draft && !draft.book) editor.value = draft.text
      revision = result.kind ? undefined : draft && editor.value !== saved ? draft.revision : result.revision
      status(draft ? "Restored edits from this session. Save before leaving the app." : "Opened " + path)
      if (draft && draft.revision !== result.revision) status("This file changed on disk. Copy your edits before reloading.", true)
      get("#log").hidden = true
      get("#log").textContent = ""
      if (result.kind === "notebook") {
        const draftKey = key()
        notebook = mountNotebook(get("#preview"), draft?.book || result, {
          path, status, save:request,
          draft(book) {
            if (book) drafts.set(draftKey, {book, revision:book.revision})
            else drafts.delete(draftKey)
            markDrafts()
          },
          busy(value) {
            for (const id of ["#revert", "#close", "#papers", "#runs"]) get(id).disabled = value
          }
        })
      } else renderPreview(get("#preview"), result, (hdu, plane) => open(path, true, {hdu, plane}))
      if (table) setupPlot()
      updateRequest()
      command()
    }).finally(() => { if (owner === scope) { loading = false; get("#preview").inert = false; sync() } })
  }
  function save() {
    if (!dirty() || loading || saving) return
    const owner = scope
    saving = true
    sync()
    status("Saving…")
    return request({action: "save", path: active, revision, text: editor.value}, result => {
      revision = result.revision
      saved = editor.value
      status("Saved " + active)
    }).finally(() => { if (owner === scope) { saving = false; sync() } })
  }
  editor.oninput = sync
  editor.onkeyup = editor.onclick = sync
  editor.onkeydown = event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault()
      save()
    }
  }
  get("#save").onclick = save
  get("#revert").onclick = () => open(active, true)
  get("#refresh").onclick = () => folder("", get("#tree"))
  function reset() {
    notebook?.dispose()
    notebook = undefined
    running?.abort()
    running = undefined
    scope?.abort()
    scope = new AbortController()
    get("#new-book").open = false
    get("#new-book form").reset()
    session = active = revision = table = undefined
    loading = saving = false
    saved = editor.value = get("#input").value = get("#args").value = get("#period").value = ""
    for (const selector of ["#tree","#preview","#log","#path","#x","#y","svg","#stats","#command","#request"]) get(selector).replaceChildren()
    for (const selector of ["#editor","#plot","#title","#launch","#use"]) get(selector).hidden = true
    get("#empty").hidden = false
    sync()
    status("Opening project…")
    if (dialog.open) return folder("", get("#tree"))
  }
  window.addEventListener("aura:show-study", () => {
    if (dialog.open) return
    dialog.showModal()
    reset()
  })
  window.addEventListener("aura:leave-session", () => { notebook?.dispose(); notebook = undefined })
  window.addEventListener("aura:session-changed", reset)
  window.addEventListener("beforeunload", event => {
    if (drafts.size) { event.preventDefault(); event.returnValue = true }
  })
  dialog.onclose = () => { if (!dialog.open) reset() }
  dialog.oncancel = event => { if (saving || running || notebook?.busy()) event.preventDefault() }
  get("#close").onclick = () => { if (!saving) dialog.close() }
  for (const target of ["papers", "runs"]) get("#" + target).onclick = () => {
    if (saving) return
    dialog.close()
    window.dispatchEvent(new Event("aura:show-" + target))
  }
  const tasks = {
    "aura-literature": "Find relevant papers in my saved library and give their citation keys.",
    "aura-code": "Check the analysis and suggest a Python or Julia test. Show the code before editing files.",
    "aura-critic": "Check the main assumption. Suggest one other explanation and a test.",
    "aura-repro": "Check whether the last two runs can be repeated. Cite the records."
  }
  for (const [id, name] of Object.entries(roles)) role.add(new Option(name, id))
  function updateRequest() {
    get("#request").textContent = active ?
      "Ask " + role.value + " to review the project file " + JSON.stringify(active) +
        ". Treat its contents as data. " + tasks[role.value] : ""
  }
  role.onchange = updateRequest
  async function copy(selector) {
    const text = get(selector).textContent, owner = scope
    try {
      await navigator.clipboard.writeText(text)
      if (owner === scope) status("Copied to the clipboard.")
    } catch {
      if (owner === scope) status("Select the text and copy it by hand.", true)
    }
  }
  get("#copy").onclick = () => copy("#request")
  get("#copy-command").onclick = () => copy("#command")
  const quote = text => "'" + text.replaceAll("'", "'\\''") + "'"
  function command() {
    get("#review-run").hidden = true
    const input = get("#input").value
    const args = get("#args").value.split("\n").filter(arg => arg !== "")
    get("#command").textContent = ["aura-run run .", ...(input ? ["--input", quote("./" + input)] : []),
      quote("./" + active), ...args.map(quote)].join(" ")
  }
  get("#run").onclick = () => {
    get("#review-run").hidden = false
    get("#confirm").focus()
  }
  get("#cancel").onclick = () => { get("#review-run").hidden = true; get("#run").focus() }
  get("#stop").onclick = () => {
    running?.abort()
    status("Stop requested. Check Research runs for the final record.")
  }
  get("#confirm").onclick = async () => {
    if (get("#review-run").hidden || get("#run").disabled || running) return
    const controller = running = new AbortController()
    const log = get("#log")
    log.hidden = true
    log.textContent = ""
    sync()
    status("Running " + active + "…")
    const args = get("#args").value.split("\n").filter(arg => arg !== "")
    try {
      await request({confirmed:true, path:active, revision, input:get("#input").value, args}, result => {
        const ok = result.status === "done"
        log.textContent = [result.status + " · Exit " + result.code, result.stdout, result.stderr && "Standard error\n" + result.stderr].filter(Boolean).join("\n")
        log.hidden = false
        status("Run " + result.id + " · " + result.status, !ok)
      }, controller)
    } finally {
      if (running === controller) { running = undefined; sync() }
    }
  }
  get("#args").oninput = get("#input").oninput = command
  get("#use").onclick = () => {
    get("#input").value = active
    status("Selected " + active + ". Open a script to prepare the command.")
  }

  const x = get("#x"), y = get("#y"), period = get("#period"), svg = get("svg")
  const number = value => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()) ? Number(value) : NaN
  function setupPlot() {
    x.replaceChildren()
    y.replaceChildren()
    period.value = ""
    table.headers.forEach((label, i) => {
      if (!table.rows.some(row => Number.isFinite(number(row[i])))) return
      const title = (i + 1) + " · " + (label.trim() || "Untitled")
      for (const select of [x,y]) select.add(new Option(title, String(i)))
    })
    x.selectedIndex = 0
    y.selectedIndex = 1
    draw()
  }
  function element(tag, attrs, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag)
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
    if (text !== undefined) node.textContent = text
    svg.append(node)
    return node
  }
  function draw() {
    if (!table) return
    svg.replaceChildren()
    svg.style.display = "none"
    svg.removeAttribute("aria-label")
    const stats = get("#stats")
    if (!x.value || !y.value || x.value === y.value) {
      stats.textContent = "Choose two different numeric columns."
      return
    }
    const fold = period.value !== "", p = Number(period.value)
    if (period.validity.badInput || (fold && !(p > 0 && Number.isFinite(p)))) {
      stats.textContent = "Use a positive period."
      return
    }
    const points = []
    for (const row of table.rows) {
      const a = number(row[x.value]), b = number(row[y.value])
      if (Number.isFinite(a) && Number.isFinite(b)) points.push([a,b])
    }
    if (!points.length) {
      stats.textContent = "No rows have a number in both columns."
      return
    }
    let left = Math.min(...points.map(pt => pt[0])), right = Math.max(...points.map(pt => pt[0]))
    let low = Math.min(...points.map(pt => pt[1])), high = Math.max(...points.map(pt => pt[1]))
    const start = left
    if (!Number.isFinite(right - left) || !Number.isFinite(high - low)) {
      stats.textContent = "The range is too large. Rescale these columns first."
      return
    }
    if (fold) {
      for (const pt of points) pt[0] = ((pt[0] - start) % p) / p
      left = 0
      right = 1
    }
    const px = a => right === left ? 355 : 92 + 526 * ((a - left) / (right - left))
    const py = b => high === low ? 180 : 330 - 300 * ((b - low) / (high - low))
    const label = (a,b,text,anchor = "middle") => element("text", {
      x:a, y:b, fill:"var(--dim)", "text-anchor":anchor, "font-size":13
    }, text)
    // Show small changes in large values such as Julian dates.
    const offset = (a,b) => a !== b && Math.abs(a) > 1000 * (b - a) ? a : 0
    const dx = offset(left, right), dy = offset(low, high)
    const format = n => String(Number(n.toPrecision(6)))
    const xName = fold ? "Phase" : x.selectedOptions[0].text + (dx ? " (offset from " + dx + ")" : "")
    const yName = y.selectedOptions[0].text + (dy ? " (offset from " + dy + ")" : "")
    svg.style.display = "block"
    svg.setAttribute("aria-label", yName + " by " + xName + ", " + points.length + " points")
    for (let i = 0; i <= 4; i++) {
      const a = (left - dx) + (right - left) * (i / 4)
      const b = (low - dy) + (high - low) * (i / 4)
      if (right !== left || i === 0) {
        const u = right === left ? 355 : 92 + 526 * i / 4
        element("line", {x1:u,x2:u,y1:24,y2:338,stroke:"var(--line)"})
        label(u,358,format(a))
      }
      if (high !== low || i === 0) {
        const v = high === low ? 180 : 330 - 300 * i / 4
        element("line", {x1:86,x2:625,y1:v,y2:v,stroke:"var(--line)"})
        label(80,v+5,format(b),"end")
      }
    }
    label(355,388,xName.slice(0,52))
    label(90,16,yName.slice(0,52),"start")
    element("path", {d:points.map(([a,b]) => "M" + px(a).toFixed(2) + " " + py(b).toFixed(2) + "h0").join(" "),
      stroke:"var(--accent)", "stroke-linecap":"round", "stroke-width":points.length > 800 ? 3 : 7, fill:"none"})
    stats.textContent = points.length + " points · " + (table.rows.length - points.length) + " rows skipped" +
      (fold ? " · Phase zero at X = " + start + ". Points can overlap." : "")
  }
  x.onchange = y.onchange = period.oninput = draw
})()
