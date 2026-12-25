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
        self.assertEqual((study / ".aura/.gitignore").read_text(), "*\n")
        self.assertTrue(aura.export(study).is_file())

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

    @unittest.skipUnless(shutil.which("julia"), "Julia is not installed")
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
        (web / "index.html").write_text("<head><title>Old</title></head><body></body>")
        package = desktop / "package.json"
        package.write_text('{"name":"@deepseek-ai/dsh-desktop","author":"DeepSeek"}')
        for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
            (tree / name).write_text("upstream")
        harness.apply_aura(tree)
        for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
            self.assertEqual((tree / name).read_text(), "upstream")
        page = (web / "index.html").read_text()
        self.assertIn("aura-research.js", page)
        self.assertIn("<title>AURA", page)
        meta = json.loads(package.read_text())
        self.assertEqual(meta["author"], "DeepSeek")
        self.assertEqual(meta["productName"], "AURA")
        self.assertTrue((web / "aura-research.js").is_file())


if __name__ == "__main__":
    unittest.main()
