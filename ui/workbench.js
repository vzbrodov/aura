// Keep shortcuts on the same physical keys in non-Latin keyboard layouts.
function studyShortcut(event, letter) {
  if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.isComposing) return false
  const key = event.key.toLowerCase()
  return key === letter || (/^\p{L}$/u.test(key) && !/[a-z]/.test(key) && event.code === "Key" + letter.toUpperCase())
}

// All icons are local. Never put file names or project text in SVG markup.
const studioPaths = {
  files:"M9 3H5a2 2 0 0 0-2 2v12m6-10h7l5 5v8a1 1 0 0 1-1 1H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM15 7v6h6",
  folder:"M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18",
  search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  notebook:"M6 3h13v18H6zM3 7h5m-5 5h5m-5 5h5m3-10h5",
  history:"M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2",
  books:"M4 4v16m4-16v16m4-16v16m4-16 5 15M3 7h6M3 17h6",
  config:"M3 6h4m4 0h10M3 12h10m4 0h4M3 18h3m4 0h11M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-7 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  sun:"M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  moon:"M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z",
  left:"M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM9 4v16",
  right:"M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM15 4v16",
  plus:"M5 12h14M12 5v14", down:"m6 9 6 6 6-6", forward:"m9 6 6 6-6 6",
  close:"m6 6 12 12M6 18 18 6", check:"m4 12 5 5L20 6", arrow:"M5 12h14m-6-6 6 6-6 6",
  reload:"M4 10a8 8 0 1 1 1 7M4 4v6h6",
  run:"M6 4v16l14-8Z", stop:"M6 6h12v12H6z", save:"M4 3h13l4 4v14H3V3ZM8 3v6h8V3M7 21v-7h10v7",
  copy:"M9 9h12v12H9zM15 6V3H3v12h3",
  sparkle:"M10 4c1 6 2 7 8 8-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-8ZM19 2v6m-3-3h6",
  code:"m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  critic:"M5 4h14M12 4v16m-5 0h10M6 4l-4 9a5 5 0 0 0 8 0ZM2 13h8m8-9-4 9a5 5 0 0 0 8 0Zm-4 9h8",
  repro:"m4 5 3 3 5-5M4 14l3 3 5-5m2-6h7m-7 9h7M4 21h17",
  terminal:"m4 5 7 7-7 7m9 0h7", input:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  chart:"M3 3v17h18M6 14l4-5 4 3 6-8",
  table:"M3 4h18v16H3zm0 5h18M3 14h18M10 9v11",
  image:"M3 4h18v16H3zM3 18l6-7 5 5 3-3 4 4M17 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z",
  notes:"M5 3h10l4 4v14H5ZM9 10h6m-6 4h6m-6 3h4",
  variable:"M6 6l6 13 6-13",
  chat:"M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 4V6q0-2 2-2ZM7 9h10m-10 4h7",
  monitor:"M3 4h18v13H3zm9 13v4m-5 0h10",
  python:"M12 2c-5 0-5 1-5 5h6v1H5c-4 0-4 8 0 8h1c0-4 2-5 5-5h3c3 0 3-2 3-5 0-3 0-4-5-4Zm-2 2a1 1 0 1 1-.1 2A1 1 0 0 1 10 4Z",
  md:"M2 6h20v13H2ZM6 15v-5l2.5 3 2.5-3v5m6-5v5m-2-2 2 2 2-2",
  cell:"M4 9a9 9 0 0 1 16 0A13 13 0 0 0 4 9Zm0 6a9 9 0 0 0 16 0 13 13 0 0 1-16 0Z"
}
function glyph(name) {
  const paths = name === "logo" ? '<path fill="currentColor" stroke="none" transform="scale(.1875)" d="M26 98 57 27Q64 11 71 27L102 98Q104 106 94 105L64 39 34 105Q24 106 26 98Z M17 82Q57 86 86 64L90 70Q57 93 17 89Z M92 53a9 9 0 1 1 18 0a9 9 0 1 1-18 0"/>' :
    name === "julia" ? '<g stroke="none"><circle cx="12" cy="6" r="4.5" fill="#65b85b"/><circle cx="6.5" cy="16" r="4.5" fill="#d76b67"/><circle cx="17.5" cy="16" r="4.5" fill="#ae87dd"/></g>' :
    name === "python" ? '<g stroke="none" fill-rule="evenodd"><path fill="#70b9ee" d="'+studioPaths.python+'"/><path transform="rotate(180 12 12)" fill="#f5cb63" d="'+studioPaths.python+'"/></g>' :
    '<path d="'+studioPaths[name]+'"/>' + (name === "cell" ? '<circle cx="6" cy="20" r="1"/><circle cx="18" cy="3" r="1"/>' : '')
  return '<svg aria-hidden="true" class="ico i-'+name+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>'
}
function fileType(path) {
  const ext = path.split(".").pop().toLowerCase()
  return ({py:["python","Python"], jl:["julia","Julia"], ipynb:["cell","Jupyter"],
    md:["md","Markdown"], csv:["table","CSV"], tsv:["table","TSV"]})[ext] || ["image","FITS"]
}
function fileIcon(el, path) {
  el.insertAdjacentHTML("afterbegin", glyph(fileType(path)[0]))
}
function iconButton(id, name, label) {
  return '<button type="button" class="icon" id="'+id+'" title="'+label+'" aria-label="'+label+'">'+glyph(name)+'</button>'
}

function filePicker(get, tabs, blocked, request, selectFile) {
  const picker = get("#picker"), query = get("#picker input"), results = get("#results")
  let paths = [], choice = 0, generation = 0, limited = false
  function closePicker() {
    generation++
    if (picker.open) picker.close()
    results.replaceChildren()
    paths = []
    query.value = ""
    query.removeAttribute("aria-activedescendant")
  }
  function choose(index) {
    const count = results.childElementCount
    if (!count) return
    choice = (index + count) % count
    for (const row of results.children) row.setAttribute("aria-selected", String(row === results.children[choice]))
    query.setAttribute("aria-activedescendant", results.children[choice].id)
    results.children[choice].scrollIntoView?.({block:"nearest"})
  }
  query.oninput = () => {
    const term = query.value.toLowerCase().trim()
    const matches = paths.filter(path => path.toLowerCase().includes(term))
    if (term) matches.sort((a,b) => Number(b.split("/").pop().toLowerCase().startsWith(term)) - Number(a.split("/").pop().toLowerCase().startsWith(term)))
    results.replaceChildren()
    query.removeAttribute("aria-activedescendant")
    for (const path of matches.slice(0, 100)) {
      const row = document.createElement("button")
      row.setAttribute("role", "option")
      row.tabIndex = -1
      row.id = "result-" + results.childElementCount
      row.textContent = path
      fileIcon(row, path)
      row.onclick = async () => {
        closePicker()
        await selectFile(path)
      }
      results.append(row)
    }
    get("#picker small").textContent = (matches.length ? matches.length + " matches" : "No matching files") +
      (limited ? " · Partial list" : "") + (matches.length > 100 ? " · First 100 shown" : "")
    choose(0)
  }
  query.onkeydown = event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") choose(choice + (event.key === "ArrowDown" ? 1 : -1))
    else if (event.key === "Enter") results.children[choice]?.click()
    else return
    event.preventDefault()
  }
  get("#cancel-picker").onclick = closePicker
  picker.oncancel = event => { event.preventDefault(); closePicker() }
  get("#quick").onclick = get("#lookup").onclick = get("#open-file").onclick = () => {
    if (blocked() || picker.open) return
    const id = ++generation
    picker.showModal()
    query.focus()
    paths = [...tabs.keys()]
    limited = false
    query.oninput()
    get("#picker small").textContent = "Reading file names…"
    return request({action:"files",path:""}, data => {
      if (generation !== id) return
      paths = [...new Set([...tabs.keys(), ...data.paths])]
      limited = data.limited
      query.oninput()
    }, undefined, message => { if (generation === id) get("#picker small").textContent = message })
  }

  return {picker, closePicker}
}
