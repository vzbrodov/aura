// Highlight a copy of the text. The native editor owns input, undo and selection.
function codeSurface(editor, language, numbers = false) {
  const box = document.createElement("div")
  box.className = "source"
  const gutter = document.createElement("div"), ink = document.createElement("pre")
  gutter.className = "numbers"
  ink.className = "ink"
  gutter.setAttribute("aria-hidden", "true")
  ink.setAttribute("aria-hidden", "true")
  editor.replaceWith(box)
  if (numbers) box.append(gutter)
  box.append(ink, editor)
  editor.wrap = "off"
  const keywords = {
    python: new Set("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case".split(" ")),
    julia: new Set("abstract baremodule begin break catch const continue do else elseif end export finally for function global if import in let local macro module mutable primitive public quote return struct try type using where while".split(" "))
  }
  const tokens = /#[^\n]*|"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\[^\n]|[^"\\\n])*"?|'(?:\\[^\n]|[^'\\\n])*'?|(?:0[xX][\da-fA-F_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d+)(?:[eEfF][+-]?\d+)?)|@?[\p{L}_][\p{L}\p{M}\d_]*!?/gu
  const juliaTokens = new RegExp(/#=[\s\S]*?(?:=#|$)|/.source + tokens.source, "gu")
  let text, mode, lines
  let line = 1
  const positionRow = () => {
    if (numbers) box.style.setProperty("--row", `calc(${line-1}lh + ${12-editor.scrollTop}px)`)
  }
  const locate = row => {
    line = row
    if (!numbers) return
    const selected = editor.selectionEnd > editor.selectionStart
    box.toggleAttribute("data-selected", selected)
    if (selected) box.style.setProperty("--extent", editor.value.slice(editor.selectionStart, editor.selectionEnd-1).split("\n").length + "lh")
    positionRow()
  }
  const align = () => {
    positionRow()
    const {clientWidth, clientHeight, scrollLeft, scrollTop} = editor
    if (clientHeight) gutter.style.height = ink.style.height = clientHeight + "px"
    if (clientWidth) ink.style.width = clientWidth + "px"
    gutter.scrollTop = ink.scrollTop = scrollTop
    ink.scrollLeft = scrollLeft
  }
  const refresh = () => {
    const next = language()
    if (text === editor.value && mode === next) return
    text = editor.value
    mode = next
    const rows = text.split("\n").length
    if (numbers && rows !== lines) {
      gutter.textContent = Array.from({length:rows}, (_, i) => i+1).join("\n")
      box.style.setProperty("--gutter", (String(rows).length + 2) + "ch")
      lines = rows
    }
    const colors = keywords[mode]
    box.toggleAttribute("data-highlight", !!colors)
    ink.replaceChildren()
    if (!colors) return
    const parts = document.createDocumentFragment()
    let pos = 0, total = 0
    for (const match of text.matchAll(mode === "julia" ? juliaTokens : tokens)) {
      const word = match[0]
      const style = word[0] === "#" ? "comment" : /^['"]/.test(word) ? "string" :
        colors.has(word) ? "keyword" : /^[.\d]/.test(word) || /^(True|False|None|true|false|nothing|missing|NaN|Inf)$/.test(word) ? "number" :
        word.startsWith("@") || text[match.index+word.length] === "(" ? "call" : ""
      if (!style) continue
      if (++total > 12000) break
      parts.append(text.slice(pos, match.index))
      const span = document.createElement("span")
      span.className = style
      span.textContent = word
      parts.append(span)
      pos = match.index + word.length
    }
    parts.append(text.slice(pos), "\n")
    ink.append(parts)
    align()
  }
  editor.addEventListener("scroll", align)
  editor.addEventListener("compositionstart", () => box.setAttribute("data-ime", ""))
  editor.addEventListener("compositionend", () => { box.removeAttribute("data-ime"); refresh() })
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(align) : null
  observer?.observe(editor)
  refresh()
  return {box, refresh, align, locate, dispose: () => observer?.disconnect()}
}
