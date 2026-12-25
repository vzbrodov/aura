// This panel always works in the folder owned by the current Study session.
function projectTools(dialog, api) {
  const panel = document.createElement("dialog")
  panel.id = "tools"
  panel.setAttribute("aria-labelledby", "project-name")
  panel.innerHTML = `
    <header><h2 id="project-name">Project</h2><nav>
      <button id="reload-project">Refresh</button><button id="done">Done</button>
    </nav></header>
    <div class="settings">
      <section id="project-info"></section>
      <section id="skill-list" hidden>
        <h3>Project skills</h3>
        <p>Skills give an agent steps to follow. Read the instructions before you add one.</p>
        <div id="skill-rows"></div>
        <details id="new-skill">
          <summary>Write a skill</summary>
          <form>
            <label>Name<input required maxlength="64" pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="check-units"></label>
            <label>When to use it<input required maxlength="300" placeholder="Check the units in a table before plotting it."></label>
            <label>Instructions<textarea required rows="5" maxlength="10000" placeholder="List each column and its unit. Flag any missing units."></textarea></label>
            <button type="submit">Save and enable</button>
          </form>
        </details>
        <small>Skills are saved in .dsh/skills in this folder. Check what you share in Git.</small>
      </section>
      <section class="plugins"><h3>Plugins</h3>
        <p>Install and manage tools for the app. Only install plugins you trust.</p>
        <button id="plugins">Open plugin manager</button>
      </section>
    </div>
    <footer role="status" aria-live="polite"></footer>`
  dialog.append(panel)
  const get = selector => panel.querySelector(selector)
  const list = get("#skill-rows"), form = get("form")
  const builtins = {
    "check-result":"Compare two saved runs",
    "review-period":"Check a possible period in a light curve",
    "check-sources":"Match claims to papers in your library"
  }
  function add(parent, tag, text) {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    parent.append(node)
    return node
  }
  function button(parent, label, click) {
    const item = add(parent, "button", label)
    item.onclick = click
    return item
  }
  function status(text, error = false) {
    get("footer").textContent = text
    get("footer").toggleAttribute("data-error", error)
  }
  let generation = 0, pending = false
  function lock(value) {
    pending = value
    get(".settings").inert = value
    get("#reload-project").disabled = value
    panel.setAttribute("aria-busy", String(value))
  }
  async function perform(op, params = {}, apply = render) {
    if (pending) return
    const owner = generation
    lock(true)
    status(op === "list" ? "Reading project…" : "Working…")
    try {
      await api.request({action:"project", path:"", op, ...params}, result => {
        if (owner !== generation) return
        status("")
        return apply(result)
      }, undefined, error => { if (owner === generation) status(error, true) })
    } finally {
      if (owner === generation) lock(false)
    }
  }
  function row({name, enabled, blocked}, available) {
    const item = add(list, "details")
    item.dataset.skill = name
    const summary = add(item, "summary")
    add(summary, "span", name)
    const state = blocked ? "Check files" : available ? "Available" : enabled ? "On" : "Off"
    add(summary, "small", state)
    if (enabled) summary.setAttribute("data-on", "")
    if (available) add(item, "p", builtins[name])
    if (blocked) return add(item, "p", "Check the skill files and links in this folder.")
    const view = add(item, "div")
    const show = () => perform(available ? "preview" : "read", {name}, result => {
      view.replaceChildren()
      add(view, "pre", result.text)
      const label = available ? "Add to project" : enabled ? "Disable skill" : "Enable skill"
      const actions = add(view, "div")
      actions.className = "skill-actions"
      button(actions, label, () => perform(available ? "install" : "toggle", {name, revision:result.revision}, data => {
        render(data)
        status(name + (enabled ? " is off." : " is on.") + " Start a new session if the skill list is out of date.")
      }))
      if (enabled) button(actions, "Draft in chat", () => {
        const prompt = "Use the " + name + " skill from .dsh/skills/" + name + "/SKILL.md for this project. Ask me for any missing details."
        if (!api.appendDraft(prompt)) return status("Chat is unavailable. Ask for " + name + " in Standard mode.", true)
        close()
        api.park()
      })
    })
    item.ontoggle = () => {
      if (item.open && !view.childNodes.length) {
        button(view, "Read instructions", show)
        return show()
      }
    }
  }
  function render(data) {
    get("#project-name").textContent = data.name
    const info = get("#project-info")
    info.replaceChildren()
    add(info, "h3", data.ready ? "Research question" : "Set up this folder")
    if (data.problem) add(info, "p", data.problem)
    else if (!data.ready) {
      add(info, "p", "Create .aura to save runs and papers here. Your files stay in place.")
      button(info, "Set up project", () => perform("setup", {}, render))
    } else if (data.questionError) add(info, "p", data.questionError)
    else {
      add(info, "p", "Use question.md to record what you want to test.")
      const edit = () => { close(); return api.question() }
      button(info, data.question ? "Open question.md" : "Create question.md",
        data.question ? edit : () => perform("question", {}, edit))
    }
    get("#skill-list").hidden = !data.ready
    list.replaceChildren()
    get("#new-skill").hidden = Boolean(data.skillError)
    if (data.skillError) return add(list, "p", data.skillError)
    for (const skill of data.skills) row(skill, false)
    for (const name of data.catalog) if (!data.skills.some(skill => skill.name === name)) row({name}, true)
  }
  form.onsubmit = event => {
    event.preventDefault()
    const [name, description, steps] = [...form.elements].map(el => el.value.trim())
    return perform("create", {name, description, steps}, data => {
      render(data)
      form.reset()
      get("#new-skill").open = false
      status("Saved " + name + ". Ask for it by name in chat.")
    })
  }
  function close() {
    generation++
    lock(false)
    if (panel.open) panel.close()
  }
  function reset() {
    close()
    form.reset()
    get("#new-skill").open = false
    get("#project-info").replaceChildren()
    get("#skill-list").hidden = true
    list.replaceChildren()
    get("#project-name").textContent = "Project"
    status("")
  }
  get("#plugins").onclick = () => {
    const event = new Event("aura:open-plugins", {cancelable:true})
    if (window.dispatchEvent(event)) return status("The plugin manager is unavailable in this session.", true)
    close()
    api.park()
  }
  get("#reload-project").onclick = () => perform("list")
  get("#done").onclick = close
  panel.oncancel = event => { event.preventDefault(); close() }
  return {reset, show() {
    if (panel.open) return
    panel.showModal()
    return perform("list")
  }}
}
