const assert = require("node:assert/strict")
const { execFileSync } = require("node:child_process")
const { mkdtempSync, readFileSync, readdirSync, rmSync } = require("node:fs")
const { createRequire } = require("node:module")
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

test("the sidebar event opens the research panel", t => {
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
  dialog.close = () => { dialog.open = false }
  window.dispatchEvent(new window.Event("aura:show-runs"))
  assert.equal(dialog.open, true)
  dialog.querySelector("#close").click()
  assert.equal(dialog.open, false)
})
