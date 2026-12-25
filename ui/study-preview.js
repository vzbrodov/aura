// Only use text nodes for untrusted notebook output and FITS header cards.
function renderPreview(panel, data, select) {
  panel.replaceChildren()
  panel.hidden = !data.kind
  if (!data.kind) return
  const add = (parent, tag, text) => {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    parent.append(node)
    return node
  }
  if (data.kind === "notebook") {
    add(panel, "p", data.cells.length + " cells · Read-only · Saved text output only")
    data.cells.forEach((cell, i) => {
      const box = add(panel, "section")
      add(box, "small", (i + 1) + " · " + cell.type)
      add(box, "pre", cell.source)
      if (cell.output) {
        add(box, "small", "Saved output")
        add(box, "pre", cell.output).className = "output"
      }
    })
    return
  }
  const bar = add(panel, "div")
  bar.className = "axes"
  const hdu = add(add(bar, "label", "FITS extension (HDU)"), "select")
  data.hdus.forEach((unit, i) => hdu.add(new Option(i + " · " + unit.name, String(i))))
  hdu.value = String(data.hdu)
  hdu.onchange = () => {
    const index = Number(hdu.value)
    hdu.value = String(data.hdu)
    return select(index, 0)
  }
  const unit = data.hdus[data.hdu]
  if (data.pixels) {
    if (unit.dims.length === 3) {
      const plane = add(add(bar, "label", "Plane of " + unit.dims[2]), "input")
      plane.type = "number"
      plane.min = "1"
      plane.max = String(unit.dims[2])
      plane.value = String(data.plane + 1)
      plane.onchange = () => {
        const index = Number(plane.value) - 1
        plane.value = String(data.plane + 1)
        if (Number.isInteger(index) && index >= 0 && index < unit.dims[2]) return select(data.hdu, index)
      }
    }
    const stretch = add(add(bar, "label", "Brightness"), "select")
    stretch.add(new Option("Asinh", "asinh"))
    stretch.add(new Option("Linear", "linear"))
    const canvas = add(panel, "canvas")
    const w = canvas.width = Math.ceil(data.width / data.step)
    const h = canvas.height = Math.ceil(data.height / data.step)
    canvas.style.setProperty("--image-width", (48 * w / h) + "dvh")
    canvas.setAttribute("aria-label", "FITS preview, first row at the bottom")
    const note = add(panel, "p")
    const probe = add(panel, "small", "Move over the image to read a sample.")
    const values = data.pixels.filter(Number.isFinite).sort((a, b) => a - b)
    const scale = data.unit ? " " + data.unit : ""
    const low = values[Math.floor(values.length * .01)]
    const high = values[Math.max(0, Math.ceil(values.length * .99) - 1)]
    const min = high > low ? low : values[0]
    const max = high > low ? high : values[values.length - 1]
    note.textContent = data.width + " × " + data.height + " · " +
      (data.step === 1 ? "All pixels" : "Every " + data.step + " pixels on each axis") +
      (values.length ? " · Display range " + min + " to " + max + scale : " · No valid pixels")
    canvas.onpointermove = event => {
      const rect = canvas.getBoundingClientRect()
      const x = Math.floor((event.clientX - rect.left) * w / rect.width)
      const y = h - 1 - Math.floor((event.clientY - rect.top) * h / rect.height)
      if (x < 0 || y < 0 || x >= w || y >= h) return
      const value = data.pixels[y*w+x]
      probe.textContent = "X " + (1 + x*data.step) + " · Y " + (1 + y*data.step) + " · " +
        (value === null ? "No value" : value + scale)
    }
    const ctx = canvas.getContext("2d")
    const draw = () => {
      const image = ctx.createImageData(w, h)
      data.pixels.forEach((value, i) => {
        if (value === null) return
        const index = ((h - 1 - Math.floor(i/w)) * w + i%w) * 4
        const t = max === min ? .5 : Math.max(0, Math.min(1, (value - min) / (max - min)))
        const shade = 255 * (stretch.value === "linear" ? t : Math.asinh(15*t) / Math.asinh(15))
        image.data.fill(shade, index, index + 3)
        image.data[index+3] = 255
      })
      ctx.putImageData(image, 0, 0)
    }
    stretch.onchange = draw
    draw()
  } else {
    add(panel, "p", "Header only. Select a 2D image or a 3D cube to see pixels.")
  }
  const details = add(panel, "details")
  details.open = !data.pixels
  add(details, "summary", "FITS header · BITPIX " + unit.bitpix)
  add(details, "pre", data.cards.join("\n"))
}
