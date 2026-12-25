const assert = require("node:assert/strict")
const { execFileSync } = require("node:child_process")
const { mkdtempSync, readFileSync, readdirSync, rmSync } = require("node:fs")
const { createRequire, stripTypeScriptTypes } = require("node:module")
const { tmpdir } = require("node:os")
const { join, resolve } = require("node:path")
const { test } = require("node:test")

const root = resolve(__dirname, "..")
process.env.AURA_APP_ROOT = root
const app = join(root, "build/harness")
const { JSDOM } = createRequire(join(app, "package.json"))("jsdom")

test("the report compares a repeat with its original run", t => {
  const scratch = mkdtempSync(join(tmpdir(), "aura-report-"))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const project = join(scratch, "Star")
  const cli = (action, ...args) => execFileSync("python3", [
    join(root, "aura.py"), action, project, ...args
  ], { stdio: ["ignore", "ignore", "inherit"] })
  cli("demo")
  const store = join(project, ".aura")
  const first = readdirSync(join(store, "runs")).sort()[0]
  cli("repeat", first)
  const html = readFileSync(join(store, "report.html"), "utf8")
  const { window } = new JSDOM(html, { runScripts: "outside-only" })
  t.after(() => window.close())
  window.eval(readFileSync(join(root, "ui/research.js"), "utf8"))
  const panel = window.document.querySelector("main").shadowRoot
  const get = selector => panel.querySelector(selector)
  assert.equal(get("#review").hidden, true)
  assert.equal(get("#a").value, first)
  assert.match(get("#check").textContent, /same output/)
  assert.equal(panel.querySelectorAll("[data-metric]").length, 2)
  get("#a").selectedIndex = 1
  get("#a").dispatchEvent(new window.Event("change"))
  assert.equal(get("#id-a").textContent, get("#a").value)
  assert.match(get("#results").textContent, /rmse/)
  assert.equal(panel.querySelectorAll("[data-metric][data-change]").length, 2)
})

function shell(t, module = "research") {
  const web = join(app, "apps/web")
  const { window } = new JSDOM(readFileSync(join(web, "index.html"), "utf8"), {
    runScripts: "outside-only"
  })
  t.after(() => window.close())
  const { document } = window
  assert.ok(document.querySelector(`script[src="./aura-${module}.js"]`))
  window.eval(readFileSync(join(web, `aura-${module}.js`), "utf8"))
  const dialog = document.body.lastElementChild.shadowRoot.querySelector("dialog")
  // jsdom does not have a native modal layer.
  dialog.showModal = () => { dialog.open = true }
  dialog.close = () => {
    dialog.open = false
    dialog.dispatchEvent(new window.Event("close"))
  }
  return { window, dialog, get: selector => dialog.querySelector(selector) }
}

test("the sidebar works without a workspace", t => {
  const { window, dialog, get } = shell(t)
  window.dispatchEvent(new window.Event("aura:show-runs"))
  assert.equal(dialog.open, true)
  assert.match(get("#summary").textContent, /Open a session/)
  dialog.querySelector("#close").click()
  assert.equal(dialog.open, false)
})

function workspace(t, readBytes, module = "research", auraPapers, auraRun, auraCell) {
  const panel = shell(t, module)
  const { window } = panel
  window.TextDecoder = TextDecoder
  const reader = readFileSync(join(root, "ui/workspace.ts"), "utf8")
  const preview = readFileSync(join(app, "packages/client/ui-sidebar-documentpreview/src/client/index.ts"), "utf8")
  assert.ok(preview.includes(reader))
  let key = "alpha", sync, dispose
  const current = {
    getSnapshot: () => ({key}),
    subscribe(fn) { sync = fn; return () => { sync = undefined } }
  }
  const ctx = {
    effect(fn) { dispose = fn() },
    uiSession: {adapter: {current}},
    remote: {workspaceFiles: {readBytes, auraPapers, auraStudy: auraPapers, auraRun, auraCell}}
  }
  const register = new window.Function("ctx", stripTypeScriptTypes(reader))
  register(ctx)
  t.after(() => dispose())
  return {
    ...panel,
    open() { window.dispatchEvent(new window.Event(module === "research" ? "aura:show-runs" : "aura:show-" + module)) },
    select(id) { key = id; sync() }
  }
}

const settled = () => new Promise(resolve => setImmediate(resolve))
function response(project, ids) {
  const runs = ids.map(id => ({
    id, script: "flux.py", status: "done", args: [id], inputs: ["flux.csv"],
    files: {"flux.csv": "same"}, metrics: {period: Number(id)}
  }))
  const data = Buffer.from(JSON.stringify({schema: "aura.runs.v1", project, runs}))
  return {ok: true, value: {data, eof: true}}
}

test("Standard delegates to four science presets with separate tool lists", () => {
  const yaml = createRequire(join(app, "package.json"))("js-yaml")
  // Inspect the packaged configuration without evaluating host expressions.
  const schema = yaml.DEFAULT_SCHEMA.extend([new yaml.Type("tag:yaml.org,2002:js", {kind: "scalar"})])
  const bundle = join(app, "packages/bundle/web-app")
  const manifest = JSON.parse(readFileSync(join(bundle, "package.json"), "utf8"))
  const file = "./presets/standard.patch.yml"
  assert.ok(manifest.dsh.bundle.patch.includes(file))
  assert.ok(manifest.files.includes(file.slice(2)))
  const [{insert}] = yaml.load(readFileSync(join(bundle, file), "utf8"), {schema})
  const [parent, ...children] = insert.map(row => row.config)
  const plugin = (role, id) => role.plugins.find(row => row.id === id)?.config
  const spawn = plugin(parent, "tool-subagent")
  assert.equal(spawn.provider, "spawn")
  assert.equal(plugin(parent, "tool-subagent-fork").allowedAgentPresets, undefined)
  const read = ["read", "read_image", "glob", "grep"]
  const expected = {
    "aura-literature": [...read, "web_search"],
    "aura-code": [...read, "write", "edit", "apply_patch"],
    "aura-critic": read,
    "aura-repro": read
  }
  assert.deepEqual(spawn.allowedAgentPresets, Object.keys(expected))
  assert.deepEqual(children.map(role => role.id), spawn.allowedAgentPresets)
  for (const role of children) {
    assert.ok(plugin(parent, "persona").prefix.includes(role.id))
    assert.ok(plugin(role, "persona").prefix.includes(role.name))
    assert.deepEqual(plugin(role, "tool-registry-native").allow, expected[role.id])
    const edit = role.id === "aura-code"
    assert.deepEqual(plugin(role, "tool-fs"), {write: edit, edit, applyPatch: edit})
    assert.deepEqual(plugin(role, "tool-web"),
      role.id === "aura-literature" ? {search: true, fetch: false} : undefined)
    assert.ok(role.plugins.every(row => row.name.endsWith("/dsh-" + row.id)))
  }
})

test("review uses only selected light curve IDs and never sends a chat message", async t => {
  const scratch = mkdtempSync(join(tmpdir(), "aura-review-"))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const folder = join(scratch, "Star")
  execFileSync("python3", [join(root, "aura.py"), "demo", folder], {stdio: "ignore"})
  const data = readFileSync(join(folder, ".aura/runs.json"))
  const {runs} = JSON.parse(data)
  const {open, get, window, select} = workspace(t, async id => {
    if (id === "alpha") return {ok: true, value: {data, eof: true}}
    if (id === "beta") return response("Beta", ["../../private", runs[0].id])
    const failed = JSON.parse(data)
    failed.runs[0].status = "failed"
    return {ok: true, value: {data: Buffer.from(JSON.stringify(failed)), eof: true}}
  })
  let copied
  window.navigator.clipboard = {writeText: async text => { copied = text }}
  open()
  await settled()
  assert.equal(get("#review").hidden, false)
  assert.equal(copied, undefined)
  get("#review").open = true
  get("#copy-request").click()
  await settled()
  assert.equal(copied, get("#request").textContent)
  assert.ok(copied.includes(runs[1].id + " and " + runs[0].id))
  assert.match(copied, /aura-critic.*aura-repro/)
  assert.doesNotMatch(copied, /flux.csv|period.py|Star/)
  get("#a").selectedIndex = 0
  get("#a").dispatchEvent(new window.Event("change"))
  assert.equal(get("#review").hidden, true)
  assert.equal(get("#request").textContent, "")
  get("#b").selectedIndex = 1
  get("#b").dispatchEvent(new window.Event("change"))
  assert.ok(get("#request").textContent.includes(runs[0].id + " and " + runs[1].id))
  window.navigator.clipboard = undefined
  get("#copy-request").click()
  await settled()
  assert.match(get("#copy-status").textContent, /by hand/)
  select("beta")
  assert.equal(get("#request").textContent, "")
  await settled()
  assert.equal(get("#review").hidden, true)
  assert.equal(get("#request").textContent, "")
  select("failed")
  await settled()
  assert.match(get("#check").textContent, /did not finish/)
  assert.equal(get("#review").hidden, true)
  const file = get("input")
  Object.defineProperty(file, "files", {value: [{text: async () => data.toString()}]})
  await file.onchange()
  assert.match(get("#summary").textContent, /Local file/)
  assert.equal(get("#review").hidden, true)
})

test("workspace refresh reads the current index and includes new runs", async t => {
  const ids = []
  const { open, get, dialog } = workspace(t, async (session, path, options, signal) => {
    assert.equal(session, "alpha")
    assert.equal(path, ".aura/runs.json")
    assert.equal(Object.keys(options).length, 0)
    assert.equal(signal.aborted, false)
    return response("Моя звезда", ids)
  })
  open()
  await settled()
  assert.equal(get("h1").textContent, "Моя звезда")
  assert.match(get("#summary").textContent, /Current workspace · No runs/)
  assert.equal(get("#results").hidden, true)
  ids.unshift("6")
  get("#refresh").click()
  await settled()
  assert.equal(get("article").hasAttribute("data-single"), true)
  assert.equal(get("#check").hidden, true)
  ids.unshift("4")
  get("#refresh").click()
  await settled()
  assert.equal(get("article").hasAttribute("data-single"), false)
  assert.equal(get("#a").value, "6")
  assert.equal(get("#b").value, "4")
  get("#a").value = "4"
  get("#a").dispatchEvent(new dialog.ownerDocument.defaultView.Event("change"))
  ids.unshift("5", "7")
  get("#refresh").click()
  await settled()
  assert.equal(get("#a").value, "4")
  assert.equal(get("#b").value, "5")
  get("#close").click()
  assert.equal(dialog.open, false)
  assert.equal(get("#results tbody").textContent, "")
  assert.equal(get("#id-b").textContent, "")
})

test("a late response cannot replace the next project's results", async t => {
  const first = Promise.withResolvers()
  let oldSignal
  const { open, get, select } = workspace(t, (id, path, options, signal) => {
    if (id === "alpha") {
      oldSignal = signal
      return first.promise
    }
    return response("Beta", ["3", "2"])
  })
  open()
  select("beta")
  assert.equal(oldSignal.aborted, true)
  await settled()
  first.resolve(response("Alpha", ["9"]))
  await settled()
  assert.equal(get("h1").textContent, "Beta")
  assert.equal(get("#b").value, "3")
  assert.equal(get("#notice").hidden, true)
  select(undefined)
  assert.equal(get("#results").hidden, true)
  assert.equal(get("#b").options.length, 0)
  assert.match(get("#summary").textContent, /Open a session/)
})

test("failed reads clear old results and allow a local file", async t => {
  const { open, get, select } = workspace(t, async id =>
    id === "alpha" ? response("Alpha", ["2"]) : {ok: false})
  open()
  await settled()
  select("beta")
  await settled()
  assert.equal(get("#results").hidden, true)
  assert.match(get("#notice").textContent, /Could not read/)
  const file = get("input")
  const text = async () => response("Archive", ["7"]).value.data.toString()
  Object.defineProperty(file, "files", { value: [{text}] })
  await file.onchange()
  assert.equal(get("h1").textContent, "Archive")
  assert.match(get("#summary").textContent, /Local file/)
  assert.equal(get("#notice").hidden, true)
  get("#refresh").click()
  await settled()
  assert.equal(get("#notice").hidden, false)
  assert.equal(get("tbody").textContent, "")
})

test("Papers reads the CLI library, filters it and exports both citations", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-papers-"))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  const cli = (...args) => execFileSync("python3", [join(root, "aura.py"), ...args], {stdio: ["ignore", "ignore", "inherit"]})
  cli("attach", project)
  cli("papers", project, "add", "Dust <em>test</em>", "--author", "Sky, A.", "--doi", "10.1234/dust")
  cli("papers", project, "add", "Gas clouds", "--year", "2025")
  const { open, get, window, select } = workspace(t, async (id, path) => {
    assert.equal(path, ".aura/papers.json")
    if (id === "beta") return {ok: false}
    return {ok: true, value: {eof: true, data: readFileSync(join(project, path))}}
  }, "papers")
  open()
  await settled()
  assert.equal(get("ul").children.length, 2)
  assert.equal(get("ul em"), null)
  assert.match(get("ul").textContent, /Dust <em>/)
  get("input").value = "sky"
  get("input").dispatchEvent(new window.Event("input"))
  assert.equal(get("ul").children.length, 1)
  assert.equal(get("a").href, "https://doi.org/10.1234/dust")
  let saved, name, copied
  window.navigator.clipboard = {writeText: async key => { copied = key }}
  await get("footer button").onclick()
  assert.match(copied, /^Sky_/)
  window.URL.createObjectURL = blob => { saved = blob; return "blob:test" }
  window.HTMLAnchorElement.prototype.click = function() { name = this.download }
  get("#export").click()
  assert.equal(name, "references.bib")
  const reader = new window.FileReader()
  const output = new Promise(resolve => { reader.onload = () => resolve(reader.result) })
  reader.readAsText(saved)
  const library = JSON.parse(readFileSync(join(project, ".aura/papers.json"), "utf8"))
  assert.equal(await output, library.papers.map(row => row.bibtex).join("\n"))
  select("beta")
  await settled()
  assert.equal(get("ul").children.length, 0)
  assert.equal(get("#export").disabled, true)
  assert.match(get("[role=status]").textContent, /Could not read/)
})

function projectService(project, kind = "owner", methodName = "auraPapers") {
  const api = join(app, "packages/api/workspace-files/src")
  const method = readFileSync(join(root, "scripts/project-methods.ts"), "utf8")
  assert.ok(readFileSync(join(api, "index.ts"), "utf8").includes(method))
  const code = stripTypeScriptTypes("class Service {\n" + method.replaceAll("@Remote", "") + "}\n")
  const { runAuraProject } = require(join(api, "aura-project.ts"))
  const Service = new Function("runAuraProject", "RemoteError", code + "return Service")(runAuraProject, Error)
  const service = new Service()
  service.ctx = {
    invocation: {peer: {principal: {kind}}},
    fs: {resolve: async path => path, processPath: path => path, processPathFromHostPath: path => path}
  }
  return async (id, payload, signal) => {
    assert.equal(id, "alpha")
    const value = await service[methodName]({workspaceRoot: project, sessionId:id}, payload, signal)
    return {ok: true, value}
  }
}

test("the Papers form saves through the generated host using the session folder", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura paper service "))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  execFileSync("python3", [join(root, "aura.py"), "attach", project], {stdio: "ignore"})
  const read = async (id, path) => ({ok: true, value: {eof: true, data: readFileSync(join(project, path))}})
  const { open, get } = workspace(t, read, "papers", projectService(project))
  open()
  await settled()
  get("[data-mode=manual]").click()
  get("#title").value = "Спектры & stars"
  get("#authors").value = "Hill, Ada\nNg, Sam"
  get("#year").value = "2025"
  get("#doi").value = "10.1234/stars"
  await get("#manual").onsubmit({preventDefault() {}})
  assert.match(get("[role=status]").textContent, /Saved Hill2025_/)
  assert.equal(get("h2").textContent, "Спектры & stars")
  const library = JSON.parse(readFileSync(join(project, ".aura/papers.json"), "utf8"))
  assert.equal(library.papers.length, 1)
  assert.match(library.papers[0].bibtex, /Hill, Ada and Ng, Sam/)
  const signal = new AbortController().signal
  await assert.rejects(projectService(project, "viewer")("alpha", "{}", signal), /forbidden/)
  const invalid = await projectService(project)("alpha", JSON.stringify({action: "add", title: "Paper", year: "bad"}), signal)
  assert.match(JSON.parse(invalid.value).error, /four digits/)
})

test("catalog search retries after an error and saves the selected PDF by result ID", async t => {
  const commands = []
  const read = async () => ({ok: true, value: {eof: true, data: Buffer.from(JSON.stringify({
    schema: "aura.papers.v1", project: "Star", papers: []
  }))}})
  const row = {title: "Dust <b>test</b>", authors: ["Ray"], arxiv: "2401.01234", id: "chosen", year: "2024"}
  const {open, get, window} = workspace(t, read, "papers", async (id, payload) => {
    const command = JSON.parse(payload)
    commands.push(command)
    const answer = commands.length === 1 ? {error: "Try later."} :
      command.action === "search" ? {results: [row]} :
        {saved: {...row, key: "Ray2024", pdf: "papers/Ray2024.pdf", bibtex: "entry"}}
    return {ok: true, value: JSON.stringify(answer)}
  })
  open()
  await settled()
  get("[data-mode=search]").click()
  get("#source").value = "ads"
  get("#source").dispatchEvent(new window.Event("change"))
  get("#query").value = ' title:"rotation" '
  const submit = () => get("#search").onsubmit({preventDefault() {}})
  await submit()
  assert.deepEqual(commands[0], {action: "search", source: "ads", query: 'title:"rotation"'})
  assert.equal(get("[role=status]").textContent, "Try later.")
  assert.equal(get("#search button").disabled, false)
  await submit()
  assert.equal(get("h2 b"), null)
  assert.equal(get("h2").textContent, row.title)
  await get("footer button:nth-child(2)").onclick()
  assert.deepEqual(commands[2], {action: "save", id: "chosen", pdf: true})
  assert.match(get("footer").textContent, /Saved · Ray2024/)
  get("[data-mode=saved]").click()
  assert.match(get("ul").textContent, /papers\/Ray2024.pdf/)
  assert.equal(get("#export").disabled, false)
})

test("late searches never populate another session", async t => {
  const delayed = Promise.withResolvers()
  let first
  const read = async id => ({ok: true, value: {eof: true, data: Buffer.from(JSON.stringify({
    schema: "aura.papers.v1", project: id, papers: []
  }))}})
  const {open, get, select} = workspace(t, read, "papers", (id, payload, signal) => {
    first = signal
    return delayed.promise
  })
  open()
  await settled()
  get("[data-mode=search]").click()
  get("#query").value = "private term"
  const request = get("#search").onsubmit({preventDefault() {}})
  select("beta")
  assert.equal(first.aborted, true)
  delayed.resolve({ok:true, value: JSON.stringify({results: [{title: "Earlier", authors: []}]})})
  await request
  await settled()
  assert.equal(get("h1").textContent, "beta")
  assert.equal(get("#query").value, "")
  assert.equal(get("li"), null)
  assert.equal(get("#search").hidden, true)
})

test("a plain workspace only gets a library after the user chooses Set up library", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-setup-"))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  const {open, get} = workspace(t, async () => ({ok:false}), "papers", projectService(project))
  open()
  for (let i = 0; i < 150 && get("#init").hidden; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(get("#init").hidden, false)
  assert.deepEqual(readdirSync(project), [])
  await get("#init").onclick()
  assert.equal(get("#search").hidden, false)
  for (const name of ["runs", "papers"]) {
    const data = JSON.parse(readFileSync(join(project, ".aura", name + ".json"), "utf8"))
    assert.deepEqual(data[name], [])
  }
})

test("Study plots a light curve and edits a script through the owner service", async t => {
  const scratch = mkdtempSync(join(tmpdir(), "aura-study-"))
  t.after(() => rmSync(scratch, {recursive:true, force:true}))
  const project = join(scratch, "Star")
  execFileSync("python3", [join(root, "aura.py"), "demo", project], {stdio:"ignore"})
  const service = projectService(project, "owner", "auraStudy")
  const viewer = projectService(project, "viewer", "auraStudy")
  await assert.rejects(viewer("alpha", "{}", new AbortController().signal), /forbidden/)
  let pending
  const runner = projectService(project, "owner", "auraRun")
  await assert.rejects(projectService(project, "viewer", "auraRun")("alpha", "{}", new AbortController().signal), /forbidden/)
  const {open, get, dialog} = workspace(t, undefined, "study",
    (...args) => (pending = service(...args)), runner)
  open()
  await pending
  await settled()
  const expand = async name => {
    const entry = [...dialog.querySelectorAll("summary")].find(item => item.textContent === name)
    entry.parentElement.open = true
    await entry.parentElement.ontoggle()
  }
  await expand("data")
  await get('[data-path="data/flux.csv"]').onclick()
  assert.match(get("#stats").textContent, /0 rows skipped/)
  assert.match(get("#chart").getAttribute("aria-label"), /flux by .*hour/)
  assert.equal(get("#plot > svg[role=img]"), get("#chart"))
  assert.equal(get("#chart-head .ico").getAttribute("viewBox"), "0 0 24 24")
  const original = get("#chart path").getAttribute("d")
  const period = get("#period")
  period.value = "4"
  period.oninput()
  assert.match(get("#stats").textContent, /Phase zero at X = 0/)
  const folded = get("#chart path").getAttribute("d")
  assert.notEqual(folded, original)
  assert.equal(new Set(folded.match(/M[0-9.]+/g)).size, 4)
  period.value = "0"
  period.oninput()
  assert.equal(get("#chart path"), null)
  assert.match(get("#stats").textContent, /positive period/)
  get("#use").click()
  await expand("src")
  await get('[data-path="src/period.py"]').onclick()
  const editor = get("#editor textarea")
  const originalScript = editor.value
  assert.match(originalScript, /import math/)
  get("#args").value = "5"
  get("#args").oninput()
  assert.equal(get("#command").textContent, "aura-run run . --input './data/flux.csv' './src/period.py' '5'")
  const run = get("#command").textContent.replace(/^aura-run /, 'python3 "$1" ')
  execFileSync("/bin/sh", ["-c", run, "study", join(root, "aura.py")], {cwd:project, stdio:"ignore"})
  const index = JSON.parse(readFileSync(join(project, ".aura/runs.json"), "utf8"))
  assert.equal(index.runs[0].metrics.period_h, 5)
  assert.deepEqual(index.runs[0].inputs, ["data/flux.csv"])
  get("#run").click()
  assert.equal(get("#review-run").hidden, false)
  get("#cancel").click()
  assert.equal(get("#review-run").hidden, true)
  assert.equal(readdirSync(join(project, ".aura/runs")).length, 3)
  get("#run").click()
  const result = get("#confirm").onclick()
  assert.equal(get("#run").disabled, true)
  assert.equal(get("#stop").hidden, false)
  await result
  assert.match(get("#log").textContent, /done · Exit 0/)
  assert.match(get("#log").textContent, /period_h/)
  assert.equal(readdirSync(join(project, ".aura/runs")).length, 4)
  assert.equal(get("#role").options.length, 4)
  get("#role").value = "aura-code"
  get("#role").onchange()
  assert.match(get("#request").textContent, /aura-code.*src\/period.py/)
  editor.value += "\n# test edit\n"
  editor.oninput()
  assert.equal(get("#copy-command").disabled, true)
  assert.equal(get("#run").disabled, true)
  await get('[data-path="src/period.jl"]').onclick()
  assert.notEqual(get("#editor textarea").value, originalScript)
  get('[data-tab="data/flux.csv"] [role=tab]').click()
  assert.equal(period.value, "0")
  assert.match(get("#stats").textContent, /positive period/)
  await get('[data-path="src/period.py"]').onclick()
  assert.equal(get("#editor textarea"), editor)
  assert.equal(get("#args").value, "5")
  assert.match(get("#log").textContent, /period_h/)
  assert.match(editor.value, /# test edit/)
  await get("#save").onclick()
  assert.equal(readFileSync(join(project, "src/period.py"), "utf8"), editor.value)
  assert.equal(get("#save").disabled, true)
  assert.equal(get("#copy-command").disabled, false)
})

test("Study keeps drafts separate and drops a late file after a session switch", async t => {
  const late = Promise.withResolvers()
  const service = async (id, payload) => {
    const {path, action} = JSON.parse(payload)
    if (action === "list") return {ok:true, value:JSON.stringify({
      entries:[{name:"test.py",kind:"text"}, {name:"late.py",kind:"text"}]
    })}
    if (path === "late.py") return late.promise
    return {ok:true, value:JSON.stringify({text:id, revision:id})}
  }
  const {open, get, select} = workspace(t, undefined, "study", service)
  open()
  await settled()
  await get('[data-path="test.py"]').onclick()
  const editor = get("#editor textarea")
  editor.value = "alpha edits"
  editor.oninput()
  const old = get('[data-path="late.py"]').onclick()
  select("beta")
  await settled()
  await get('[data-path="test.py"]').onclick()
  late.resolve({ok:true, value:JSON.stringify({text:"stale",revision:"old"})})
  await old
  assert.equal(editor.isConnected, false)
  assert.equal(get("#editor textarea").value, "beta")
  select("alpha")
  await settled()
  await get('[data-path="test.py"]').onclick()
  assert.equal(get("#editor textarea").value, "alpha edits")
  assert.equal(get("#save").disabled, false)
})

test("Study restores code, selections and questions, and only discards edits on confirmation", async t => {
  const files = {"a.py":"import math\n# <img src=x>\nprint(3)\n", "b.jl":"function peak(x)\n  maximum(x)\nend"}
  let reads = 0
  const {open, get, window, dialog} = workspace(t, undefined, "study", async (_, payload) => {
    const {action, path} = JSON.parse(payload)
    if (action === "open") reads++
    return {ok:true, value:JSON.stringify(action === "list" ?
      {entries:Object.keys(files).map(name => ({name}))} : {text:files[path], revision:"r1"})}
  })
  open()
  await settled()
  await get('[data-path="a.py"]').onclick()
  const editor = get("#editor textarea")
  assert.equal(get(".numbers").textContent, "1\n2\n3\n4")
  assert.equal(get(".ink .keyword").textContent, "import")
  assert.equal(get(".ink .comment").textContent, "# <img src=x>")
  assert.equal(get(".ink img"), null)
  editor.value += "x = 42"
  editor.dispatchEvent(new window.Event("input"))
  editor.setSelectionRange(0, 12)
  get("#question").value = "Why import math?"
  get("#question").oninput()
  assert.equal(get("#draft-request").disabled, true)
  assert.ok(get('[data-tab="a.py"][data-edited]'))
  await get('[data-path="b.jl"]').onclick()
  assert.equal(get(".ink .keyword").textContent, "function")
  assert.equal(get("#question").value, "")
  assert.equal(get("#draft-request").disabled, false)
  assert.equal(get("#target").textContent, "b.jl")
  get('[aria-selected="true"]').dispatchEvent(new window.KeyboardEvent("keydown", {key:"ArrowLeft"}))
  assert.equal(get("#editor textarea"), editor)
  assert.equal(editor.selectionEnd, 12)
  assert.match(get("#request").textContent, /"a.py", line 1\./)
  assert.match(get("#request").textContent, /Why import math/)
  assert.match(get(".ink").textContent, /x = 42/)
  assert.equal(reads, 2)
  window.confirm = () => false
  get('[aria-label="Close a.py"]').click()
  assert.equal(get("#path").textContent, "a.py")
  window.confirm = () => true
  get('[aria-label="Close a.py"]').click()
  assert.equal(get("#path").textContent, "b.jl")
  assert.equal(dialog.querySelectorAll("[role=tab]").length, 1)
  get('[aria-label="Close b.jl"]').click()
  assert.equal(get("#empty").hidden, false)
  assert.equal(get("#editor").hidden, true)
  assert.equal(get("#draft-request").disabled, true)
  await get('[data-path="a.py"]').onclick()
  assert.equal(get("#editor textarea").value, files["a.py"])
})

test("A failed reload keeps unsaved text and a later save updates the cached revision", async t => {
  let failRead = false
  const revisions = []
  const {get, open, window} = workspace(t, undefined, "study", async (_, payload) => {
    const {action, revision} = JSON.parse(payload)
    if (action === "save") revisions.push(revision)
    const result = action === "list" ? {entries:[{name:"x.py"},{name:"y.py"}]} :
      action === "save" ? {revision:"r" + revisions.length} :
      failRead ? {error:"File is missing."} : {text:"x = 0", revision:"r0"}
    return {ok:true, value:JSON.stringify(result)}
  })
  open()
  await settled()
  await get('[data-path="x.py"]').onclick()
  const editor = get("#editor textarea")
  editor.value = "x = 1"
  editor.oninput()
  window.confirm = () => true
  failRead = true
  await get("#revert").onclick()
  assert.match(get("footer").textContent, /File is missing/)
  assert.equal(get("#editor textarea").value, "x = 1")
  assert.equal(get("#save").disabled, false)
  failRead = false
  await get("#save").onclick()
  await get('[data-path="y.py"]').onclick()
  get('[data-tab="x.py"] [role=tab]').click()
  assert.equal(get("#save").disabled, true)
  assert.equal(editor.value, "x = 1")
  editor.value = "x = 2"
  editor.oninput()
  await get("#save").onclick()
  assert.deepEqual(revisions, ["r0", "r1"])
})

test("Study appends a review to the matching draft, preserves tabs and never submits", async t => {
  const {open, get, dialog, window, select} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list" ?
      {entries:[{name:"test.py"}]} : {text:"one\ntwo\nthree",revision:"r"})
  }))
  const hub = readFileSync(join(app, "packages/client/ui-conversation/src/client/input/hub.ts"), "utf8")
  const listener = readFileSync(join(root, "ui/chat-draft.ts"), "utf8")
  assert.ok(hub.includes(listener))
  assert.ok(hub.includes("window.removeEventListener('aura:draft-review', addReview)"))
  const register = new window.Function("binding", "shell", stripTypeScriptTypes(listener))
  let ready = false
  const received = []
  for (const sessionId of ["beta", "alpha"]) register({sessionId}, {
    canInsertReferences: () => ready,
    requestDraftInitialization({prompt, whenDraftExists}) {
      received.push({sessionId, prompt, whenDraftExists})
      return "applied"
    }
  })
  open()
  await settled()
  await get('[data-path="test.py"]').onclick()
  const editor = get("#editor textarea")
  editor.setSelectionRange(1, 8)
  editor.dispatchEvent(new window.Event("select"))
  get("#question").value = "Explain the units."
  get("#question").oninput()
  assert.equal(get("#target").textContent, "test.py, lines 1–2")
  get("#draft-request").click()
  assert.match(get("footer").textContent, /Copy the request/)
  assert.equal(received.length, 0)
  assert.equal(dialog.open, true)
  ready = true
  get("#draft-request").click()
  assert.equal(dialog.open, false)
  assert.equal(received.length, 1)
  assert.equal(received[0].sessionId, "alpha")
  assert.equal(received[0].whenDraftExists, "append")
  assert.match(received[0].prompt, /"test.py", lines 1–2\..*\nExplain the units\./)
  assert.doesNotMatch(received[0].prompt, /three/)
  open()
  assert.equal(get("#editor textarea"), editor)
  assert.equal(get("#question").value, "Explain the units.")
  get("#draft-request").click()
  select("beta")
  open()
  await settled()
  assert.equal(get("[role=tab]"), null)
  assert.equal(get("#question").value, "")
})

test("Study resizes and hides panels and shows one view on small screens", async t => {
  const {get, open, window, dialog} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list" ?
      {entries:[{name:"x.py"}]} : {text:"pass",revision:"r"})
  }))
  let width = 1180
  Object.defineProperty(get(".layout"), "clientWidth", {get:() => width})
  open()
  await settled()
  const files = get("[data-resize=files]"), agents = get("[data-resize=agents]")
  const key = (handle, key) => handle.dispatchEvent(new window.KeyboardEvent("keydown", {key}))
  key(files, "ArrowRight")
  key(agents, "ArrowLeft")
  assert.equal(files.getAttribute("aria-valuenow"), "240")
  assert.equal(agents.getAttribute("aria-valuenow"), "292")
  key(files, "End")
  assert.equal(files.getAttribute("aria-valuenow"), "478")
  files.setPointerCapture = id => assert.equal(id, 7)
  files.onpointerdown({button:0, pointerId:7, clientX:500})
  files.onpointermove({pointerId:7, clientX:400})
  assert.equal(files.getAttribute("aria-valuenow"), "378")
  files.onlostpointercapture({pointerId:7})
  assert.equal(get(".layout").hasAttribute("data-sizing"), false)
  files.ondblclick()
  assert.equal(files.getAttribute("aria-valuenow"), "224")
  get("[data-toggle=files]").click()
  assert.equal(get("#files").hidden, true)
  assert.equal(files.hidden, true)
  dialog.close()
  width = 390
  open()
  await settled()
  assert.equal(get("#files").hidden, false)
  assert.equal(get("main").hidden, true)
  await get('[data-path="x.py"]').onclick()
  assert.equal(get("main").hidden, false)
  assert.equal(get("#files").hidden, true)
  get("[data-toggle=agents]").click()
  assert.equal(get("#agents").hidden, false)
  assert.equal(get("main").hidden, true)
  get("[data-toggle=files]").click()
  assert.equal(get("#agents").hidden, true)
  get('[data-path="x.py"]').click()
  assert.equal(get("main").hidden, false)
})

test("Study keeps small time offsets, skips gaps and preserves zero flux", async t => {
  const data = {headers:["JD", "flux", "name"], rows:[
    ["2450000", "0", "A"], ["2450000.25", "", "B"], ["2450000.5", "1e-2", "C"],
    ["2450000.75", "NaN", "D"], ["2450001", "3", "E"]
  ]}
  const {open, get} = workspace(t, undefined, "study", async (id, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list" ?
      {entries:[{name:"obs.csv", kind:"table"}]} : data)
  }))
  open()
  await settled()
  await get('[data-path="obs.csv"]').onclick()
  assert.match(get("#stats").textContent, /3 points · 2 rows skipped/)
  assert.equal(get("#x").options.length, 2)
  assert.match(get("#chart").textContent, /offset from 2450000/)
  assert.deepEqual([...get("#chart").querySelectorAll("text")].filter(node =>
    node.getAttribute("y") === "358").map(node => node.textContent), ["0", "0.25", "0.5", "0.75", "1"])
  get("#x").value = "1"
  get("#x").onchange()
  assert.equal(get("#chart path"), null)
})

test("Study shows FITS samples from the lower left and reads a notebook without a kernel", async t => {
  const scratch = mkdtempSync(join(tmpdir(), "aura-previews-"))
  t.after(() => rmSync(scratch, {recursive:true, force:true}))
  const project = join(scratch, "Star")
  execFileSync("python3", [join(root, "aura.py"), "demo", project], {stdio:"ignore"})
  const read = projectService(project, "owner", "auraStudy")
  let pending, image
  const {open, get, window, dialog} = workspace(t, undefined, "study",
    (...args) => (pending = read(...args)))
  window.HTMLCanvasElement.prototype.getContext = () => ({
    createImageData: (w, h) => ({data:new Uint8ClampedArray(w*h*4)}),
    putImageData: value => { image = value.data }
  })
  open()
  await pending
  await settled()
  const data = [...dialog.querySelectorAll("summary")].find(item => item.textContent === "data")
  data.parentElement.open = true
  await data.parentElement.ontoggle()
  await get('[data-path="data/stars.fits"]').onclick()
  assert.equal(get("#editor").hidden, true)
  assert.equal(get("#launch").hidden, true)
  assert.match(get("#preview details").textContent, /Simulated stars/)
  const canvas = get("#preview canvas")
  assert.equal(canvas.width, 96)
  assert.equal(image.length, 96 * 96 * 4)
  const at = (x,y) => image[((96-y)*96+x-1)*4]
  assert.ok(at(45,54) > at(67,34) && at(67,34) > at(1,1))
  canvas.getBoundingClientRect = () => ({left:0, top:0, width:96, height:96})
  canvas.onpointermove({clientX:44.5, clientY:42.5})
  assert.match(get("#preview small").textContent, /X 45 · Y 54 · 2500 ADU/)
  assert.equal(get("#use").hidden, false)
  get("#use").click()
  assert.equal(get("#input").value, "data/stars.fits")
  await get('[data-path="light-curve.ipynb"]').onclick()
  assert.equal(get("#use").hidden, true)
  assert.equal(get("#preview canvas"), null)
  assert.equal(dialog.querySelectorAll("#preview section").length, 3)
  assert.match(get("#preview .output").textContent, /Peak hours: \[1, 5, 9\]/)
  assert.equal(get("#save").hidden, true)
  await get('[data-path="question.md"]').onclick()
  assert.equal(get("#preview").textContent, "")
  assert.equal(get("#editor").hidden, false)
})

test("Study renders notebook cells as text and clears previews on a session change", async t => {
  const {open, get, select} = workspace(t, undefined, "study", async (id, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:"test.ipynb",kind:"text"}]}
      : {kind:"notebook",cells:[{type:"markdown",source:"<img src=x>",output:"<script>test()</script>"}]})
  }))
  open()
  await settled()
  await get('[data-path="test.ipynb"]').onclick()
  assert.equal(get("#preview img"), null)
  assert.equal(get("#preview script"), null)
  assert.equal(get("#preview textarea").value, "<img src=x>")
  select("beta")
  assert.equal(get("#preview").textContent, "")
})

test("Study runs cells in order, saves results, and restarts without stale variables", async t => {
  const scratch = mkdtempSync(join(tmpdir(), "aura-cells-"))
  t.after(() => rmSync(scratch, {recursive:true, force:true}))
  const project = join(scratch, "Star")
  execFileSync("python3", [join(root, "aura.py"), "demo", project], {stdio:"ignore"})
  const read = projectService(project, "owner", "auraStudy")
  const evaluate = projectService(project, "owner", "auraCell")
  await assert.rejects(projectService(project, "viewer", "auraCell")("alpha", "{}", new AbortController().signal), /forbidden/)
  let pending, calls = 0
  const {open, get, window, dialog} = workspace(t, undefined, "study",
    (...args) => (pending = read(...args)),
    undefined, (...args) => { calls++; return evaluate(...args) })
  open()
  await pending
  await settled()
  await get('[data-path="light-curve.ipynb"]').onclick()
  assert.equal(calls, 0)
  window.confirm = () => false
  await get("#all").onclick()
  assert.equal(calls, 0)
  window.confirm = () => true
  get("#code").click()
  const code = get("#cells section:last-child textarea")
  code.value = "sum(hours)"
  code.oninput()
  await get("#all").onclick()
  assert.match(get("#cells section:last-child .output")?.textContent ?? get("footer").textContent, /^15$/)
  assert.match(get("#kernel").textContent, /\[2\]/)
  assert.equal(get("#draft-request").disabled, true)
  assert.equal(get("#cells section:last-child .ink .call").textContent, "sum")
  await get('[data-path="question.md"]').onclick()
  get('[data-tab="light-curve.ipynb"] [role=tab]').click()
  assert.equal(get("#preview").inert, false)
  assert.equal(get("#cells section:last-child textarea"), code)
  await get("#cells section:last-child button").onclick()
  assert.equal(get("#cells section:last-child .output").textContent, "15")
  assert.match(get("#kernel").textContent, /\[3\]/)
  await get("#store").onclick()
  assert.equal(get("#store").disabled, true)
  const file = join(project, "light-curve.ipynb")
  const doc = JSON.parse(readFileSync(file, "utf8"))
  assert.equal(doc.cells.length, 4)
  assert.equal(doc.cells[3].execution_count, 3)
  assert.equal(get("#draft-request").disabled, false)
  assert.equal(doc.cells[3].outputs[0].data["text/plain"], "15")
  assert.ok(doc.cells[3].id)
  get("#restart").click()
  await get("#cells section:last-child button").onclick()
  assert.match(get("#cells section:last-child .output").textContent, /NameError/)
  code.value = "while True: pass"
  code.oninput()
  const task = get("#cells section:last-child button").onclick()
  assert.equal(get("#interrupt").hidden, false)
  get("#interrupt").click()
  await task
  assert.equal(get("#interrupt").hidden, true)
  assert.match(get("#kernel").textContent, /Fresh session/)
  code.value = "x = 42"
  code.oninput()
  await get("#cells section:last-child button").onclick()
  const before = calls
  get('[data-tab="question.md"] [role=tab]').click()
  assert.equal(calls, before)
  get('[aria-label="Close light-curve.ipynb"]').click()
  assert.equal(calls, before + 1)
  assert.equal(get("#path").textContent, "question.md")
  dialog.close()
})

test("notebook processes isolate two tabs, refuse unconfirmed code and stop on reset", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-tabs-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const evaluate = projectService(project, "owner", "auraCell")
  const a = crypto.randomUUID(), b = crypto.randomUUID()
  const send = async (tab, source, options = {}) => JSON.parse((await evaluate("alpha", JSON.stringify({
    tab, path:"demo.ipynb", action:"execute", language:"python", previous:0, confirmed:true, source, ...options
  }), new AbortController().signal)).value)
  t.after(() => Promise.all([a,b].map(tab => send(tab, "", {action:"reset"}))))
  assert.match((await send(a, "x = 9", {confirmed:false})).error, /Confirm/)
  assert.equal((await send(a, "x = 9")).count, 1)
  assert.match((await send(b, "x")).problem, /NameError/)
  assert.equal((await send(a, "x + 1", {previous:1})).value, "10")
  await send(a, "", {action:"reset"})
  assert.match((await send(a, "x", {previous:2})).error, /closed/)
})

test("Julia notebook reads one request at a time and keeps state after an error", async t => {
  const julia = execFileSync("python3", ["-c", "import aura; print(aura.julia_executable() or '')"],
    {cwd:root, encoding:"utf8", stdio:["ignore","pipe","inherit"]}).trim()
  if (!julia) return t.skip("Julia is not installed")
  const project = mkdtempSync(join(tmpdir(), "aura-julia-"))
  const evaluate = projectService(project, "owner", "auraCell")
  const tab = crypto.randomUUID()
  const send = async (source, previous, action = "execute") => JSON.parse((await evaluate("alpha", JSON.stringify({
    tab, path:"curve.ipynb", action, language:"julia", previous, confirmed:true, source
  }), AbortSignal.timeout(90000))).value)
  t.after(async () => {
    await send("", 0, "reset")
    rmSync(project, {recursive:true, force:true})
  })
  const first = await send("period = 4", 0)
  assert.equal(first.value, "4", first.error || first.problem)
  assert.equal((await send("readline()", 1)).value, '""')
  assert.match((await send('error("bad sample")', 2)).problem, /bad sample/)
  const last = await send("println(period); 3 * period", 3)
  assert.equal(last.stdout, "4\n")
  assert.equal(last.value, "12")
  assert.equal(last.count, 4)
})

test("New notebook saves a draft and Run all stops at an error", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-new-book-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const {open, get, dialog, window} = workspace(t, undefined, "study",
    projectService(project, "owner", "auraStudy"), undefined, projectService(project, "owner", "auraCell"))
  open()
  get("#new-book input").value = "observations"
  await get("#new-book form").onsubmit({preventDefault() {}})
  assert.equal(get("#path").textContent, "observations.ipynb")
  const code = get("#cells textarea")
  code.value = "1 / 0"
  code.oninput()
  get("#code").click()
  const next = get("#cells section:last-child textarea")
  next.value = "print('skip')"
  next.oninput()
  window.confirm = () => true
  await get("#all").onclick()
  assert.match(get("#cells .output").textContent, /ZeroDivisionError/)
  assert.equal(get("#cells section:last-child .output"), null)
  await get("#store").onclick()
  const saved = JSON.parse(readFileSync(join(project, "observations.ipynb"), "utf8"))
  assert.equal(saved.cells[0].outputs[0].output_type, "error")
  assert.equal(saved.cells[1].execution_count, null)
  get("#clear").click()
  await get("#store").onclick()
  const cleared = JSON.parse(readFileSync(join(project, "observations.ipynb"), "utf8"))
  assert.deepEqual(cleared.cells[0].outputs, [])
  assert.equal(cleared.cells[0].source, "1 / 0")
  dialog.close()
})

function projectPanel(panel) {
  const tools = panel.get("#tools")
  tools.showModal = () => { tools.open = true }
  tools.close = () => { tools.open = false }
  return tools
}

test("Study sets up the active folder, previews skills and opens the research question", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-tools-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const service = projectService(project, "owner", "auraStudy")
  const panel = workspace(t, undefined, "study", service)
  const {open, get} = panel
  const tools = projectPanel(panel)
  open()
  await get("#project").onclick()
  assert.equal(tools.open, true)
  assert.deepEqual(readdirSync(project), [])
  await get("#project-info button").onclick()
  assert.deepEqual(readdirSync(project), [".aura"])
  assert.equal(get("#skill-list").hidden, false)
  const find = name => get('[data-skill="' + name + '"]')
  const preview = async name => {
    const row = find(name)
    row.open = true
    await row.ontoggle()
    return row
  }
  const item = await preview("review-period")
  assert.match(item.querySelector("pre").textContent, /time unit/)
  assert.deepEqual(readdirSync(project), [".aura"])
  await item.querySelector("button").onclick()
  assert.equal(find("review-period").querySelector("small").textContent, "On")
  const enabled = await preview("review-period")
  let prompt
  panel.window.addEventListener("aura:draft-review", event => {
    prompt = event.detail.text
    event.detail.applied = true
  })
  enabled.querySelector("button:last-child").click()
  assert.match(prompt, /review-period\/SKILL\.md/)
  assert.equal(panel.dialog.open, false)
  open()
  await get("#project").onclick()
  await (await preview("review-period")).querySelector("button").onclick()
  assert.equal(find("review-period").querySelector("small").textContent, "Off")
  const form = get("#new-skill form")
  form.elements[0].value = "check-units"
  form.elements[1].value = "Check all units."
  form.elements[2].value = "Look for <img src=x> in notes."
  await form.onsubmit({preventDefault() {}})
  const custom = await preview("check-units")
  assert.match(custom.querySelector("pre").textContent, /<img src=x>/)
  assert.equal(custom.querySelector("img"), null)
  await get("#project-info button").onclick()
  assert.equal(tools.open, false)
  assert.ok(get('[data-path="question.md"]'))
  assert.equal(get("#path").textContent, "question.md")
  assert.match(get("#editor textarea").value, /Research question/)
})

test("Project settings ignore late replies and clear form text when switching sessions", async t => {
  const late = Promise.withResolvers()
  const panel = workspace(t, undefined, "study", async (session, payload) => {
    if (JSON.parse(payload).action === "list") return {ok:true, value:'{"entries":[]}'}
    if (session === "alpha") return late.promise
    return {ok:true, value:JSON.stringify({name:"Star B", ready:true, catalog:[], skills:[]})}
  })
  const {get, open, select} = panel
  const tools = projectPanel(panel)
  open()
  const old = get("#project").onclick()
  get("#new-skill textarea").value = "First session only"
  select("beta")
  assert.equal(tools.open, false)
  assert.equal(get("#new-skill textarea").value, "")
  await get("#project").onclick()
  late.resolve({ok:true, value:JSON.stringify({name:"Star A", ready:true, catalog:[], skills:[]})})
  await old
  assert.equal(get("#project-name").textContent, "Star B")
  assert.equal(tools.getAttribute("aria-busy"), "false")
})

test("Project opens the native plugin list and keeps the current Study tab", async t => {
  const panel = workspace(t, undefined, "study", async (_, payload) => {
    const data = {list:{entries:[{name:"note.md"}]}, open:{text:"note",revision:"r"},
      project:{name:"Star", ready:true, catalog:[], skills:[]}}
    return {ok:true,value:JSON.stringify(data[JSON.parse(payload).action])}
  })
  const {get, open, window, dialog} = panel
  projectPanel(panel)
  open()
  await settled()
  await get('[data-path="note.md"]').onclick()
  const editor = get("#editor textarea")
  await get("#project").onclick()
  get("#plugins").click()
  assert.match(get("#tools footer").textContent, /unavailable/)
  const listener = readFileSync(join(root, "ui/plugin-navigation.ts"), "utf8")
  const manager = readFileSync(join(app, "packages/client/ui-plugin-manager/src/client/index.ts"), "utf8")
  assert.ok(manager.includes(listener))
  let opened = 0
  const install = new window.Function(stripTypeScriptTypes("function* register(openList) {\n" + listener + "} ") + "return register")()
  const dispose = install(() => opened++).next().value
  get("#plugins").click()
  assert.equal(opened, 1)
  assert.equal(dialog.open, false)
  open()
  assert.equal(get("#editor textarea"), editor)
  dispose()
  window.dispatchEvent(new window.Event("aura:open-plugins"))
  assert.equal(opened, 1)
})

test("native skill discovery finds a nested study before the parent Git root", async t => {
  const fs = require("node:fs")
  const path = require("node:path")
  const repo = mkdtempSync(join(tmpdir(), "aura-skills-"))
  t.after(() => rmSync(repo, {recursive:true,force:true}))
  fs.mkdirSync(join(repo, ".git"))
  const cwd = join(repo, "star")
  execFileSync("python3", [join(root, "aura.py"), "new", cwd], {stdio:"ignore"})
  const source = readFileSync(join(app, "packages/skill/skill-filesystem/src/discover.ts"), "utf8")
  const scan = new Function("return " + stripTypeScriptTypes(
    source.slice(source.indexOf("export async function scanSkillRoots")).replace("export ", "")
  ))()
  const files = {
    resolve: displayPath => ({displayPath}),
    processPath: target => target.displayPath,
    listDir: ({displayPath}) => readdirSync(displayPath, {withFileTypes:true}).map(entry => ({
      name:entry.name, type:entry.isDirectory() ? "directory" : "file",
      target:{displayPath:join(displayPath, entry.name)}
    })),
    stat: ({displayPath}) => {
      const info = fs.statSync(displayPath, {throwIfNoEntry:false})
      if (info) return {type:info.isDirectory() ? "directory" : "file", size:info.size}
    },
    readText: target => readFileSync(target.displayPath, "utf8")
  }
  const discover = async () => (await scan({projectCwd:join(cwd,"src")}, {cwd,path,files})).roots[0]
  const local = await discover()
  assert.equal(local.path, join(cwd, ".dsh/skills"))
  assert.match(local.entries[0].content, /name: check-result/)
  const service = projectService(cwd, "owner", "auraStudy")
  const request = async (op, extra={}) => JSON.parse((await service("alpha", JSON.stringify({
    action:"project",path:"",op,name:"check-result",...extra
  }), new AbortController().signal)).value)
  const {revision} = await request("read")
  await request("toggle", {revision})
  assert.equal((await discover()).entries.length, 0)
  fs.renameSync(join(cwd, ".aura"), join(cwd, "backup"))
  assert.equal((await discover()).path, join(repo, ".dsh/skills"))
})

test("Go to file searches nested paths, supports the keyboard and drops old sessions", async t => {
  const late = Promise.withResolvers()
  let slow = false
  const {get, dialog, window, open, select} = workspace(t, undefined, "study", async (id, payload) => {
    const {action,path} = JSON.parse(payload)
    if (action === "files" && slow) return late.promise
    return {ok:true, value:JSON.stringify(action === "files" ?
      {paths:["data/sample.csv","src/fit.py","tests/fit.py","<img>.md"]} :
      action === "list" ? {entries:[], project:id} : {text:path,revision:"r"})}
  })
  const picker = get("#picker")
  picker.showModal = () => { picker.open = true }
  picker.close = () => { picker.open = false }
  const key = (el, key, options) => el.dispatchEvent(new window.KeyboardEvent("keydown", {
    key, bubbles:true, cancelable:true, ...options
  }))
  open()
  await settled()
  assert.equal(get("#project span").textContent, "alpha")
  assert.equal(key(dialog,"p",{ctrlKey:true}), false)
  await settled()
  assert.equal(picker.open, true)
  assert.equal(get("#results img"), null)
  const query = get("#picker input")
  query.value = "FIT"
  query.oninput()
  assert.equal(get("#results").childElementCount, 2)
  key(query,"ArrowDown")
  assert.equal(get("#results [aria-selected=true]").textContent, "tests/fit.py")
  key(query,"Enter")
  await settled()
  assert.equal(get("#path").textContent, "tests/fit.py")
  assert.equal(picker.open, false)
  assert.equal(key(dialog,"з",{ctrlKey:true,altKey:true,code:"KeyP"}), true)
  assert.equal(key(dialog,"з",{ctrlKey:true,code:"KeyP"}), false)
  assert.equal(picker.open, true)
  get("#cancel-picker").click()
  slow = true
  const previous = get("#quick").onclick()
  select("beta")
  late.resolve({ok:true,value:JSON.stringify({paths:["old.py"]})})
  await previous
  assert.equal(picker.open, false)
  assert.equal(get("#results").textContent, "")
  assert.equal(get("#project span").textContent, "beta")
})

test("Study navigates source, previews a selection and keeps Run behind confirmation", async t => {
  const source = "flux = [3, 4]\n\ndef fit():\n    return flux[0] + flux[0]\n"
  const {get, open, dialog, window} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list" ?
      {entries:[{name:"demo.py"}]} : {text:source,revision:"r"})
  }))
  open()
  await settled()
  await get('[data-path="demo.py"]').onclick()
  const editor = get("#editor textarea")
  assert.equal(get("#outline .def").textContent, "fit")
  get("#outline .def").click()
  assert.equal(editor.selectionStart, source.indexOf("def"))
  const key = (key, ctrlKey = false) => dialog.dispatchEvent(new window.KeyboardEvent("keydown",{key,ctrlKey,cancelable:true}))
  key("f", true)
  const query = get("#find-bar input")
  query.value = "flux[0]"
  query.oninput()
  assert.equal(get("#find-bar small").textContent,"1 / 2")
  assert.equal(get("#snippet").textContent,"flux[0]")
  get("#next-match").click()
  assert.equal(editor.selectionStart, source.lastIndexOf("flux[0]"))
  get("#prev-match").click()
  assert.equal(editor.selectionStart, source.indexOf("flux[0]"))
  key("Escape")
  assert.equal(dialog.open, true)
  assert.equal(get("#find-bar").hidden, true)
  get('[data-role="aura-code"]').click()
  assert.match(get("#request").textContent, /aura-code.*line 4/)
  get("#collapse").click()
  assert.equal(get("#run-body").hidden, true)
  key("F5")
  assert.equal(get("#run-body").hidden, false)
  assert.equal(get("#review-run").hidden, false)
  get("#cancel").click()
  assert.equal(get("#review-run").hidden, true)
  get("#theme").click()
  assert.equal(dialog.getRootNode().host.dataset.theme, "light")
  get("#chat").click()
  assert.equal(dialog.open, false)
  open()
  assert.equal(get("#editor textarea"), editor)
})

test("The chart inspector keeps original measurements while folding time", async t => {
  const data = {headers:["time","flux"],rows:[["1","11"],["2",""],["3","9"],["5","11"]]}
  const {get, open, window} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list" ?
      {entries:[{name:"night.csv"}]} : data)
  }))
  open()
  await settled()
  await get('[data-path="night.csv"]').onclick()
  get("#period").value = "4"
  get("#period").oninput()
  const chart = get("#plot > svg")
  for (let i=0; i<2; i++) chart.dispatchEvent(new window.KeyboardEvent("keydown",{key:"ArrowRight"}))
  assert.equal(get("#probe").textContent, "Row 3 · φ 0.5 · X 3 · Y 9")
  assert.equal(get("#chart circle").getAttribute("visibility"), "visible")
  chart.onpointerleave()
  assert.equal(get("#probe").textContent, "")
  get("#period").value = "-1"
  get("#period").oninput()
  assert.equal(chart.childElementCount, 0)
  assert.ok(get("#chart-head .ico path"))
})

test("the chat bar drafts questions and returns to a selection only in the active session", async t => {
  const {window, dialog, get, open, select} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list" ?
      {entries:[{name:"<file>.py"}]} : {text:"x = 1\ny = 2\nprivate = 3",revision:"r"})
  }))
  const client = join(app, "packages/client/ui-conversation")
  const modules = createRequire(join(client, "package.json"))
  const ts = createRequire(join(app, "package.json"))("typescript")
  const source = readFileSync(join(client, "src/client/skeleton/StudyBar.tsx"), "utf8")
  const {outputText} = ts.transpileModule(source, {
    fileName:"StudyBar.tsx",
    compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022}
  })
  const exports = {}
  new window.Function("require", "exports", outputText)(modules, exports)
  const React = modules("react")
  const {flushSync} = modules("react-dom")
  const mount = window.document.createElement("div")
  window.document.body.append(mount)
  const previous = {window:globalThis.window, document:globalThis.document}
  Object.assign(globalThis, {window, document:window.document})
  let bar
  t.after(async () => {
    bar?.unmount()
    await settled()
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  })
  bar = modules("react-dom/client").createRoot(mount)
  const render = (session, suggest=true) => flushSync(() => bar.render(
    React.createElement(exports.StudyBar, {key:session, session, suggest})
  ))
  render("alpha")
  const drafts = []
  window.addEventListener("aura:draft-review", event => {
    drafts.push(event.detail.text)
    assert.equal(event.detail.session, "alpha")
    event.detail.applied = true
  })
  for (const button of mount.querySelectorAll(".aura-starters button")) button.click()
  assert.equal(drafts.length, 3)
  assert.match(drafts[0], /two saved runs/)
  assert.match(drafts[1], /question.md/)
  assert.match(drafts[2], /citation keys/)
  render("alpha", false)
  assert.equal(mount.querySelector(".aura-starters"), null)
  open()
  await settled()
  await get("[data-path]").onclick()
  const editor = get("#editor textarea")
  editor.setSelectionRange(0, 11)
  editor.dispatchEvent(new window.Event("select"))
  get("#chat").click()
  await settled()
  assert.equal(dialog.open, false)
  assert.match(mount.textContent, /<file>.py, lines 1–2/)
  assert.equal(mount.querySelector("file"), null)
  assert.doesNotMatch(mount.textContent, /private|x = 1/)
  render("beta")
  assert.doesNotMatch(mount.textContent, /file>.py/)
  render("alpha")
  mount.querySelector("button").click()
  assert.equal(dialog.open, true)
  assert.equal(get("#editor textarea"), editor)
  assert.equal(editor.selectionEnd, 11)
  get("#chat").click()
  select("beta")
  await settled()
  assert.doesNotMatch(mount.textContent, /file>.py/)
  assert.equal(drafts.length, 3)
})

test("Study follows the host theme until the user picks a local override", async t => {
  const {window, dialog, get} = shell(t, "study")
  const host = dialog.getRootNode().host
  window.document.documentElement.dataset.dsThemeSource = "system"
  await settled()
  assert.equal(host.dataset.theme, "light")
  window.document.body.toggleAttribute("data-ds-dark-theme", true)
  await settled()
  assert.equal(host.dataset.theme, "dark")
  get("#theme").click()
  window.document.documentElement.dataset.dsThemeSource = "dark"
  await settled()
  assert.equal(host.dataset.theme, "light")
})
