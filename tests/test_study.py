import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SERVICE = Path(__file__).resolve().parents[1] / "scripts/study.py"


@unittest.skipUnless(sys.platform.startswith("linux"), "Local Linux app")
class Study(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "study"
        self.root.mkdir()
        self.file = self.root / "light.py"
        self.file.write_bytes(b"\xef\xbb\xbfprint(1)\r\n")
        self.file.chmod(0o750)

    def request(self, action, path, **kwargs):
        result = subprocess.run(
            [sys.executable, "-I", "-S", "-B", "-X", "utf8", SERVICE],
            input=json.dumps(dict(action=action, path=path, **kwargs)),
            capture_output=True,
            text=True,
            check=True,
            cwd=self.root,
        )
        return json.loads(result.stdout)

    def test_fingerprint_reads_exact_file_bytes_without_returning_contents(self):
        folder = self.root / "data"
        folder.mkdir()
        for name, content in (
            ("measurements.csv", b"\xef\xbb\xbfa,b\r\n1,2\r\n"),
            ("series.tsv", b"x\ty\n"),
            ("stars.FITS", bytes(range(256)) * 5000),
        ):
            (folder / name).write_bytes(content)
            self.assertEqual(
                self.request("fingerprint", "data/" + name),
                {"sha256": hashlib.sha256(content).hexdigest()},
            )

    def test_fingerprint_only_accepts_bounded_unlinked_project_data(self):
        (self.root / "link.csv").symlink_to(self.file)
        (self.root / "hard.csv").hardlink_to(self.file)
        (self.root / "dir").symlink_to(self.root)
        (self.root / "test.csv").touch()
        (self.root / ".private.csv").touch()
        os.mkfifo(self.root / "pipe.csv")
        with (self.root / "large.fit").open("wb") as stream:
            stream.truncate(512 * 1024 * 1024 + 1)
        for path in (
            "", "light.py", "link.csv", "hard.csv", "dir/test.csv", "pipe.csv",
            "large.fit", ".private.csv", "../study/test.csv", str(self.root / "test.csv"),
        ):
            with self.subTest(path=path):
                self.assertIn("error", self.request("fingerprint", path))

    def test_quick_open_only_lists_visible_project_files(self):
        folder = self.root / "src"
        folder.mkdir()
        (folder / "stats.jl").write_text("1")
        (folder / "skip.txt").touch()
        (folder / ".env.py").touch()
        (folder / "linked.py").symlink_to(self.file)
        (self.root / "parent").symlink_to(self.root.parent)
        for skip in (".git", ".aura", "node_modules"):
            (self.root / skip).mkdir()
            (self.root / skip / "secret.md").touch()
        self.assertEqual(self.request("list", "")["project"], "study")
        result = self.request("files", "")
        self.assertEqual(result["paths"], ["light.py", "src/stats.jl"])
        self.assertFalse(result["limited"])
        self.assertIn("error", self.request("files", ".."))

    def test_project_setup_keeps_files_and_never_replaces_a_question(self):
        def project(op):
            return self.request("project", "", op=op)

        self.assertFalse(project("list")["ready"])
        self.assertEqual(list(self.root.iterdir()), [self.file])
        self.assertTrue(project("setup")["ready"])
        self.assertTrue((self.root / ".aura/runs.json").is_file())
        self.assertTrue((self.root / ".aura/papers.json").is_file())
        self.assertIn("error", project("setup"))
        self.assertTrue(project("question")["question"])
        question = self.root / "question.md"
        question.write_text("Keep these notes")
        self.assertIn("error", project("question"))
        self.assertEqual(question.read_text(), "Keep these notes")
        self.assertEqual(self.file.read_bytes(), b"\xef\xbb\xbfprint(1)\r\n")
        self.assertFalse((self.root / ".dsh").exists())

    def test_skill_install_review_disable_and_restore(self):
        def project(op, **extra):
            return self.request("project", "", op=op, name="review-period", **extra)

        preview = project("preview")
        self.assertIn("name: review-period", preview["text"])
        self.assertFalse((self.root / ".dsh").exists())
        self.assertTrue(project("install")["skills"][0]["enabled"])
        self.assertIn("error", project("install"))
        current = project("read")
        self.assertEqual(current["text"], preview["text"])
        self.assertFalse(
            project("toggle", revision=current["revision"])["skills"][0]["enabled"]
        )
        base = self.root / ".dsh/skills/review-period"
        self.assertFalse((base / "SKILL.md").exists())
        self.assertIn("error", project("toggle", revision=current["revision"]))
        off = project("read")
        self.assertTrue(
            project("toggle", revision=off["revision"])["skills"][0]["enabled"]
        )
        path = base / "SKILL.md"
        self.assertEqual(path.read_text(), preview["text"])
        path.write_text("Other edits")
        self.assertIn("error", project("toggle", revision=current["revision"]))
        self.assertEqual(path.read_text(), "Other edits")

    def test_custom_skills_are_local_and_cannot_overwrite_existing_files(self):
        def create(name, description="Check the units"):
            return self.request(
                "project",
                "",
                op="create",
                name=name,
                description=description,
                steps="Read the header. Flag missing units.",
            )

        for name in ["../other", "a/b", "", "check-result", "a--b", "A", "x" * 65]:
            self.assertIn("error", create(name))
        self.assertIn("error", create("check-units", "units\n---\nother"))
        self.assertFalse((self.root / ".dsh").exists())
        self.assertTrue(create("check-units", "Units: µm")["skills"][0]["enabled"])
        self.assertIn("error", create("check-units"))
        text = (self.root / ".dsh/skills/check-units/SKILL.md").read_text()
        self.assertIn('description: "Units: µm"', text)
        self.assertIn("Flag missing units.", text)
        self.assertIn("error", self.request("project", "src", op="setup"))

    def test_project_skips_links_and_conflicting_skill_files(self):
        outside = self.root.parent / "outside"
        outside.mkdir()
        for name in [".dsh", ".aura", "question.md"]:
            (self.root / name).symlink_to(outside)
        result = self.request("project", "", op="list")
        for issue in ["skillError", "problem", "questionError"]:
            self.assertIn(issue, result)
        for op in ["setup", "question", "install"]:
            self.assertIn(
                "error", self.request("project", "", op=op, name="check-result")
            )
        self.assertEqual(list(outside.iterdir()), [])
        (self.root / ".dsh").unlink()
        base = self.root / ".dsh/skills/test"
        base.mkdir(parents=True)
        active = base / "SKILL.md"
        active.symlink_to(self.file)
        self.assertIn("error", self.request("project", "", op="read", name="test"))
        active.unlink()
        active.write_text("one")
        (base / "SKILL.md.disabled").write_text("two")
        self.assertTrue(self.request("project", "", op="list")["skills"][0]["blocked"])
        self.assertIn("error", self.request("project", "", op="toggle", name="test"))
        self.assertEqual(active.read_text(), "one")

    def test_save_preserves_mode_and_text_format(self):
        original = self.request("open", "light.py")
        self.assertEqual(original["text"], "print(1)\r\n")
        result = self.request(
            "save", "light.py", revision=original["revision"], text="print(2)\n"
        )
        self.assertEqual(self.file.read_bytes(), b"\xef\xbb\xbfprint(2)\r\n")
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o750)
        self.assertEqual(
            result["revision"], self.request("open", "light.py")["revision"]
        )
        self.assertEqual(list(self.root.iterdir()), [self.file])

    def test_save_is_bound_to_the_original_directory(self):
        original = self.request("open", "light.py")
        elsewhere = self.root / "new"
        elsewhere.mkdir()
        target = elsewhere / "light.py"
        target.write_bytes(self.file.read_bytes())
        result = self.request(
            "save", "new/light.py", revision=original["revision"], text="edit"
        )
        self.assertIn("error", result)
        self.assertEqual(target.read_bytes(), self.file.read_bytes())

    def test_external_edits_are_preserved(self):
        original = self.request("open", "light.py")
        self.file.write_text("external")
        result = self.request(
            "save", "light.py", revision=original["revision"], text="local"
        )
        self.assertIn("file changed", result["error"])
        self.assertEqual(self.file.read_text(), "external")
        self.file.chmod(0o444)
        original = self.request("open", "light.py")
        self.assertIn("error", self.request("save", "light.py", **original))

    def test_no_hidden_files_links_or_paths_outside_the_project(self):
        other = self.root.parent / "other.py"
        other.write_text("private")
        (self.root / ".env.py").write_text("secret")
        (self.root / "link.py").symlink_to(other)
        (self.root / "out").symlink_to(self.root.parent)
        os.link(other, self.root / "hard.py")
        for name in (
            "link.py",
            "hard.py",
            "out/other.py",
            "../other.py",
            str(other),
            ".env.py",
            "./light.py",
        ):
            with self.subTest(path=name):
                self.assertIn("error", self.request("open", name))
                self.assertIn("error", self.request("save", name, text="changed"))
        self.assertEqual(other.read_text(), "private")
        names = {item["name"] for item in self.request("list", "")["entries"]}
        self.assertFalse(names & {"out", "link.py", ".env.py"})

    def test_tables_are_read_only_and_keep_missing_values(self):
        data = self.root / "data.csv"
        data.write_text('time,flux,"unit, label"\n1,,"a,b"\n2,0,c\n')
        result = self.request("open", data.name)
        self.assertEqual(result["rows"], [["1", "", "a,b"], ["2", "0", "c"]])
        self.assertIn("read-only", self.request("save", data.name, text="")["error"])
        data.write_text("time,flux\n1,2,3\n")
        self.assertIn("line 2", self.request("open", data.name)["error"])
        (self.root / "other.tsv").write_text("X\tY\n1\t2\n")
        self.assertEqual(self.request("open", "other.tsv")["headers"], ["X", "Y"])

    def test_limits_and_binary_data(self):
        for data in (b"x" * 262145, b"x\x00y", b"\xff"):
            self.file.write_bytes(data)
            self.assertIn("error", self.request("open", self.file.name))
        self.assertIn("error", self.request("run", "light.py"))
