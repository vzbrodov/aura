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
