const assert = require("node:assert/strict")
const { execFileSync } = require("node:child_process")
const { mkdtempSync, readFileSync, readdirSync, rmSync } = require("node:fs")
const { createRequire, stripTypeScriptTypes } = require("node:module")
const { tmpdir } = require("node:os")
const { join, resolve } = require("node:path")
const { test } = require("node:test")

const root = resolve(__dirname, "..")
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
  assert.equal(get("#a").value, first)
  assert.match(get("#check").textContent, /same output/)
  assert.equal(panel.querySelectorAll("[data-metric]").length, 2)
  get("#a").selectedIndex = 1
  get("#a").dispatchEvent(new window.Event("change"))
  assert.equal(get("#id-a").textContent, get("#a").value)
  assert.match(get("#results").textContent, /rmse/)
  assert.equal(panel.querySelectorAll("[data-metric][data-change]").length, 2)
})

function shell(t) {
  const web = join(app, "apps/web")
  const { window } = new JSDOM(readFileSync(join(web, "index.html"), "utf8"), {
    runScripts: "outside-only"
  })
  t.after(() => window.close())
  const { document } = window
  assert.ok(document.querySelector('script[src="./aura-research.js"]'))
  window.eval(readFileSync(join(web, "aura-research.js"), "utf8"))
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

function workspace(t, readBytes) {
  const panel = shell(t)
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
    remote: {workspaceFiles: {readBytes}}
  }
  const register = new window.Function("ctx", stripTypeScriptTypes(reader))
  register(ctx)
  t.after(() => dispose())
  return {
    ...panel,
    open() { window.dispatchEvent(new window.Event("aura:show-runs")) },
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
