(() => {
  const host = document.createElement("div")
  document.body.append(host)
  const light = document.documentElement.hasAttribute("data-ds-theme-source") && !document.body.hasAttribute("data-ds-dark-theme")
  host.dataset.theme = light ? "light" : "dark"
  try { host.dataset.theme = localStorage.getItem("aura.study.theme") || host.dataset.theme } catch { /* Private window. */ }
  window.addEventListener("aura:theme", event => {
    host.dataset.theme = event.detail === "light" ? "light" : "dark"
  })
  const root = host.attachShadow({mode: "open"})
  root.innerHTML = `
    <style>
      :host{all:initial;color-scheme:dark;--base:#1e2028;--line:#383c49;--ink:#e1e4ed;
        --dim:#a2a8bb;--accent:#b6a6ff;--panel:#181a20;font:13px/1.5 system-ui,sans-serif}
      :host([data-theme=light]){color-scheme:light;--base:#fff;--line:#d9dce5;
        --ink:#252834;--dim:#525b71;--accent:#6041bf;--panel:#f4f5f8}
      *{box-sizing:border-box}[hidden]{display:none!important}
      dialog{width:min(850px,96vw);max-height:90dvh;background:var(--base);color:var(--ink);
        border:1px solid var(--line);border-radius:10px;padding:0;overflow-wrap:anywhere}
      header,main{padding:clamp(14px,3.5vw,30px)}
      header,nav,footer,.tabs,.row{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
      header{position:sticky;top:0;background:var(--base);border-bottom:1px solid var(--line);padding-block:16px}
      nav{margin-left:auto}strong{letter-spacing:.18em;color:var(--accent)}
      dialog::backdrop{background:#050e17a6}
      button,input,select,textarea{font:inherit;color:var(--ink);border:1px solid var(--line);
        border-radius:7px;background:var(--base);padding:6px 10px;max-width:100%;min-width:0}
      button,select{cursor:pointer}button:disabled{opacity:.5;cursor:default}
      :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
      input,textarea{width:100%;font-size:14px}textarea{resize:vertical;display:block}
      h1{font-size:21px;line-height:1.25;letter-spacing:-.02em;margin:0 0 16px}
      .tabs{display:inline-flex;background:var(--panel);border-radius:10px;gap:3px;padding:3px;margin-bottom:18px}
      .tabs button{font-size:14px;color:var(--dim);background:transparent;border-color:transparent;padding:7px 12px}
      .tabs [aria-pressed=true]{background:var(--base);color:var(--ink);border-color:var(--line)}
      .primary{background:var(--accent);color:var(--base);font-weight:600;border-color:var(--accent)}
      #query{flex:1 1 200px}#manual{display:grid;gap:12px}
      label{display:block;font-size:13px;color:var(--dim)}label input,label textarea{margin-top:4px}
      .row label{flex:1 1 180px}.row label:first-child{flex:0 1 105px}
      #manual button{justify-self:start}p{color:var(--dim);margin:8px 0;font-size:14px}
      [role=status]{margin:14px 0;min-height:21px}[data-error]{color:var(--ink);border-left:3px solid #c88538;padding-left:10px}
      ul{margin:0;padding:0;list-style:none}li{padding:18px 0;border-top:1px solid var(--line)}
      h2{font-size:17px;line-height:1.4;margin:0;font-weight:600}
      a{color:inherit;text-decoration:underline;text-underline-offset:4px;text-decoration-color:var(--line)}
      footer{font:13px/1.5 ui-monospace,monospace;color:var(--accent)}
      footer button{font:14px/1.5 system-ui,sans-serif;padding:6px 12px}code{user-select:all;color:var(--ink)}
      @media(hover:hover){button:enabled:hover{border-color:var(--accent)}a:hover{color:var(--accent)}}
      @media(pointer:coarse){button,footer button,input,select{min-height:44px}}
      @media(max-width:550px){header{position:static}nav{margin-left:0}button{font-size:14px}
        .tabs{display:flex}.tabs button{flex:1;padding-inline:5px}#query{flex-basis:100%;order:-1}select{flex:1}}
    </style>
    <dialog aria-label="Papers">
      <header><strong>AURA</strong> Papers
        <nav><button id="refresh">Refresh</button><button id="export" disabled>Export BibTeX</button>
          <button id="close">Close</button></nav>
      </header>
      <main>
        <h1>Project library</h1>
        <div class="tabs" role="group" aria-label="Paper tools" hidden>
          <button data-mode="saved" aria-pressed="true">Saved</button>
          <button data-mode="search" aria-pressed="false">Find papers</button>
          <button data-mode="manual" aria-pressed="false">Add manually</button>
        </div>
        <input id="filter" type="search" aria-label="Filter saved papers" placeholder="Filter by title, author, year or ID" hidden>
        <form id="search" hidden>
          <div class="row">
            <select id="source" aria-label="Catalog">
              <option value="arxiv">arXiv</option><option value="ads">NASA ADS</option>
              <option value="crossref">Crossref</option>
            </select>
            <input id="query" type="search" aria-label="Search terms" placeholder="Topic or arXiv ID" maxlength="500" required>
            <button class="primary">Search</button>
          </div>
          <p id="hint"></p>
        </form>
        <form id="manual" hidden>
          <label>Title<input id="title" required maxlength="1000"></label>
          <label>Authors, one per line<textarea id="authors" rows="3" maxlength="2000" placeholder="Family name, First name"></textarea></label>
          <div class="row">
            <label>Year<input id="year" inputmode="numeric" pattern="[0-9]{4}" maxlength="4"></label>
            <label>DOI<input id="doi" maxlength="500" placeholder="10.…"></label>
          </div>
          <button class="primary">Save paper</button>
        </form>
        <p role="status"></p>
        <button id="init" class="primary" hidden>Set up library</button>
        <ul aria-label="Saved papers"></ul>
      </main>
    </dialog>`
  const get = selector => root.querySelector(selector)
  const dialog = get("dialog"), filter = get("#filter"), status = get("[role=status]")
  const list = get("ul"), source = get("#source"), query = get("#query")
  let records = [], results = [], active, mode = "saved", busy = false, searched = false

  function notify(text, error = false) {
    status.toggleAttribute("data-error", error)
    status.textContent = text
  }

  function setBusy(value) {
    busy = value
    list.setAttribute("aria-busy", String(value))
    for (const control of root.querySelectorAll("button:not(#close),form input,select,textarea")) {
      control.disabled = value
    }
    get("#export").disabled = value || !records.length
  }

  function reset() {
    active?.abort()
    records = []
    results = []
    searched = false
    filter.value = ""
    filter.hidden = true
    get("#init").hidden = true
    get(".tabs").hidden = true
    for (const form of root.querySelectorAll("form")) {
      form.reset()
      form.hidden = true
    }
    get("h1").textContent = "Project library"
    list.replaceChildren()
    setBusy(false)
    notify("")
  }

  function add(parent, tag, text) {
    const node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }

  function paperRow(row) {
    const item = add(list, "li", "")
    const title = add(item, "h2", "")
    if (/^https:\/\/(doi\.org|arxiv\.org|ui\.adsabs\.harvard\.edu)\//.test(row.url)) {
      const link = add(title, "a", row.title)
      link.href = row.url
      link.target = "_blank"
      link.rel = "noopener noreferrer"
    } else title.textContent = row.title
    const authors = row.authors.slice(0, 3).join(", ") + ((row.authorCount ?? row.authors.length) > 3 ? " et al." : "")
    add(item, "p", [authors, row.year, row.journal].filter(Boolean).join(" · "))
    return add(item, "footer", "")
  }

  function renderSaved() {
    const term = filter.value.trim().toLowerCase()
    list.replaceChildren()
    const shown = records.filter(row => [row.title, ...row.authors, row.year, row.journal,
      row.key, row.doi, row.arxiv, row.ads].join(" ").toLowerCase().includes(term))
    notify(records.length ? shown.length + " of " + records.length + " saved" :
      "No papers saved yet. Search a catalog or add a paper by hand.")
    for (const row of shown) {
      const footer = paperRow(row)
      const copy = add(footer, "button", "Copy key")
      add(footer, "code", row.key)
      if (row.pdf) add(footer, "span", row.pdf)
      copy.onclick = async () => {
        let message
        try {
          await navigator.clipboard.writeText(row.key)
          message = "Copied " + row.key
        } catch {
          message = "Select the key next to the button and copy it."
        }
        if (footer.isConnected) notify(message)
      }
    }
  }

  function renderResults() {
    list.replaceChildren()
    notify(!searched ? "" : results.length ? results.length + " results" : "No matches. Try another term or catalog.")
    for (const row of results) {
      const footer = paperRow(row)
      if (row.saved) add(footer, "span", "Saved · " + row.saved)
      else add(footer, "button", "Save").onclick = () => saveResult(row, false)
      if (row.arxiv && !row.pdf) {
        add(footer, "button", row.saved ? "Add PDF" : "Save with PDF").onclick = () => saveResult(row, true)
      }
      add(footer, "code", row.doi || row.arxiv || row.ads)
    }
  }

  function hint() {
    query.placeholder = {arxiv: "Topic or arXiv ID", ads: "Topic or ADS query", crossref: "Title, author or topic"}[source.value]
    get("#hint").textContent = "Only " + source.selectedOptions[0].textContent + " receives your search." +
      (source.value === "ads" ? " Set ADS_API_TOKEN before starting AURA." : "")
  }

  function switchMode(next) {
    mode = next
    for (const tab of root.querySelectorAll("[data-mode]")) {
      tab.setAttribute("aria-pressed", String(tab.dataset.mode === mode))
    }
    filter.hidden = mode !== "saved"
    get("#search").hidden = mode !== "search"
    get("#manual").hidden = mode !== "manual"
    list.setAttribute("aria-label", mode === "search" ? "Search results" : "Saved papers")
    list.replaceChildren()
    if (mode === "saved") renderSaved()
    if (mode === "search") { hint(); renderResults() }
    if (mode === "manual") notify("Only the title is required. This form works offline.")
    get({saved: "#filter", search: "#query", manual: "#title"}[mode]).focus()
  }

  async function call(message, signal) {
    const request = {signal, payload: JSON.stringify(message)}
    window.dispatchEvent(new CustomEvent("aura:manage-papers", {detail: request}))
    if (!request.result) throw Error()
    const answer = await request.result
    signal.throwIfAborted()
    return JSON.parse(answer)
  }

  async function manage(message, progress, done) {
    if (busy || !dialog.open) return
    const { signal } = active
    setBusy(true)
    notify(progress)
    try {
      const data = await call(message, signal)
      if (signal.aborted) return
      if (data.error) notify(data.error, true)
      else done(data)
    } catch {
      if (!signal.aborted) notify("Could not reach the paper service. Check your session and try again.", true)
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  function remember(saved) {
    records = [saved, ...records.filter(row => row.key !== saved.key)]
    filter.value = ""
    get("[data-mode=saved]").textContent = "Saved (" + records.length + ")"
  }

  function saveResult(row, pdf) {
    return manage({action: "save", id: row.id, pdf}, pdf ? "Saving the paper and PDF…" : "Saving the paper…", data => {
      remember(data.saved)
      row.saved = data.saved.key
      row.pdf = Boolean(data.saved.pdf)
      renderResults()
      notify("Saved " + row.saved + (row.pdf ? " with PDF." : "."))
    })
  }

  get("#search").onsubmit = event => {
    event.preventDefault()
    if (busy || !query.value.trim()) return
    results = []
    searched = false
    list.replaceChildren()
    return manage({action: "search", source: source.value, query: query.value.trim()}, "Searching…", data => {
      results = data.results
      searched = true
      renderResults()
    })
  }
  source.onchange = () => { results = []; searched = false; hint(); renderResults() }
  get("#manual").onsubmit = event => {
    event.preventDefault()
    const fields = {action: "add"}
    for (const id of ["title", "authors", "year", "doi"]) fields[id] = get("#" + id).value.trim()
    return manage(fields, "Saving the paper…", data => {
      remember(data.saved)
      get("#manual").reset()
      switchMode("saved")
      notify("Saved " + data.saved.key + ".")
    })
  }

  function showLibrary(project, rows) {
    records = rows
    get("h1").textContent = project
    get("#init").hidden = true
    get(".tabs").hidden = false
    get("[data-mode=saved]").textContent = "Saved (" + records.length + ")"
    switchMode("saved")
  }

  get("#init").onclick = () => manage({action: "init"}, "Setting up the library…", data => {
    showLibrary(data.project, [])
    switchMode("search")
  })

  async function refresh() {
    reset()
    active = new AbortController()
    const request = {signal: active.signal}
    window.dispatchEvent(new CustomEvent("aura:read-papers", {detail: request}))
    if (!request.result) {
      notify("Open a session in your project folder to see its papers.")
      return
    }
    setBusy(true)
    notify("Reading papers…")
    try {
      const text = await request.result
      if (request.signal.aborted) return
      const data = JSON.parse(text)
      if (data?.schema !== "aura.papers.v1" || typeof data.project !== "string" ||
          !Array.isArray(data.papers) || !data.papers.every(row => row && Array.isArray(row.authors) &&
          ["title","key","bibtex","url"].every(field => typeof row[field] === "string"))) throw Error()
      showLibrary(data.project, data.papers)
    } catch {
      if (request.signal.aborted) return
      try {
        const state = await call({action: "status"}, request.signal)
        if (request.signal.aborted) return
        if (state.error) notify(state.error, true)
        else if (state.needsSetup) {
          get("h1").textContent = state.project
          notify("AURA will create a hidden .aura folder here for your papers and run history.")
          get("#init").hidden = false
        } else showLibrary(state.project, state.papers)
      } catch {
        if (!request.signal.aborted) notify("Could not read .aura/papers.json. Check the project folder.", true)
      }
    } finally {
      if (!request.signal.aborted) setBusy(false)
    }
  }

  get("#export").onclick = () => {
    const file = new Blob([records.map(row => row.bibtex).join("\n")], {type: "text/plain;charset=utf-8"})
    const link = document.createElement("a")
    link.href = URL.createObjectURL(file)
    link.download = "references.bib"
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  for (const tab of root.querySelectorAll("[data-mode]")) tab.onclick = () => switchMode(tab.dataset.mode)
  filter.oninput = renderSaved
  get("#refresh").onclick = refresh
  get("#close").onclick = () => dialog.close()
  dialog.addEventListener("close", () => { if (!dialog.open) reset() })
  window.addEventListener("aura:show-papers", () => {
    if (dialog.open) return
    dialog.showModal()
    refresh()
  })
  window.addEventListener("aura:session-changed", () => dialog.open ? refresh() : reset())
})()
