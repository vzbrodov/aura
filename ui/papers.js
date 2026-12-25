(() => {
  const host = document.createElement("div")
  document.body.append(host)
  const root = host.attachShadow({mode: "open"})
  root.innerHTML = `
    <style>
      :host{all:initial;color-scheme:dark;--base:#101c25;--line:#30424e;--ink:#edf4f6;
        --dim:#aabcc6;--accent:#83decb;font:15px/1.5 system-ui,sans-serif}
      @media(prefers-color-scheme:light){:host{color-scheme:light;--base:#f8fafc;
        --line:#ccd7df;--ink:#152530;--dim:#536577;--accent:#076858}}
      *{box-sizing:border-box}
      dialog{width:min(850px,96vw);max-height:90dvh;background:var(--base);color:var(--ink);
        border-radius:12px;border:1px solid var(--line);padding:0;overflow-wrap:anywhere}
      dialog::backdrop{background:#050e17a6}
      header,main{padding:clamp(16px,4vw,32px)}
      header,nav,footer{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
      header{position:sticky;top:0;background:var(--base);border-bottom:1px solid var(--line)}
      nav{margin-left:auto}strong{letter-spacing:.18em;color:var(--accent)}
      button,input{font:inherit;color:inherit;border:1px solid var(--line);border-radius:7px;
        background:transparent;padding:8px 12px;max-width:100%}
      button,summary{cursor:pointer}button:disabled{opacity:.5;cursor:default}
      button:focus-visible,input:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--accent)}
      input{width:100%;font-size:16px}h1{font-size:25px;line-height:1.2;margin:0 0 16px}
      p,summary{color:var(--dim);margin:8px 0;font-size:14px}
      ul{margin:0;padding:0;list-style:none}li{padding:20px 0;border-top:1px solid var(--line)}
      h2{font-size:17px;line-height:1.4;margin:0;font-weight:600}
      a{color:inherit;text-decoration:underline;text-underline-offset:4px;text-decoration-color:var(--line)}
      footer{font:13px/1.5 ui-monospace,monospace;color:var(--accent)}
      footer button{padding:5px 9px}code{user-select:all;color:var(--ink)}
      @media(hover:hover){button:enabled:hover{border-color:var(--accent)}a:hover{color:var(--accent)}}
      @media(pointer:coarse){button,footer button,summary{min-height:44px}}
      @media(max-width:550px){header{position:static}nav{margin-left:0}button{font-size:14px}}
    </style>
    <dialog aria-label="Papers">
      <header><strong>AURA</strong> Papers
        <nav><button id="refresh">Refresh</button><button id="export" disabled>Export BibTeX</button>
          <button id="close">Close</button></nav>
      </header>
      <main>
        <h1>Project library</h1>
        <input type="search" aria-label="Filter saved papers" placeholder="Filter by title, author, year or ID" autofocus>
        <p role="status"></p>
        <details><summary>How to add a paper</summary>
          <p>In your project folder, search for a topic in the terminal.</p>
          <code>aura-run papers . search "stellar rotation"</code>
          <p>Choose a result by number. For example, save the first paper and its arXiv PDF.</p>
          <code>aura-run papers . save 1 --pdf</code>
          <p>Click Refresh to see the paper here.</p>
        </details>
        <ul aria-label="Saved papers"></ul>
      </main>
    </dialog>`
  const get = selector => root.querySelector(selector)
  const dialog = get("dialog"), filter = get("input"), status = get("[role=status]")
  let records = [], active
  function reset() {
    active?.abort()
    records = []
    filter.value = ""
    filter.disabled = true
    get("#export").disabled = true
    get("h1").textContent = "Project library"
    get("ul").replaceChildren()
    get("details").open = false
    status.textContent = ""
  }

  function add(parent, tag, text) {
    const node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }

  function render() {
    const term = filter.value.trim().toLowerCase()
    const list = get("ul")
    list.replaceChildren()
    const shown = records.filter(row => [row.title, ...row.authors, row.year, row.journal,
      row.key, row.doi, row.arxiv, row.ads].join(" ").toLowerCase().includes(term))
    status.textContent = records.length ? shown.length + " of " + records.length + " saved" :
      "No papers saved in this project yet."
    for (const row of shown) {
      const item = add(list, "li", "")
      const title = add(item, "h2", "")
      if (/^https:\/\/(doi\.org|arxiv\.org|ui\.adsabs\.harvard\.edu)\//.test(row.url)) {
        const link = add(title, "a", row.title)
        link.href = row.url
        link.target = "_blank"
        link.rel = "noopener noreferrer"
      } else title.textContent = row.title
      const authors = row.authors.slice(0, 3).join(", ") + (row.authors.length > 3 ? " et al." : "")
      add(item, "p", [authors, row.year, row.journal].filter(Boolean).join(" · "))
      const footer = add(item, "footer", "")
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
        if (item.isConnected) status.textContent = message
      }
    }
  }

  async function refresh() {
    reset()
    active = new AbortController()
    const request = {signal: active.signal}
    window.dispatchEvent(new CustomEvent("aura:read-papers", {detail: request}))
    if (!request.result) {
      status.textContent = "Open a session in your project folder to see its papers."
      return
    }
    status.textContent = "Reading papers…"
    try {
      const text = await request.result
      if (request.signal.aborted) return
      const data = JSON.parse(text)
      if (data?.schema !== "aura.papers.v1" || typeof data.project !== "string" ||
          !Array.isArray(data.papers) || !data.papers.every(row => row && Array.isArray(row.authors) &&
          ["title","key","bibtex","url"].every(field => typeof row[field] === "string"))) throw Error()
      records = data.papers
      get("h1").textContent = data.project
      get("details").open = !records.length
      get("#export").disabled = !records.length
      filter.disabled = false
      render()
      filter.focus()
    } catch {
      if (request.signal.aborted) return
      reset()
      status.textContent = "Could not read .aura/papers.json. Check the folder or save your first paper."
      get("details").open = true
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
  filter.oninput = render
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
