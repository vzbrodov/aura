const assert = require("node:assert/strict")
const { execFileSync } = require("node:child_process")
const { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require("node:fs")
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
    assert.equal(plugin(role, "tool-fs-search")?.sampleOverCapGlobResults, false)
    const edit = role.id === "aura-code"
    assert.deepEqual(plugin(role, "tool-fs"), {write: edit, edit, applyPatch: edit})
    assert.deepEqual(plugin(role, "tool-web"),
      role.id === "aura-literature" ? {search: true, fetch: false} : undefined)
    assert.ok(role.plugins.every(row => row.name.endsWith("/dsh-" + row.id)))
    if (role.id === "aura-repro") assert.match(plugin(role, "persona").prefix, /count cells from 1/)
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
  class RemoteError extends Error {
    constructor(code, message, details) {
      super(message)
      this.code = code
      this.details = details
    }
  }
  const Service = new Function("runAuraProject", "RemoteError", code + "return Service")(runAuraProject, RemoteError)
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

test("all project services reject viewers with the AURA permission error", async () => {
  const signal = new AbortController().signal
  for (const method of ["auraPapers", "auraStudy", "auraRun", "auraCell"]) {
    const call = projectService("", "viewer", method)
    await assert.rejects(call("alpha", "{}", signal), {code: "aura/forbidden", details: {}})
  }
})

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
  let pending
  const runner = projectService(project, "owner", "auraRun")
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

test("Study restores cell order from a draft and runs and saves the reordered notebook", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-order-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const read = projectService(project, "owner", "auraStudy")
  let pending
  const {open, get, window, dialog} = workspace(t, undefined, "study",
    (...args) => (pending = read(...args)), undefined, projectService(project, "owner", "auraCell"))
  const cells = () => JSON.parse(readFileSync(join(project, "order.ipynb"), "utf8")).cells
  const actions = n => get("#cells section:nth-child(" + n + ") select")
  function choose(n, value) {
    const menu = actions(n)
    assert.equal(menu.disabled, false)
    menu.value = value
    menu.dispatchEvent(new window.Event("change"))
  }
  function edit(n, value) {
    const editor = get("#cells section:nth-child(" + n + ") textarea")
    editor.value = value
    editor.oninput()
  }
  open()
  get("#new-book input").value = "order"
  await get("#new-book form").onsubmit({preventDefault() {}})
  const initial = cells()[0]
  assert.equal(actions(1).querySelector('[value="up"]').disabled, true)
  edit(1, "x + 1")
  choose(1, "code-below")
  edit(2, "x = 41")
  choose(2, "up")
  choose(1, "markdown-above")
  edit(1, "# Check")
  assert.equal(actions(3).querySelector('[value="down"]').disabled, true)
  assert.deepEqual(cells(), [initial])
  dialog.close()
  open()
  await pending
  await settled()
  await get('[data-path="order.ipynb"]').onclick()
  assert.equal(get('[aria-label="code cell 2"]').value, "x = 41")
  window.confirm = () => false
  choose(1, "delete")
  assert.equal(get("#facts").textContent, "3 cells")
  window.confirm = () => true
  const running = get("#all").onclick()
  assert.equal(actions(1).disabled, true)
  await running
  assert.equal(get("#cells section:last-child .output").textContent, "42")
  const saving = get("#store").onclick()
  assert.equal(actions(1).disabled, true)
  await saving
  const saved = cells()
  assert.deepEqual(saved.map(c => c.source), ["# Check", "x = 41", "x + 1"])
  assert.equal(saved[2].id, initial.id)
  assert.equal(new Set(saved.map(c => c.id)).size, 3)
  choose(1, "delete")
  choose(1, "down")
  assert.equal(get("#cells section:first-child .output").textContent, "42")
  await get("#store").onclick()
  assert.deepEqual(cells(), [saved[2], saved[1]])
  choose(1, "delete")
  choose(1, "delete")
  assert.equal(get("#all").disabled, true)
  await get("#store").onclick()
  assert.deepEqual(cells(), [])
  get("#code").click()
  assert.equal(get("#all").disabled, false)
  dialog.close()
})

function captureCheckDownload(window, get) {
  let file, name
  window.URL.createObjectURL = blob => { file = blob; return "blob:check" }
  window.HTMLAnchorElement.prototype.click = function() { name = this.download }
  return async format => {
    file = name = undefined
    if (get("#check-formats").hidden) get("#export-check").click()
    const button = get("#check-formats " + (format === "html" ? "button" : "button:last-child"))
    await button.onclick()
    assert.ok(file, get("footer").textContent)
    assert.ok(name.endsWith("." + format))
    const reader = new window.FileReader()
    const text = new Promise(resolve => { reader.onload = () => resolve(reader.result) })
    reader.readAsText(file)
    return {name, text:await text}
  }
}

test("Check outputs isolates Python state, stops on error and leaves the notebook untouched", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-check-book-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const evaluate = projectService(project, "owner", "auraCell")
  const requests = []
  const {open, get, window, dialog} = workspace(t, undefined, "study",
    projectService(project, "owner", "auraStudy"), undefined, (...args) => {
      requests.push(JSON.parse(args[1]))
      return evaluate(...args)
    })
  open()
  get("#new-book input").value = "state"
  await get("#new-book form").onsubmit({preventDefault() {}})
  const first = get("#cells textarea")
  const check = get("#check-outputs")
  window.TextEncoder = TextEncoder
  Object.defineProperty(window.crypto, "subtle", {value:crypto.subtle})
  window.confirm = () => true
  first.value = "hidden = 40"
  first.oninput()
  await get("#all").onclick()
  const interactive = requests[0].tab
  first.value = "hidden + 2"
  first.oninput()
  get("#code").click()
  const second = get("#cells section:last-child textarea")
  second.value = "6 * 7"
  second.oninput()
  await get("#all").onclick()
  await get("#store").onclick()
  const path = join(project, "state.ipynb")
  const before = readFileSync(path, "utf8")
  window.confirm = () => false
  await check.onclick()
  assert.equal(requests.length, 3)
  window.confirm = () => true
  await check.onclick()
  assert.equal(requests.length, 5)
  assert.notEqual(requests[3].tab, interactive)
  assert.equal(requests[3].previous, 0)
  assert.equal(requests[4].action, "reset")
  assert.equal(requests[4].tab, requests[3].tab)
  assert.match(get("#output-check").textContent, /failed at cell 1.*1 not run/)
  assert.match(get('[data-comparison="failed"] pre').textContent, /NameError/)
  get("#review-check").click()
  assert.match(get("#request").textContent, /Cell 1 · failed/)
  assert.doesNotMatch(get("#request").textContent, /NameError/)
  get("#check-excerpts").click()
  assert.match(get("#request").textContent, /NameError/)
  const download = captureCheckDownload(window, get)
  const failed = JSON.parse((await download("json")).text)
  assert.equal(failed.status, "failed")
  assert.deepEqual(failed.cells.map(entry => entry.state), ["failed", "skipped"])
  assert.ok(failed.cells.every(entry => entry.sourceSha256 && !entry.outputSha256))
  assert.equal(failed.cells[0].excerpts, undefined)
  get("#check-formats input").click()
  assert.match((await download("json")).text, /NameError/)
  assert.equal(get("#cells .output").textContent, "42")
  assert.equal(get("#store").disabled, true)
  assert.match(get("#kernel").textContent, /\[3\]/)
  first.value = "while True: pass"
  first.oninput()
  assert.equal(get("#output-check").hidden, true)
  assert.equal(get("#check-context").hidden, true)
  assert.doesNotMatch(get("#request").textContent, /NameError|Cell 1 · failed/)
  const running = check.onclick()
  assert.equal(get("#interrupt").textContent, "Stop check")
  assert.equal(get("#all").disabled, true)
  get("#interrupt").click()
  await running
  assert.match(get("#output-check").textContent, /Check stopped.*1 without a response.*1 not run/)
  const stopped = JSON.parse((await download("json")).text)
  assert.equal(stopped.status, "stopped")
  assert.equal(stopped.unsaved, true)
  assert.equal(get("#check-formats input").checked, false)
  assert.deepEqual(stopped.cells.map(entry => entry.state), ["unconfirmed", "skipped"])
  assert.equal(get("#review-check"), null)
  assert.equal(get("#store").disabled, false)
  first.value = "hidden + 3"
  first.oninput()
  await get("#cells section button").onclick()
  assert.equal(get("#cells .output").textContent, "43")
  assert.equal(requests.at(-1).tab, interactive)
  assert.equal(requests.at(-1).previous, 3)
  assert.equal(readFileSync(path, "utf8"), before)
  dialog.close()
})

test("Output checks distinguish changed plots, missing and hidden outputs, and never grant trust", async t => {
  const cells = [
    {type:"code", source:"a", count:7, output:"42"},
    {type:"markdown", source:"Notes"},
    {type:"code", source:"b", count:2, output:"42", images:["YQ=="]},
    {type:"code", source:"c", count:null},
    {type:"code", source:"d", count:4, output:"[Rich output hidden]", hiddenOutput:true}
  ]
  const calls = []
  const {open, get, window, dialog} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:"plot.ipynb",kind:"text"}]} : {kind:"notebook", language:"python", cells})
  }), undefined, async (_, payload) => {
    const req = JSON.parse(payload)
    calls.push(req)
    const value = {a:"42", b:"42", c:"<script>untrusted</script>", d:"[Rich output hidden]"}[req.source]
    return {ok:true, value:JSON.stringify({count:req.previous+1, value, images:req.source === "b" ? ["Yg=="] : []})}
  })
  open()
  await settled()
  await get('[data-path="plot.ipynb"]').onclick()
  window.confirm = () => true
  await get("#check-outputs").onclick()
  assert.deepEqual(calls.slice(0,4).map(req => req.previous), [0,1,2,3])
  assert.equal(calls[4].action, "reset")
  assert.equal(get("#output-check button").textContent, "View cell 3")
  assert.deepEqual([...dialog.querySelectorAll("[data-comparison]")].map(el => el.dataset.comparison),
    ["same","changed","new","hidden"])
  assert.equal(get('[data-comparison="new"] pre').textContent, "<script>untrusted</script>")
  assert.equal(get("#cells script"), null)
  assert.match(get('[data-comparison="changed"] summary').textContent, /PNG changed/)
  get("#output-check button").click()
  assert.equal(get('[data-comparison="changed"] details').open, true)
  assert.equal(get("#store").disabled, true)
  window.confirm = () => false
  await get("#all").onclick()
  assert.equal(calls.length, 5)
  get('[aria-label="Dismiss output check"]').click()
  assert.equal(get("[data-comparison]"), null)
  assert.equal(get("#output-check").hidden, true)
  dialog.close()
})

test("Review check previews only this tab's findings and appends to chat on explicit request", async t => {
  const cells = [
    {type:"markdown", source:"Private note"},
    {type:"code", source:"private_code()", count:1, output:"head\nprivate value", images:["YQ=="]}
  ]
  const {open, get, window, dialog, select} = workspace(t, undefined, "study", async (_, payload) => {
    const {action, path} = JSON.parse(payload)
    const result = action === "list" ? {entries:[{name:"check.ipynb"},{name:"next.py"}]} :
      path === "next.py" ? {text:"pass", revision:"r"} : {kind:"notebook", language:"python", cells}
    return {ok:true, value:JSON.stringify(result)}
  }, undefined, async () => ({ok:true, value:JSON.stringify({
    count:1, value:"head\n<img src=x>fresh value", images:["Yg=="]
  })}))
  const drafts = []
  window.addEventListener("aura:draft-review", ({detail}) => {
    drafts.push({session:detail.session, text:detail.text})
    detail.applied = true
  })
  Object.defineProperty(get(".layout"), "clientWidth", {value:375})
  open()
  await settled()
  await get('[data-path="check.ipynb"]').onclick()
  get("#question").value = "What changed?"
  get("#question").oninput()
  window.confirm = () => true
  await get("#check-outputs").onclick()
  assert.equal(get("#agents").hidden, true)
  get("#review-check").click()
  assert.equal(get("#agents").hidden, false)
  assert.equal(get("#prompt").open, true)
  assert.equal(get("#role").value, "aura-repro")
  assert.equal(get("#check-excerpts").checked, false)
  const summary = get("#request").textContent
  assert.match(summary, /Fresh Python run · 1 changed/)
  assert.match(summary, /Cell 2 · text and PNG changed on output line 2/)
  assert.match(summary, /What changed\?$/)
  assert.doesNotMatch(summary, /private|fresh value|last two runs/i)
  get("#check-excerpts").click()
  const detailed = get("#request").textContent
  assert.match(detailed, /private value/)
  assert.match(detailed, /<img src=x>fresh value/)
  assert.doesNotMatch(detailed, /Private note|private_code|YQ==|Yg==/)
  assert.equal(get("#request img"), null)
  get('[data-role="aura-code"]').click()
  assert.doesNotMatch(get("#request").textContent, /fresh value/)
  get('[data-role="aura-repro"]').click()
  await get('[data-path="next.py"]').onclick()
  assert.equal(get("#check-context").hidden, true)
  assert.doesNotMatch(get("#request").textContent, /fresh value|check.ipynb/)
  get('[data-tab="check.ipynb"] [role=tab]').click()
  assert.equal(get("#request").textContent, detailed)
  get("#remove-check").click()
  assert.doesNotMatch(get("#request").textContent, /Fresh Python run|fresh value/)
  get("#review-check").click()
  assert.equal(get("#request").textContent, summary)
  assert.equal(drafts.length, 0)
  get("#draft-request").click()
  assert.deepEqual(drafts, [{session:"alpha", text:summary}])
  assert.equal(dialog.open, false)
  open()
  assert.equal(get("#check-context").hidden, false)
  assert.equal(get("main").hidden, false)
  get('[aria-label="Dismiss output check"]').click()
  assert.equal(get("#check-context").hidden, true)
  assert.doesNotMatch(get("#request").textContent, /Fresh Python run/)
  select("beta")
  await settled()
  assert.equal(get("#request").textContent, "")
})

test("Review check prioritizes failures and differences and bounds large reports", async t => {
  const cells = Array.from({length:14}, (_, i) => ({
    type:"code", source:String(i), count:i < 10 ? null : i, output:i < 10 ? "" : "old"
  }))
  const {open, get, window} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:"long.ipynb"}]} : {kind:"notebook", language:"julia", cells})
  }), undefined, async (_, payload) => {
    const {source, previous} = JSON.parse(payload)
    const result = source === "12" ? {problem:"x".repeat(5000) + "Failure"} : {value:"y".repeat(5000)}
    return {ok:true, value:JSON.stringify({...result, count:previous+1})}
  })
  open()
  await settled()
  await get('[data-path="long.ipynb"]').onclick()
  window.confirm = () => true
  await get("#check-outputs").onclick()
  get("#review-check").click()
  get("#check-excerpts").click()
  const prompt = get("#request").textContent
  assert.match(prompt, /Fresh Julia run.*1 not run\nCell 13 · failed/)
  assert.match(prompt, /Failure/)
  assert.match(prompt, /Cell 11 · text changed/)
  assert.equal(prompt.match(/^Cell /gm).length, 8)
  assert.match(prompt, /Additional findings omitted · 5/)
  assert.ok(prompt.length < 1600)
  get("#code").click()
  assert.equal(get("#draft-request").disabled, true)
  assert.equal(get("#check-context").hidden, true)
})

test("Notebook reports keep every code cell, escape project text and only export excerpts on request", async t => {
  const path = "star <img src=x>.ipynb"
  const cells = [
    {type:"markdown", source:"unpublished note"},
    {type:"code", source:"secret = 7", count:1, output:""},
    ...Array.from({length:10}, (_, i) => ({
      type:"code", source:"secret + " + i, count:i+2, output:"head\nold value", images:["YWJjZA=="]
    }))
  ]
  let calls = 0
  const {open, get, window} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:path}]} : {kind:"notebook", language:"python", cells})
  }), undefined, async (_, payload) => {
    const {previous} = JSON.parse(payload)
    calls++
    return {ok:true, value:JSON.stringify({count:previous+1,
      value:previous ? "head\n</pre><script>bad()</script>new value" : "", images:[]})}
  })
  window.TextEncoder = TextEncoder
  Object.defineProperty(window.crypto, "subtle", {value:crypto.subtle})
  open()
  await settled()
  await get("[data-path]").onclick()
  window.confirm = () => true
  const download = captureCheckDownload(window, get)
  const running = get("#check-outputs").onclick()
  assert.equal(get("#export-check"), null)
  await running
  const before = calls
  const {text, name} = await download("json")
  assert.doesNotMatch(name, /[< >:]/)
  const report = JSON.parse(text)
  assert.equal(report.schema, "aura.notebook-check.v1")
  assert.equal(report.notebook, path)
  assert.equal(report.status, "completed")
  assert.equal(report.unsaved, false)
  assert.equal(report.counts.changed, 10)
  assert.equal(report.cells.length, 11)
  assert.equal(report.cells[0].cell, 2)
  assert.equal(report.cells[0].state, "same")
  assert.equal(report.cells[10].cell, 12)
  assert.equal(report.cells[10].firstChangedLine, 2)
  assert.equal(report.cells[10].pngChanged, true)
  const code = JSON.stringify(["Python", cells.slice(1).map(cell => cell.source)])
  assert.equal(report.codeSha256, require("node:crypto").createHash("sha256").update(code).digest("hex"))
  assert.doesNotMatch(text, /secret|unpublished|old value|new value|YWJjZA==/)
  assert.doesNotMatch((await download("html")).text, /old value|new value/)
  get("#check-formats input").click()
  const detailed = JSON.parse((await download("json")).text)
  assert.equal(detailed.cells[10].excerpts.previous, "head\nold value")
  assert.equal(detailed.started, report.started)
  assert.equal(detailed.finished, report.finished)
  const html = (await download("html")).text
  const doc = new window.DOMParser().parseFromString(html, "text/html")
  assert.equal(doc.querySelector("script,img"), null)
  assert.equal(doc.querySelector("h1").textContent, path)
  assert.equal(doc.querySelectorAll("tbody tr").length, 11)
  assert.match(doc.body.textContent, /<script>bad\(\)<\/script>new value/)
  assert.doesNotMatch(html, /secret|unpublished|YWJjZA==/)
  assert.equal(calls, before)
  assert.equal(get("#store").disabled, true)
  get("#code").click()
  assert.equal(get("#export-check"), null)
})

test("Notebook reports distinguish a disconnected interpreter from a failed cell", async t => {
  const cells = ["a", "b", "c"].map(source => ({type:"code", source}))
  const {open, get, window} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:"x.ipynb"}]} : {kind:"notebook", language:"julia", cells})
  }), undefined, async (_, payload) => ({ok:true, value:JSON.stringify(
    JSON.parse(payload).previous ? {error:"Private host error"} : {count:1, value:"7"})}))
  open()
  await settled()
  await get('[data-path="x.ipynb"]').onclick()
  window.confirm = () => true
  await get("#check-outputs").onclick()
  const download = captureCheckDownload(window, get)
  const {text} = await download("json")
  const report = JSON.parse(text)
  assert.equal(report.status, "interrupted")
  assert.equal(report.codeSha256, null)
  assert.ok(report.cells.every(cell => cell.sourceSha256 === null))
  assert.deepEqual(report.cells.map(cell => cell.state), ["new", "unconfirmed", "skipped"])
  assert.doesNotMatch(text, /Private host error/)
  assert.equal(get("#review-check"), null)
})

function loadSavedCheck(get, report, file) {
  const input = get('#output-check input[type="file"]')
  Object.defineProperty(input, "files", {configurable:true, value:[file || {
    size:1024, text:async () => JSON.stringify(report)
  }]})
  return input.onchange()
}

test("Checks track one selected data file and distinguish changes within and between runs", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-input-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const file = join(project, "flux.csv")
  const original = "hour,flux\n1,11\n2,9\n"
  writeFileSync(file, original)
  writeFileSync(join(project, "other.csv"), original)
  const service = projectService(project, "owner", "auraStudy")
  const evaluate = projectService(project, "owner", "auraCell")
  let pending, runs = 0
  const {open, get, window, dialog} = workspace(t, undefined, "study",
    (...args) => (pending = service(...args)), undefined, (...args) => {
      if (JSON.parse(args[1]).action === "execute") runs++
      return evaluate(...args)
    })
  window.confirm = () => true
  open()
  await pending
  await settled()
  await get('[data-path="flux.csv"]').onclick()
  get("#use").click()
  get("#new-book input").value = "light"
  await get("#new-book form").onsubmit({preventDefault() {}})
  const track = get("#check-input input")
  assert.equal(track.checked, false)
  assert.equal(get("#check-input code").textContent, "flux.csv")
  const code = get("#cells textarea")
  code.value = 'from pathlib import Path\nPath("flux.csv").read_text()'
  code.oninput()
  const download = captureCheckDownload(window, get)
  const check = async () => {
    await get("#check-outputs").onclick()
    return JSON.parse((await download("json")).text)
  }
  const legacy = await check()
  assert.equal(legacy.input, undefined)
  track.click()
  const first = await check()
  const hash = require("node:crypto").createHash("sha256").update(original).digest("hex")
  assert.deepEqual(first.input, {path:"flux.csv", beforeSha256:hash, afterSha256:hash})
  const html = (await download("html")).text
  assert.ok(html.includes(hash) && html.includes("flux.csv"))
  assert.doesNotMatch(html + JSON.stringify(first), /hour,flux/)
  get("#review-check").click()
  assert.match(get("#request").textContent, /Tracked input "flux.csv"/)
  await get('[data-path="other.csv"]').onclick()
  get("#use").click()
  get('[data-tab="light.ipynb"] [role=tab]').click()
  assert.equal(track.checked, false)
  assert.equal(get("#check-input code").textContent, "other.csv")
  assert.match(get(".tracked-input").textContent, /^flux\.csv/)
  get('[data-tab="flux.csv"] [role=tab]').click()
  get("#use").click()
  get('[data-tab="light.ipynb"] [role=tab]').click()
  assert.equal(track.checked, true)
  const compare = async (saved, pattern) => {
    await loadSavedCheck(get, saved)
    assert.match(get("#check-comparison").textContent, pattern)
  }
  await compare(legacy, /No input tracked in saved check/)
  await compare(first, /Same input across checks/)
  await compare({...first, input:{...first.input, path:"other.csv"}}, /Different input paths/)
  writeFileSync(file, original.replace("11","10"))
  const second = await check()
  assert.notEqual(first.input.beforeSha256, second.input.beforeSha256)
  await compare(first, /Input changed between checks/)
  code.value = 'from pathlib import Path\nPath("flux.csv").write_text("changed")'
  code.oninput()
  const changed = await check()
  assert.notEqual(changed.input.beforeSha256, changed.input.afterSha256)
  assert.match(get(".tracked-input").textContent, /Input changed during check/)
  await compare(second, /inconclusive/)
  code.value = 'from pathlib import Path\nPath("flux.csv").unlink()'
  code.oninput()
  const missing = await check()
  assert.equal(missing.input.afterSha256, null)
  assert.equal(missing.status, "completed")
  await compare(missing, /inconclusive/)
  const before = runs
  await get("#check-outputs").onclick()
  assert.equal(runs, before)
  assert.match(get("footer").textContent, /Check not started/)
  track.click()
  code.value = "42"
  code.oninput()
  assert.equal((await check()).input, undefined)
  await compare(first, /No input tracked in current check/)
  dialog.close()
})

test("Notebook checks match multiple inputs by path and keep partial results when a file disappears", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-inputs-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  writeFileSync(join(project, "flux.csv"), "12")
  writeFileSync(join(project, "gain.tsv"), "3")
  writeFileSync(join(project, "ignore.py"), "pass")
  const evaluate = projectService(project, "owner", "auraCell")
  const service = projectService(project, "owner", "auraStudy")
  const reads = []
  let executions = 0
  const {open, get, window, dialog} = workspace(t, undefined, "study", (...args) => {
    const {action, path} = JSON.parse(args[1])
    if (action === "fingerprint") reads.push(path)
    return service(...args)
  }, undefined, (...args) => {
    if (JSON.parse(args[1]).action === "execute") executions++
    return evaluate(...args)
  })
  window.TextEncoder = TextEncoder
  Object.defineProperty(window.crypto, "subtle", {value:crypto.subtle})
  window.confirm = () => true
  open()
  const create = async name => {
    get("#new-book input").value = name
    await get("#new-book form").onsubmit({preventDefault() {}})
  }
  await create("product")
  const pick = get("#choose-inputs")
  await pick.onclick()
  const choice = path => get('#input-options input[value="' + path + '"]')
  assert.equal(choice("ignore.py"), null)
  choice("flux.csv").click()
  const filter = get("#input-filter")
  filter.value = "GAIN"
  filter.oninput()
  assert.equal(choice("flux.csv"), null)
  choice("gain.tsv").click()
  get("#inputs-done").click()
  assert.match(pick.textContent, /2/)
  await create("separate")
  await get("#choose-inputs").onclick()
  assert.equal(get("#input-options input:checked"), null)
  get('[data-tab="product.ipynb"] [role=tab]').click()
  const code = get("#cells textarea")
  code.value = 'from pathlib import Path\nint(Path("flux.csv").read_text()) * int(Path("gain.tsv").read_text())'
  code.oninput()
  const download = captureCheckDownload(window, get)
  const check = async () => {
    await get("#check-outputs").onclick()
    return JSON.parse((await download("json")).text)
  }
  window.confirm = message => { assert.match(message, /flux\.csv\ngain\.tsv/); return false }
  await get("#check-outputs").onclick()
  assert.deepEqual(reads, [])
  window.confirm = () => true
  const first = await check()
  assert.deepEqual(reads, ["flux.csv", "gain.tsv", "flux.csv", "gain.tsv"])
  assert.equal(first.input, undefined)
  assert.deepEqual(first.inputs.map(item => item.path), ["flux.csv", "gain.tsv"])
  const html = (await download("html")).text
  for (const item of first.inputs) assert.ok(html.includes(item.path) && html.includes(item.beforeSha256))
  get("#review-check").click()
  assert.match(get("#request").textContent, /Tracked input "flux.csv".*\nTracked input "gain.tsv"/)
  writeFileSync(join(project, "flux.csv"), "13")
  const second = await check()
  assert.notEqual(second.cells[0].outputSha256, first.cells[0].outputSha256)
  await loadSavedCheck(get, {...first, inputs:first.inputs.toReversed()})
  const rows = [...get(".input-diff").children]
  assert.deepEqual(rows.map(row => row.textContent), ["flux.csvChanged", "gain.tsvSame"])
  get(".check-stats input").click()
  assert.deepEqual(rows.map(row => row.hidden), [false, true])
  await loadSavedCheck(get, {...first, inputs:undefined, input:first.inputs[0]})
  assert.match(get(".input-diff").textContent, /gain.tsvCurrent check only/)
  const extra = {...first.inputs[0], path:"<img src=x>.fits"}
  await loadSavedCheck(get, {...first, inputs:[extra, ...first.inputs]})
  assert.match(get(".input-diff").textContent, /<img src=x>.fitsSaved check only/)
  assert.equal(get(".input-diff img"), null)
  assert.equal(reads.length, 8)
  for (const patch of [{inputs:[]}, {input:first.inputs[0]}, {inputs:[extra, extra]},
    {inputs:Array.from({length:17}, (_, i) => ({...extra, path:i+".csv"}))}]) {
    await loadSavedCheck(get, {...first, ...patch})
    assert.ok(get("#check-comparison [role=alert]"))
  }
  code.value = 'from pathlib import Path\nPath("flux.csv").unlink()'
  code.oninput()
  const missing = await check()
  assert.equal(missing.inputs[0].afterSha256, null)
  assert.match(pick.textContent, /1 unavailable/)
  assert.equal(missing.inputs[1].afterSha256, first.inputs[1].beforeSha256)
  assert.ok(get(".tracked-group").open)
  await loadSavedCheck(get, second)
  assert.match(get(".input-diff").textContent, /flux.csvCurrent check · Final input hash unavailable.*gain.tsvSame/)
  await get("#check-outputs").onclick()
  assert.equal(executions, 3)
  assert.match(get("footer").textContent, /Check not started.*flux.csv/)
  await pick.onclick()
  assert.ok(choice("flux.csv").checked)
  get("#clear-inputs").click()
  assert.equal(get("#input-options input:checked"), null)
  assert.equal(choice("flux.csv"), null)
  get("#inputs-done").click()
  assert.equal(JSON.parse((await download("json")).text).inputs.length, 2)
  dialog.close()
})

test("Remembering inputs is an explicit notebook edit and reopening never reads data or runs code", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-remember-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const file = join(project, "saved.ipynb")
  const data = join(project, "flux.csv")
  writeFileSync(data, "hour,flux\n1,11\n")
  writeFileSync(join(project, "offset.tsv"), "123")
  const service = projectService(project, "owner", "auraStudy")
  const actions = []
  let pending
  const {open, get, window, dialog} = workspace(t, undefined, "study", (...args) => {
    actions.push(JSON.parse(args[1]).action)
    return pending = service(...args)
  }, undefined, () => assert.fail("Unexpected notebook execution"))
  open()
  await pending
  await settled()
  get("#new-book input").value = "saved"
  await get("#new-book form").onsubmit({preventDefault() {}})
  const pick = () => get("#choose-inputs").onclick()
  const original = readFileSync(file, "utf8")
  await pick()
  get('#input-options input[value="flux.csv"]').click()
  assert.equal(get("#store").disabled, true)
  const remember = get("#remember-inputs")
  remember.click()
  assert.match(get("#input-privacy").textContent, /Anyone with the notebook/)
  assert.equal(get("#store").disabled, false)
  assert.ok(get('[data-tab="saved.ipynb"][data-edited]'))
  remember.click()
  assert.equal(get("#store").disabled, true)
  assert.equal(get('[data-tab="saved.ipynb"][data-edited]'), null)
  remember.click()
  get('#input-options input[value="offset.tsv"]').click()
  get("#inputs-done").click()
  assert.equal(readFileSync(file, "utf8"), original)
  await get("#store").onclick()
  const saved = JSON.parse(readFileSync(file, "utf8"))
  assert.deepEqual(saved.metadata.aura, {check_inputs:["flux.csv", "offset.tsv"]})
  assert.deepEqual(saved.cells, JSON.parse(original).cells)
  const reopen = async () => {
    get('[aria-label="Close saved.ipynb"]').click()
    await get('[data-path="saved.ipynb"]').onclick()
  }
  rmSync(data)
  await reopen()
  assert.match(get("#choose-inputs").textContent, /2 · 1 unavailable/)
  assert.equal(get("#store").disabled, true)
  await pick()
  assert.ok(get("#remember-inputs").checked)
  const missing = get('#input-options input[value="flux.csv"]')
  assert.ok(missing.checked)
  assert.match(missing.parentElement.textContent, /Unavailable/)
  missing.click()
  assert.equal(get("#store").disabled, false)
  assert.doesNotMatch(get("#choose-inputs").textContent, /unavailable/)
  missing.click()
  assert.equal(get("#store").disabled, true)
  missing.click()
  await get("#store").onclick()
  await reopen()
  assert.match(get("#choose-inputs").textContent, /1 · Saved/)
  window.confirm = message => {
    assert.match(message, /offset.tsv/)
    assert.doesNotMatch(message, /flux.csv/)
    return false
  }
  await get("#check-outputs").onclick()
  assert.ok(!actions.includes("fingerprint"))
  await pick()
  get("#remember-inputs").click()
  assert.match(get("#input-privacy").textContent, /remove the stored paths/)
  await get("#store").onclick()
  assert.equal(JSON.parse(readFileSync(file, "utf8")).metadata.aura, undefined)
  assert.match(get("#choose-inputs").textContent, /1/)
  await reopen()
  assert.equal(get("#choose-inputs").textContent, "Check inputs")
  dialog.close()
})

test("Invalid notebook input metadata cannot be enabled by ordinary cell edits", async t => {
  const saved = []
  const {open, get} = workspace(t, undefined, "study", async (_, payload) => {
    const request = JSON.parse(payload)
    if (request.action === "save") saved.push(request)
    return {ok:true, value:JSON.stringify(request.action === "list" ? {entries:[{name:"bad.ipynb"}]} :
      request.action === "files" ? {paths:["data.csv"]} :
      {kind:"notebook", inputSettingsError:true, language:"python", cells:[{type:"code", source:"1"}]})}
  })
  open()
  await settled()
  await get('[data-path="bad.ipynb"]').onclick()
  assert.match(get("#choose-inputs").textContent, /Invalid list/)
  await get("#choose-inputs").onclick()
  get("#input-options input").click()
  assert.ok(get("#remember-inputs").disabled)
  assert.match(get("#input-privacy").textContent, /ignored/)
  get("#cells textarea").value = "2"
  get("#cells textarea").oninput()
  await get("#store").onclick()
  assert.equal(saved.length, 1)
  assert.equal("checkInputs" in saved[0], false)
})

test("Check input picker enforces its limit and ignores an earlier file list after reopening", async t => {
  let release, calls = 0
  const paths = Array.from({length:17}, (_, i) => "data/" + i + ".fits")
  const {open, get, window} = workspace(t, undefined, "study", async (_, payload) => {
    const {action} = JSON.parse(payload)
    if (action === "files" && !calls++) await new Promise(resolve => {release = resolve})
    return {ok:true, value:JSON.stringify(action === "list" ? {entries:[{name:"test.ipynb"}]} :
      action === "files" ? {paths} : {kind:"notebook", language:"python", cells:[]})}
  })
  open()
  await settled()
  await get('[data-path="test.ipynb"]').onclick()
  const pending = get("#choose-inputs").onclick()
  get("#input-filter").dispatchEvent(new window.KeyboardEvent("keydown", {key:"Escape", bubbles:true}))
  assert.equal(get("#input-picker").hidden, true)
  await get("#choose-inputs").onclick()
  const boxes = [...get("#input-options").querySelectorAll("input")]
  for (const box of boxes) box.click()
  assert.ok(boxes[16].disabled)
  assert.equal(boxes.filter(box => box.checked).length, 16)
  boxes[0].click()
  assert.equal(boxes[16].disabled, false)
  release()
  await pending
  assert.equal(get("#input-options input"), boxes[0])
})

test("Stopping during an input read never starts a cell or invalidates completed results", async t => {
  let reads = 0, release, runs = 0
  const {open, get, window} = workspace(t, undefined, "study", async (_, payload) => {
    const {action} = JSON.parse(payload)
    if (action === "fingerprint" && ++reads !== 2) await new Promise(resolve => { release = resolve })
    return {ok:true, value:JSON.stringify(action === "list" ? {entries:[{name:"test.ipynb"}]} :
      action === "fingerprint" ? {sha256:"a".repeat(64)} :
      {kind:"notebook", language:"python", cells:[{type:"code", source:"42"}]})}
  }, undefined, async (_, payload) => {
    if (JSON.parse(payload).action === "execute") runs++
    return {ok:true, value:JSON.stringify({count:1, value:"42", images:[]})}
  })
  window.confirm = () => true
  open()
  await settled()
  get("#input").value = "data.csv"
  await get('[data-path="test.ipynb"]').onclick()
  get("#check-input input").click()
  const stop = async () => {
    const pending = get("#check-outputs").onclick()
    await settled()
    get("#interrupt").click()
    release()
    await pending
  }
  await stop()
  assert.equal(runs, 0)
  assert.equal(get("#output-check").hidden, true)
  await stop()
  assert.equal(runs, 1)
  const download = captureCheckDownload(window, get)
  const report = JSON.parse((await download("json")).text)
  assert.equal(report.status, "completed")
  assert.equal(report.input.afterSha256, null)
  await loadSavedCheck(get, report)
  assert.ok(get("#check-comparison table"))
})

test("Compare pairs moved Python cells and distinguishes fresh results from notebook statuses", async t => {
  const project = mkdtempSync(join(tmpdir(), "aura-pair-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const evaluate = projectService(project, "owner", "auraCell")
  let calls = 0
  const {open, get, window, dialog} = workspace(t, undefined, "study",
    projectService(project, "owner", "auraStudy"), undefined, (...args) => { calls++; return evaluate(...args) })
  window.TextEncoder = TextEncoder
  Object.defineProperty(window.crypto, "subtle", {value:crypto.subtle})
  window.confirm = () => true
  open()
  get("#new-book input").value = "repeat"
  await get("#new-book form").onsubmit({preventDefault() {}})
  const first = get("#cells textarea")
  first.value = "40 + 2"
  first.oninput()
  get("#code").click()
  const second = get("#cells section:last-child textarea")
  second.value = "100"
  second.oninput()
  await get("#store").onclick()
  await get("#check-outputs").onclick()
  const download = captureCheckDownload(window, get)
  const saved = JSON.parse((await download("json")).text)
  assert.equal(saved.cells[0].state, "new")
  assert.equal(saved.cells[0].sourceSha256, require("node:crypto").createHash("sha256")
    .update(JSON.stringify("40 + 2")).digest("hex"))
  assert.equal(saved.cells[0].outputSha256, require("node:crypto").createHash("sha256")
    .update(JSON.stringify(["42", []])).digest("hex"))
  assert.ok(saved.cells.every(entry => entry.cellKey))
  first.value = "6 * 7"
  first.oninput()
  await get("#check-outputs").onclick()
  await loadSavedCheck(get, saved)
  assert.match(get(".check-stats").textContent, /0 status changes.*1 edited cell.*0 of 2 fresh outputs differ/)
  get(".check-stats input").click()
  const filtered = get("#check-comparison tbody").querySelectorAll("tr:not([hidden])")
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].querySelector("[data-change=edited]").textContent, "Edited")
  assert.equal(filtered[0].lastElementChild.textContent, "Same")
  first.value = "40 + 2"
  first.oninput()
  await get("#all").onclick()
  get("#restart").click()
  const move = get("#cells section:first-child select")
  move.value = "down"
  move.onchange()
  await get("#check-outputs").onclick()
  await loadSavedCheck(get, saved)
  assert.match(get("#check-comparison").textContent, /Code cells reordered.*Paired by cell ID/)
  second.value = "101"
  second.oninput()
  await get("#check-outputs").onclick()
  const before = calls
  await loadSavedCheck(get, saved)
  let panel = get("#check-comparison")
  assert.match(panel.textContent, /Code changed.*Paired by cell ID/)
  assert.match(panel.textContent, /1 status change.*1 of 2 fresh outputs differ/)
  const rows = [...panel.querySelectorAll("tbody tr")]
  assert.deepEqual(rows.map(row => [...row.cells].map(cell => cell.textContent)), [
    ["2 → 1", "No baseline", "No baseline", "Edited", "Different"],
    ["1 → 2", "No baseline", "Matched", "Same", "Same"]
  ])
  rows[1].querySelector("button").click()
  assert.equal(dialog.getRootNode().activeElement, first)
  assert.equal(calls, before)
  assert.equal(get("#store").disabled, false)
  get('[aria-label="Remove comparison"]').click()
  assert.equal(panel.hidden, true)
  assert.ok(get("#export-check"))
  get("#code").click()
  await get("#check-outputs").onclick()
  await loadSavedCheck(get, saved)
  panel = get("#check-comparison")
  assert.match(panel.textContent, /Paired by cell ID.*1 unpaired/)
  assert.equal(panel.querySelectorAll("tbody tr").length, 3)
  const newer = JSON.parse((await download("json")).text)
  newer.cells[1].outputSha256 = "0".repeat(64)
  await loadSavedCheck(get, newer)
  assert.match(panel.textContent, /Paired by code order/)
  panel.querySelector(".check-stats input").click()
  const visible = [...panel.querySelectorAll("tbody tr:not([hidden])")]
  assert.equal(visible.length, 1)
  assert.match(visible[0].textContent, /Different/)
  dialog.close()
})

test("Compare uses unique code for missing IDs without reusing or overriding identified cells", async t => {
  const key = "a".repeat(64)
  const cells = ["α = 2", "3", "3", "4"].map(source => ({type:"code", source}))
  cells[3].cellKey = key
  const {open, get, window} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:"test.ipynb"}]} : {kind:"notebook", language:"julia", cells})
  }), undefined, async (_, payload) => {
    const {previous, source} = JSON.parse(payload)
    return {ok:true, value:JSON.stringify({count:previous+1, value:source, images:[]})}
  })
  window.TextEncoder = TextEncoder
  Object.defineProperty(window.crypto, "subtle", {value:crypto.subtle})
  window.confirm = () => true
  open()
  await settled()
  await get('[data-path="test.ipynb"]').onclick()
  await get("#check-outputs").onclick()
  const download = captureCheckDownload(window, get)
  const saved = JSON.parse((await download("json")).text)
  const move = get("#cells section:first-child select")
  move.value = "down"
  move.onchange()
  await get("#check-outputs").onclick()
  await loadSavedCheck(get, saved)
  const rows = () => [...get("#check-comparison tbody").rows].map(row => [...row.cells].map(cell => cell.textContent))
  assert.match(get("#check-comparison").textContent, /Paired by cell ID or unique code.*4 unpaired/)
  assert.deepEqual(rows().map(row => row[0]), ["1", "1 → 2", "3", "4", "2", "3"])
  assert.deepEqual(rows().map(row => row.at(-1)), ["—", "Same", "—", "Same", "—", "—"])
  // The current unkeyed cell has the former source of a still-present keyed cell.
  const moved = get("#cells section:nth-child(2) textarea")
  moved.value = "4"
  moved.oninput()
  const last = get("#cells section:last-child textarea")
  last.value = "5"
  last.oninput()
  await get("#check-outputs").onclick()
  await loadSavedCheck(get, saved)
  assert.deepEqual(rows().map(row => row.at(-1)), ["—", "—", "—", "Different", "—", "—", "—"])
  delete saved.cells[3].cellKey
  await loadSavedCheck(get, saved)
  assert.match(get("#check-comparison").textContent, /Paired by unique code/)
  assert.deepEqual(rows()[1], ["4 → 2", "No baseline", "No baseline", "Same", "Same"])
})

test("Compare accepts legacy reports, checks counts and ignores stale or unrelated files", async t => {
  const cells = [{type:"markdown", source:"Notes"}, {type:"code", source:"42", output:"42", count:1}]
  const {open, get, window} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:"test.ipynb"}]} : {kind:"notebook", language:"python", cells})
  }), undefined, async () => ({ok:true, value:JSON.stringify({count:1, value:"42", images:[]})}))
  window.TextEncoder = TextEncoder
  Object.defineProperty(window.crypto, "subtle", {value:crypto.subtle})
  window.confirm = () => true
  open()
  await settled()
  await get('[data-path="test.ipynb"]').onclick()
  await get("#check-outputs").onclick()
  const download = captureCheckDownload(window, get)
  const saved = JSON.parse((await download("json")).text)
  const panel = get("#check-comparison")
  saved.cells = [{cell:1, state:"same", excerpts:{fresh:"<script>private</script>"}}]
  await loadSavedCheck(get, saved)
  assert.match(panel.textContent, /Same code.*Paired by code order.*1 → 2/)
  assert.match(panel.textContent, /No paired output hashes/)
  assert.doesNotMatch(panel.textContent, /private/)
  await loadSavedCheck(get, {...saved, codeSha256:null})
  assert.match(panel.textContent, /Code hash unavailable.*By cell number only.*2 unpaired/)
  for (const patch of [{schema:"bad"}, {language:"julia"}, {notebook:"other.ipynb"},
    {input:{path:"../data.csv", beforeSha256:"a".repeat(64), afterSha256:null}},
    {input:{path:"data.csv", beforeSha256:"a".repeat(64), afterSha256:"invalid"}},
    {started:"unknown"}, {counts:{}}, {cells:[{cell:2,state:"__proto__"}]},
    {cells:[{cell:2,state:"same", sourceSha256:"invalid"}]},
    {cells:[{cell:2,state:"same", outputSha256:"invalid"}]}, {status:"failed"},
    {cells:[{cell:2,state:"same"},{cell:2,state:"same"}], counts:{...saved.counts,same:2}}]) {
    await loadSavedCheck(get, {...saved, ...patch})
    assert.ok(panel.querySelector("[role=alert]"))
    assert.equal(panel.querySelector("table"), null)
  }
  await loadSavedCheck(get, null, {size:5*1024*1024, text:() => assert.fail("Oversize report read")})
  assert.match(panel.textContent, /4 MiB/)
  let resolve
  const slow = () => loadSavedCheck(get, null, {size:100, text:() => new Promise(done => {resolve = done})})
  const reading = slow()
  await loadSavedCheck(get, saved)
  resolve("invalid")
  await reading
  assert.ok(panel.querySelector("table"))
  const last = slow()
  get("#code").click()
  resolve(JSON.stringify(saved))
  await last
  assert.equal(get("#check-comparison"), null)
  assert.equal(get("#check-context").hidden, true)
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

function juliaExecutable() {
  return execFileSync("python3", ["-c", "import aura; print(aura.julia_executable() or '')"],
    {cwd:root, encoding:"utf8", stdio:["ignore","pipe","inherit"]}).trim()
}

test("Check outputs compares Julia values in order and releases the temporary interpreter", async t => {
  if (!juliaExecutable()) return t.skip("Julia is not installed")
  const project = mkdtempSync(join(tmpdir(), "aura-check-julia-"))
  t.after(() => rmSync(project, {recursive:true, force:true}))
  const evaluate = projectService(project, "owner", "auraCell")
  const cells = [
    {type:"code", source:"period = 4", count:4, output:"4"},
    {type:"code", source:"3 * period", count:9, output:"18"}
  ]
  let tab, closing
  const {open, get, window, dialog} = workspace(t, undefined, "study", async (_, payload) => ({
    ok:true, value:JSON.stringify(JSON.parse(payload).action === "list"
      ? {entries:[{name:"curve.ipynb",kind:"text"}]} : {kind:"notebook", language:"julia", cells})
  }), undefined, (...args) => {
    const req = JSON.parse(args[1])
    if (req.action === "reset") return closing = evaluate(...args)
    tab = req.tab
    return evaluate(...args)
  })
  open()
  await settled()
  await get('[data-path="curve.ipynb"]').onclick()
  window.confirm = () => true
  await get("#check-outputs").onclick()
  assert.match(get("#output-check").textContent, /1 matched.*1 changed/)
  assert.match(get('[data-comparison="changed"] small').textContent, /line 1/)
  assert.equal(get('[data-comparison="changed"] pre').textContent, "12")
  assert.equal(get("#cells section:last-child .output").textContent, "18")
  assert.equal(get("#restart").disabled, true)
  assert.equal(get("#store").disabled, true)
  assert.ok(closing)
  await closing
  const after = await evaluate("alpha", JSON.stringify({
    tab, action:"execute", path:"curve.ipynb", source:"period", language:"julia", confirmed:true, previous:2
  }), AbortSignal.timeout(90000))
  assert.match(JSON.parse(after.value).error, /closed/)
  dialog.close()
})

test("Julia notebook reads one request at a time and keeps state after an error", async t => {
  if (!juliaExecutable()) return t.skip("Julia is not installed")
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
