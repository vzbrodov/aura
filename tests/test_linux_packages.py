import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import harness
from scripts import package_linux as linux


class LinuxPackages(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.base = Path(directory.name)
        self.tree = self.base / "source"
        self.app = self.base / "desktop"
        self.tree.mkdir()
        for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
            (self.tree / name).write_text(name)
        (self.app / "resources").mkdir(parents=True)
        for name in ("aura", "chrome-sandbox", "resources/app.asar"):
            (self.app / name).write_bytes(b"fixture")
        (self.app / "aura").chmod(0o755)

    def test_version(self):
        self.assertEqual(linux.version_number("0.1.12"), "0.1.12")
        for version in ("", "v1.0.0", "01.2.3", "1.0.0-rc", "0.1.1\nX=2", "1.2.3/4"):
            with self.assertRaises(ValueError):
                linux.version_number(version)

    def test_run_demo_from_installed_tree(self):
        root = self.base / "package"
        linux.stage(self.app, root, self.tree)
        installed = root / "opt/aura"
        self.assertEqual((installed / "chrome-sandbox").stat().st_mode & 0o7777, 0o4755)
        self.assertTrue((installed / "licenses/THIRD_PARTY_NOTICES.md").is_file())
        self.assertFalse((installed / "projects").exists())
        self.assertFalse((installed / "vendor").exists())
        subprocess.run(
            [root / "usr/bin/aura-run", "demo", "my study"],
            cwd=self.base,
            check=True,
            capture_output=True,
        )
        study = self.base / "my study"
        self.assertTrue((study / ".aura/report.html").is_file())
        self.assertEqual(len(list((study / ".aura/runs").iterdir())), 2)
        self.assertTrue((study / ".dsh/skills/check-result/SKILL.md").is_file())
        self.assertTrue((study / "src/period.jl").is_file())
        helpers = installed / "scripts"

        def request(helper, payload):
            return json.loads(
                subprocess.check_output(
                    ["python3", "-I", "-S", "-B", helpers / helper],
                    input=json.dumps(payload).encode(),
                    cwd=study,
                )
            )

        for name in ("review-period", "check-sources"):
            result = request(
                "study.py",
                {"action": "project", "path": "", "op": "install", "name": name},
            )
            self.assertIn(name, [item["name"] for item in result["skills"]])
        image = request("study.py", {"action": "open", "path": "data/stars.fits"})
        self.assertEqual(image["width"], 96)
        self.assertTrue((helpers / "cells.jl").is_file())
        output = subprocess.check_output(
            ["python3", "-I", "-u", helpers / "cells.py"],
            cwd=study,
            input=b"eCA9IDM=\neCAqIDQ=\n",
        )
        self.assertEqual(output.splitlines()[1].split(b"\t")[2], b"MTI=")
        notebook = request("study.py", {"action": "open", "path": "light-curve.ipynb"})
        self.assertEqual(len(notebook["cells"]), 3)
        script = "src/period.py"
        source = request("study.py", {"action": "open", "path": script})
        result = request(
            "launch.py",
            {
                "path": script,
                "args": ["5"],
                "confirmed": True,
                "revision": source["revision"],
                "input": "data/flux.csv",
            },
        )
        self.assertEqual(result["status"], "done")
        self.assertEqual(json.loads(result["stdout"])["period_h"], 5)
        command = [root / "usr/bin/aura-run", "papers", study]
        subprocess.run([*command, "add", "Test study"], check=True, capture_output=True)
        self.assertIn(b"Test study", subprocess.check_output([*command, "bibtex"]))

    def test_incomplete_desktop(self):
        (self.app / "resources/app.asar").unlink()
        with self.assertRaisesRegex(ValueError, "app.asar"):
            linux.stage(self.app, self.base / "package", self.tree)

    @unittest.skipUnless((harness.SOURCE / "apps").is_dir(), "Get the app source first")
    def test_packaging_changes_are_temporary(self):
        desktop = self.tree / "apps/desktop"
        for name in (
            "apps/web/public/manifest.webmanifest",
            "apps/desktop/scripts/desktop-package-environment.mjs",
            "apps/desktop/scripts/desktop-build-paths.mjs",
            "apps/desktop/scripts/electron-builder-config.mjs",
            "apps/desktop/src/main.ts",
        ):
            target = self.tree / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(harness.SOURCE / name, target)
        with patch.object(harness, "install_icons"):
            harness.brand_apps(self.tree)
        config = desktop / "scripts/electron-builder-config.mjs"
        original = config.read_bytes()
        with linux.configure(desktop, "0.1.0"):
            self.assertIn("executableName: 'aura'", config.read_text())
            self.assertIn("version: '0.1.0'", config.read_text())
            self.assertNotIn(
                "setAsDefaultProtocolClient('dsh')",
                (desktop / "src/main.ts").read_text(),
            )
        self.assertEqual(config.read_bytes(), original)

    @unittest.skipUnless(
        all(
            shutil.which(tool)
            for tool in (
                "rpmbuild",
                "dpkg-deb",
                "desktop-file-validate",
                "rpm2cpio",
                "cpio",
                "rpm",
            )
        ),
        "Install Debian and RPM tools first",
    )
    def test_native_formats(self):
        output = self.base / "build/packages"
        scripts = self.base / "scripts"
        scripts.mkdir()
        check = scripts / "check-linux-packages.sh"
        shutil.copyfile(linux.ROOT / "scripts/check-linux-packages.sh", check)
        with patch.multiple(linux, APP=self.app, OUTPUT=output, TREE=self.tree):
            linux.package("0.1.0")
        subprocess.run(["bash", check, "0.1.0"], check=True)
