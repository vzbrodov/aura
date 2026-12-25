// The two handles share the space left after reserving a readable center column.
function studyPanels(layout, header) {
  const storageKey = "aura.study.panels.v1"
  const sides = ["files", "agents"]
  const widths = [224, 276]
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (Array.isArray(saved) && saved.length === 2 && saved.every(Number.isFinite)) widths.splice(0, 2, ...saved)
  } catch { /* Browser storage may be off. */ }
  const store = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(widths)) } catch { /* Keep this layout in memory. */ }
  }
  let narrow, drag
  const minimum = [164, 210], normal = [224, 276]
  const visible = [true, true]
  const buttons = sides.map(side => header.querySelector("[data-toggle=" + side + "]"))
  const handles = sides.map(side => layout.querySelector("[data-resize=" + side + "]"))
  function render() {
    const width = layout.clientWidth
    if (!width) return
    const small = width < 850
    if (narrow !== small) {
      narrow = small
      visible[0] = !small
      visible[1] = !small
    }
    layout.toggleAttribute("data-small", small)
    const used = widths.map((n,i) => visible[i] ? Math.min(520, Math.max(minimum[i], n)) : 0)
    let extra = used[0] + used[1] + 410 - width
    for (const i of [0,1]) {
      const cut = Math.max(0, Math.min(extra, used[i] - minimum[i]))
      used[i] -= cut
      extra -= cut
    }
    sides.forEach((side,i) => {
      layout.style.setProperty("--" + side, used[i] + "px")
      const panel = layout.querySelector("#" + side)
      panel.hidden = !visible[i]
      buttons[i].setAttribute("aria-expanded", String(visible[i]))
      const handle = handles[i]
      handle.hidden = narrow || !visible[i]
      handle.setAttribute("aria-valuemin", minimum[i])
      handle.setAttribute("aria-valuemax", Math.min(520, width - used[1-i] - 410))
      handle.setAttribute("aria-valuenow", used[i])
    })
    layout.querySelector("main").hidden = narrow && visible.some(Boolean)
  }
  function set(i, value) {
    widths[i] = Math.max(minimum[i], Math.min(Number(handles[i].getAttribute("aria-valuemax")), value))
    render()
  }
  handles.forEach((handle, i) => {
    const current = () => Number(handle.getAttribute("aria-valuenow"))
    const direction = i === 0 ? 1 : -1
    handle.onkeydown = event => {
      const values = {ArrowLeft:current()-16*direction, ArrowRight:current()+16*direction, Home:minimum[i], End:520, Enter:normal[i]}
      if (!Object.hasOwn(values, event.key)) return
      event.preventDefault()
      set(i, values[event.key])
      store()
    }
    handle.ondblclick = () => { set(i, normal[i]); store() }
    handle.onpointerdown = event => {
      if (event.button !== 0 || drag) return
      handle.setPointerCapture(event.pointerId)
      drag = {id:event.pointerId, start:event.clientX, size:current()}
      layout.toggleAttribute("data-sizing", true)
    }
    handle.onpointermove = event => {
      if (drag?.id === event.pointerId) set(i, drag.size + (event.clientX - drag.start)*direction)
    }
    handle.onlostpointercapture = event => {
      if (drag?.id !== event.pointerId) return
      drag = null
      layout.removeAttribute("data-sizing")
      store()
    }
    buttons[i].onclick = () => {
      visible[i] = !visible[i]
      if (narrow) visible[1-i] = false
      render()
    }
  })
  if (typeof ResizeObserver === "function") new ResizeObserver(render).observe(layout)
  return {
    render,
    showFile() {
      if (narrow) { visible.fill(false); render() }
    },
    showTree() {
      if (narrow) { visible.splice(0,2,true,false); render() }
    }
  }
}
