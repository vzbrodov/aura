// Inspect points in table order. Folding changes only the plotted X coordinate.
function studyPlot(get, page) {
  let table
  const x = get("#x"), y = get("#y"), period = get("#period"), svg = get("#chart")
  const number = value => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()) ? Number(value) : NaN
  function setupPlot(data) {
    table = data
    if (!table) {
      svg.onpointermove = svg.onpointerleave = svg.onkeydown = svg.onblur = null
      svg.replaceChildren()
      return
    }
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
    svg.onpointermove = svg.onpointerleave = svg.onkeydown = svg.onblur = null
    const readout = get("#probe")
    readout.textContent = ""
    get("#chart-head h3").textContent = "Scatter plot"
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
    for (const [index,row] of table.rows.entries()) {
      const a = number(row[x.value]), b = number(row[y.value])
      if (Number.isFinite(a) && Number.isFinite(b)) points.push([a,b,index])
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
    const compact = page.clientWidth > 0 && page.clientWidth < 560
    const width = compact ? 410 : 650, origin = compact ? 76 : 92
    const span = width - origin - 32, middle = origin + span / 2
    svg.setAttribute("viewBox", "0 0 " + width + " 400")
    const px = a => right === left ? middle : origin + span * ((a - left) / (right - left))
    const py = b => high === low ? 180 : 330 - 300 * ((b - low) / (high - low))
    const label = (a,b,text,anchor = "middle") => element("text", {
      x:a, y:b, fill:"var(--dim)", "text-anchor":anchor, "font-size":13
    }, text)
    // Show small changes in large values such as Julian dates.
    const offset = (a,b) => a !== b && Math.abs(a) > 1000 * (b - a) ? a : 0
    const dx = offset(left, right), dy = offset(low, high)
    const format = n => String(Number(n.toPrecision(compact ? 5 : 6)))
    const xName = fold ? "Phase" : x.selectedOptions[0].text.split(" · ").slice(1).join(" · ") + (dx ? " (offset from " + dx + ")" : "")
    const yName = y.selectedOptions[0].text.split(" · ").slice(1).join(" · ") + (dy ? " (offset from " + dy + ")" : "")
    get("#chart-head h3").textContent = fold ? "Phase plot" : "Scatter plot"
    svg.style.display = "block"
    svg.setAttribute("aria-label", yName + " by " + xName + ", " + points.length + " points")
    for (let i = 0; i <= 4; i++) {
      const a = (left - dx) + (right - left) * (i / 4)
      const b = (low - dy) + (high - low) * (i / 4)
      if (right !== left || i === 0) {
        const u = right === left ? middle : origin + span * i / 4
        element("line", {x1:u,x2:u,y1:24,y2:338,stroke:"var(--line)"})
        label(u,358,format(a))
      }
      if (high !== low || i === 0) {
        const v = high === low ? 180 : 330 - 300 * i / 4
        element("line", {x1:origin-6,x2:width-25,y1:v,y2:v,stroke:"var(--line)"})
        label(origin-12,v+4,format(b),"end")
      }
    }
    label(middle,388,xName.slice(0,52))
    label(origin,16,yName.slice(0,52),"start")
    element("path", {d:points.map(([a,b]) => "M" + px(a).toFixed(2) + " " + py(b).toFixed(2) + "h0").join(" "),
      stroke:"var(--teal)", opacity:".87", "stroke-linecap":"round", "stroke-width":points.length > 800 ? 2.5 : points.length > 80 ? 4.6 : 7, fill:"none"})
    const marker = element("circle", {r:6, stroke:"var(--ink)", fill:"none", visibility:"hidden"})
    let selected = -1
    function inspect(i) {
      selected = i
      marker.setAttribute("visibility", i < 0 ? "hidden" : "visible")
      if (i < 0) { readout.textContent = ""; return }
      const [a,b,index] = points[i]
      marker.setAttribute("cx", px(a))
      marker.setAttribute("cy", py(b))
      readout.textContent = "Row " + (index + 1) + " · " + (fold ? "φ " + format(a) + " · " : "") +
        "X " + table.rows[index][x.value] + " · Y " + table.rows[index][y.value]
    }
    svg.onpointermove = event => {
      const bounds = svg.getScreenCTM()
      if (!bounds) return
      const pos = new DOMPoint(event.clientX, event.clientY).matrixTransform(bounds.inverse())
      let best = 18*18, nearest = -1
      points.forEach(([a,b], i) => {
        const distance = (px(a) - pos.x)**2 + (py(b) - pos.y)**2
        if (distance < best) { best = distance; nearest = i }
      })
      if (selected !== nearest) inspect(nearest)
    }
    svg.onblur = svg.onpointerleave = () => inspect(-1)
    svg.onkeydown = event => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return
      event.preventDefault()
      const right = event.key === "ArrowRight"
      inspect(selected < 0 ? (right ? 0 : points.length-1) : (selected + (right ? 1 : -1) + points.length) % points.length)
    }
    stats.textContent = points.length + " points · " + (table.rows.length - points.length) + " rows skipped" +
      (fold ? " · Phase zero at X = " + start + ". Points can overlap." : "")
  }
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      if (!table || !page.clientWidth) return
      const narrow = page.clientWidth < 560
      if (narrow !== (svg.getAttribute("viewBox") === "0 0 410 400")) draw()
    }).observe(page)
  }
  x.onchange = y.onchange = period.oninput = draw
  return {setupPlot, draw, x, y, period}
}
