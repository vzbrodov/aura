import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import aura
from scripts import harness


class ScienceProject(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.project = Path(temp.name).resolve() / "light curve"
        aura.new_project(self.project, example=True)

    def sample(self, period, ext="py"):
        return aura.run(self.project, f"src/period.{ext}", [period], ["data/flux.csv"])

    def test_existing_project_is_safe(self):
        with self.assertRaises(FileExistsError):
            aura.new_project(self.project)
        self.assertTrue((self.project / ".dsh/skills/check-result/SKILL.md").is_file())

    def test_attach_leaves_files_alone(self):
        study = self.project.parent / "existing"
        study.mkdir()
        notes = study / "question.md"
        notes.write_text("Original notes")
        aura.attach(study)
        with self.assertRaises(FileExistsError):
            aura.attach(study)
        self.assertEqual(set(study.iterdir()), {notes, study / ".aura"})
        self.assertEqual(notes.read_text(), "Original notes")
        index = json.loads((study / ".aura/runs.json").read_text())
        self.assertEqual(
            index, {"schema": "aura.runs.v1", "project": "existing", "runs": []}
        )
        self.assertEqual((study / ".aura/.gitignore").read_text(), "*\n")
        self.assertTrue(aura.export(study).is_file())

    def test_refresh_keeps_the_last_complete_index_if_export_fails(self):
        index = self.project / ".aura/runs.json"
        before = index.read_bytes()
        self.sample("4")
        with (
            patch.object(Path, "replace", side_effect=OSError("Write failed")),
            self.assertRaises(OSError),
        ):
            aura.export(self.project)
        self.assertEqual(index.read_bytes(), before)
        self.assertFalse(list(index.parent.glob("*.tmp")))
        aura.export(self.project)
        self.assertEqual(len(json.loads(index.read_text())["runs"]), 1)

    def test_compare(self):
        first, code = self.sample("6")
        self.assertEqual(code, 0)
        self.assertEqual(aura.metrics(first)["rmse"], 1)
        second, code = self.sample("4")
        self.assertEqual(code, 0)
        self.assertEqual(aura.metrics(second)["rmse"], 0)
        report = aura.export(self.project)
        runs = json.loads(report.with_name("runs.json").read_text())["runs"]
        self.assertEqual([r["args"] for r in runs], [["4"], ["6"]])
        self.assertEqual(runs[0]["files"], runs[1]["files"])
        self.assertEqual(
            runs[0]["files"]["data/flux.csv"],
            aura.checksum(self.project / "data/flux.csv"),
        )
        self.assertEqual(runs[0]["source"], aura.checksum(second / "source.py"))
        self.assertNotIn("/* AURA_", report.read_text())

    def test_failure_and_html_escaping(self):
        folder, code = self.sample("</script><script>throw 1</script>")
        self.assertNotEqual(code, 0)
        self.assertEqual(
            json.loads((folder / "run.json").read_text())["status"], "failed"
        )
        self.assertTrue((folder / "stderr.txt").read_text())
        self.assertNotIn(
            "</script><script>throw", aura.export(self.project).read_text()
        )

    def test_repeat_records_parent_and_preserves_old_results(self):
        folder, _ = self.sample("4")
        original = (folder / "run.json").read_bytes()
        first = aura.read_run(self.project, folder.name)
        with patch("aura.subprocess.run", side_effect=AssertionError):
            self.assertEqual(aura.verify(self.project, first), [])
        result, code = aura.repeat(self.project, folder.name)
        self.assertEqual(code, 0)
        self.assertNotEqual(result, folder)
        second = aura.read_run(self.project, result.name)
        self.assertEqual(second["repeat_of"], first["id"])
        for field in ("args", "inputs", "files", "runtime", "metrics", "stdout_sha256"):
            self.assertEqual(first[field], second[field])
        self.assertEqual((folder / "run.json").read_bytes(), original)

    def test_repeat_blocks_changed_data_source_and_packages(self):
        folder, _ = self.sample("6")
        (self.project / "data/flux.csv").unlink()
        (self.project / "src/period.py").write_text("raise AssertionError()")
        (self.project / "uv.lock").write_text("new")
        record = aura.read_run(self.project, folder.name)
        self.assertCountEqual(
            aura.verify(self.project, record),
            [
                "Changed: src/period.py",
                "Missing or unreadable: data/flux.csv",
                "New package file: uv.lock",
            ],
        )
        with self.assertRaisesRegex(ValueError, "Cannot repeat"):
            aura.repeat(self.project, folder.name)
        self.assertEqual(list(folder.parent.iterdir()), [folder])

    def test_edited_output_does_not_rewrite_saved_metrics(self):
        folder, _ = self.sample("4")
        (folder / "stdout.txt").write_text('{"rmse": 999}')
        with self.assertRaisesRegex(ValueError, "stdout.txt"):
            aura.repeat(self.project, folder.name)
        report = aura.export(self.project)
        data = json.loads(report.with_name("runs.json").read_text())
        self.assertEqual(data["runs"][0]["metrics"]["rmse"], 0)

    def test_repeat_rejects_wrong_runtime_failed_runs_and_bad_ids(self):
        folder, _ = self.sample("4")
        with (
            patch("aura.subprocess.check_output", return_value="Python 9.9"),
            self.assertRaisesRegex(ValueError, "Version changed"),
        ):
            aura.repeat(self.project, folder.name)
        failed, _ = self.sample("-1")
        with self.assertRaisesRegex(ValueError, "failed"):
            aura.repeat(self.project, failed.name)
        for uid in ("../other", "/tmp", folder.name + "/.."):
            with self.assertRaises(ValueError):
                aura.repeat(self.project, uid)

    def test_script_path_and_inputs(self):
        outside = self.project.parent / "other.py"
        outside.write_text("raise AssertionError()")
        (self.project / "src/link.py").symlink_to(outside)
        for script, inputs in [
            ("../other.py", []),
            ("src/link.py", []),
            ("src/period.py", ["../other.py"]),
            ("question.md", []),
        ]:
            with self.assertRaises(ValueError):
                aura.run(self.project, script, [], inputs)

    def test_julia_command(self):
        with patch("aura.shutil.which", return_value="/bin/julia"):
            self.assertEqual(
                aura.runtime(self.project, ".jl"),
                ["/bin/julia", "--startup-file=no", "--project=."],
            )
        with (
            patch("aura.shutil.which", return_value=None),
            self.assertRaises(ValueError),
        ):
            aura.runtime(self.project, ".jl")

    def test_juliaup_from_desktop(self):
        launcher = self.project / ".juliaup/bin/julia"
        launcher.parent.mkdir(parents=True)
        launcher.touch(mode=0o755)
        with patch.dict("os.environ", HOME=str(self.project), PATH="/nonexistent"):
            self.assertEqual(aura.julia_executable(), str(launcher))

    @unittest.skipUnless(aura.julia_executable(), "Julia is not installed")
    def test_julia_matches_python(self):
        for period in ("4", "6"):
            jl, code = self.sample(period, "jl")
            self.assertEqual(code, 0)
            py, _ = self.sample(period)
            self.assertEqual(aura.metrics(py), aura.metrics(jl))

    def test_non_numeric_output(self):
        output = self.project / "stdout.txt"
        output.write_text('{"n":1,"note":"ok","valid":true,"x":1e400}')
        self.assertEqual(aura.metrics(self.project), {"n": 1})
        output.write_text("A line of text")
        self.assertEqual(aura.metrics(self.project), {})

    def test_shell_changes_keep_upstream_notices(self):
        tree = self.project
        web, desktop = tree / "apps/web", tree / "apps/desktop"
        web.mkdir(parents=True)
        desktop.mkdir()
        (web / "public").mkdir()
        (web / "public/manifest.webmanifest").write_text('{"name":"Original App"}')
        (desktop / "resources").mkdir()
        (desktop / "renderer/assets").mkdir(parents=True)
        (desktop / "src").mkdir()
        menu = desktop / "src/locale.ts"
        menu.write_text("aboutMenu: 'About Original App'")
        locales = tree / "packages/client/locale/src/locales"
        locales.mkdir(parents=True)
        (locales / "en.ts").write_text("'brand.localBuild': 'Local Build',")
        (web / "index.html").write_text("<head><title>Old</title></head><body></body>")
        package = desktop / "package.json"
        package.write_text(
            '{"name":"@original/dsh-desktop","author":"Original author"}'
        )
        for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
            (tree / name).write_text("upstream")
        with (
            patch.object(harness, "add_research_panel"),
            patch.object(harness, "add_chat_tools"),
            patch.object(harness, "add_science_agents"),
        ):
            harness.apply_aura(tree)
        for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
            self.assertEqual((tree / name).read_text(), "upstream")
        page = (web / "index.html").read_text()
        self.assertIn("aura-research.js", page)
        self.assertIn("<title>AURA", page)
        meta = json.loads(package.read_text())
        self.assertEqual(meta["author"], "Original author")
        self.assertEqual(meta["productName"], "AURA")
        self.assertEqual(menu.read_text(), "aboutMenu: 'About AURA'")
        self.assertIn("'AURA'", (locales / "en.ts").read_text())
        self.assertEqual(
            json.loads((web / "public/manifest.webmanifest").read_text())["name"],
            "AURA",
        )
        self.assertEqual(
            (tree / "AURA-CREDITS.md").read_bytes(),
            (harness.ROOT / "CREDITS.md").read_bytes(),
        )

    @unittest.skipUnless((harness.SOURCE / "apps").is_dir(), "Get the app source first")
    def test_pinned_app(self):
        tree = self.project
        client = "packages/client/"
        sidebar = client + "ui-sidebar/src/client/SidebarRoot.tsx"
        preview = client + "ui-sidebar-documentpreview/src/client/index.ts"
        hero = client + "ui-conversation/src/client/skeleton/EmptyHero.tsx"
        locales = client + "ui-conversation/src/client/locales.ts"
        for name in (
            "LICENSE",
            "THIRD_PARTY_NOTICES.md",
            "apps/web/index.html",
            "apps/web/public/manifest.webmanifest",
            "apps/desktop/package.json",
            "apps/desktop/src/locale.ts",
            "apps/desktop/renderer/assets/welcome-brand.svg",
            "apps/desktop/resources/icon.svg",
            "packages/api/workspace-files/src/index.ts",
            "packages/api/workspace-files/src/types.ts",
            "packages/bundle/web-app/presets/standard.patch.yml",
            "packages/api/workspace-files/tsconfig.host.json",
            "packages/experimental/liveshare/src/endpoint-classification.ts",
            client + "ui-primitives/src/client/FishLogo.tsx",
            client + "ui-conversation/src/client/input/hub.ts",
            client + "ui-conversation/src/client/skeleton/InputBar.tsx",
            client + "ui-primitives/src/client/UserMessageBubble.tsx",
            client + "ui-chat/src/client/chat/AssistantMarkdown.tsx",
            client + "ui-plugin-manager/src/client/index.ts",
            "packages/skill/skill-filesystem/src/discover.ts",
            sidebar,
            preview,
            hero,
            locales,
        ):
            (tree / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(harness.SOURCE / name, tree / name)
        harness.apply_aura(tree)
        self.assertEqual((tree / sidebar).read_text().count("aura:show-runs"), 1)
        self.assertEqual((tree / sidebar).read_text().count("aura:show-papers"), 1)
        composer = (tree / hero).with_name("InputBar.tsx").read_text()
        self.assertIn("occurrence === 'main'", composer)
        self.assertIn("<StudyBar key={String(sessionId)}", composer)
        self.assertTrue((tree / hero).with_name("StudyBar.tsx").is_file())
        self.assertIn("aura-chat.css", (tree / "apps/web/index.html").read_text())
        self.assertIn(".aura-study-bar", (tree / "apps/web/aura-chat.css").read_text())
        self.assertIn("'.aura/papers.json'", (tree / preview).read_text())
        host = tree / "packages/api/workspace-files/src"
        config = json.loads((host.parent / "tsconfig.host.json").read_text())
        self.assertIn("src/aura-project.ts", config["files"])
        self.assertIn("'aura/forbidden': Record<string, never>", (host / "types.ts").read_text())
        self.assertIn("async auraCell(", (host / "index.ts").read_text())
        self.assertIn("async auraRun(", (host / "index.ts").read_text())
        self.assertIn("async auraStudy(", (host / "index.ts").read_text())
        self.assertIn("aura-study.js", (tree / "apps/web/index.html").read_text())
        self.assertIn("async auraPapers(", (host / "index.ts").read_text())
        self.assertIn("def panel_request(", (host / "aura-project.ts").read_text())
        policy = tree / "packages/experimental/liveshare/src/endpoint-classification.ts"
        self.assertIn("'workspaceFiles/auraCell': 'owner-only'", policy.read_text())
        self.assertIn("'workspaceFiles/auraRun': 'owner-only'", policy.read_text())
        self.assertIn("'workspaceFiles/auraStudy': 'owner-only'", policy.read_text())
        self.assertIn("'workspaceFiles/auraPapers': 'owner-only'", policy.read_text())
        self.assertIn("aura-papers.js", (tree / "apps/web/index.html").read_text())
        self.assertIn("'.aura/runs.json'", (tree / preview).read_text())
        self.assertIn(
            "'remote:workspaceFiles', 'uiSession'", (tree / preview).read_text()
        )
        self.assertIn(
            "aura:show-runs", (tree / "apps/web/aura-research.js").read_text()
        )
        self.assertNotIn("HERO_SWIM", (tree / hero).read_text())
        self.assertIn("<FishLogo", (tree / hero).read_text())
        self.assertIn("'hero.headline': 'AURA'", (tree / locales).read_text())
        self.assertIn("About AURA", (tree / "apps/desktop/src/locale.ts").read_text())


if __name__ == "__main__":
    unittest.main()
