import base64
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import aura

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


class NotebookTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.project = Path(root.name)
        self.name = "science.ipynb"

    def request(self, action, **fields):
        payload = {"path": self.name, "action": action, **fields}
        response = subprocess.check_output(
            [sys.executable, "-I", "-S", "-B", SCRIPTS / "study.py"],
            input=json.dumps(payload).encode(),
            cwd=self.project,
        )
        return json.loads(response)

    def test_new_notebook_and_revision(self):
        self.assertIn("error", self.request("create", language="shell"))
        self.request("create", language="julia")
        self.assertIn("error", self.request("create", language="python"))
        opened = self.request("open")
        self.assertEqual(opened["language"], "julia")
        self.assertEqual(len(opened["cells"]), 1)
        fields = {
            "revision": opened["revision"],
            "language": "julia",
            "cells": [
                {
                    "type": "code",
                    "source": "x = 5",
                    "result": {"value": "5", "count": 1},
                },
                {"type": "markdown", "source": "# Notes"},
            ],
        }
        self.assertIn("revision", self.request("save", **fields))
        self.assertIn("error", self.request("save", **fields))
        result = self.request("open")["cells"]
        self.assertEqual(result[0]["output"], "5")
        self.assertEqual(result[1]["source"], "# Notes")

    def test_save_preserves_metadata_and_untouched_outputs(self):
        self.request("create", language="python")
        path = self.project / self.name
        doc = json.loads(path.read_bytes())
        doc["metadata"]["custom"] = {"tag": 1}
        cell = doc["cells"][0]
        cell["outputs"] = [
            {
                "output_type": "display_data",
                "metadata": {},
                "data": {"text/html": "<b>Old</b>"},
            }
        ]
        path.write_text(json.dumps(doc))
        opened = self.request("open")
        edits = [{"type": "code", "source": ""}, {"type": "code", "source": "print(2)"}]
        saved = self.request(
            "save", revision=opened["revision"], language="python", cells=edits
        )
        after = json.loads(path.read_bytes())
        self.assertEqual(after["cells"][0], cell)
        self.assertEqual(after["metadata"], doc["metadata"])
        edits[0]["source"] = "changed"
        self.request("save", revision=saved["revision"], language="python", cells=edits)
        self.assertEqual(json.loads(path.read_bytes())["cells"][0]["outputs"], [])

    def execute(self, command, cells):
        data = b"".join(base64.b64encode(cell.encode()) + b"\n" for cell in cells)
        result = subprocess.run(
            command,
            input=data,
            cwd=self.project,
            check=True,
            capture_output=True,
            timeout=90,
        )
        return [
            [base64.b64decode(field).decode() for field in line.split(b"\t")]
            for line in result.stdout.splitlines()
        ]

    def test_python_state_and_exceptions(self):
        rows = self.execute(
            [sys.executable, "-I", "-u", SCRIPTS / "cells.py"],
            ["x = 3", "print(x)\nx ** 2", "1/0", "x + 5"],
        )
        self.assertEqual(rows[1], ["3\n", "", "9", ""])
        self.assertIn("ZeroDivisionError", rows[2][3])
        self.assertEqual(rows[3][2], "8")

    @unittest.skipUnless(aura.julia_executable(), "Julia is not installed")
    def test_julia_state_and_exceptions(self):
        rows = self.execute(
            [*aura.runtime(self.project, ".jl"), SCRIPTS / "cells.jl"],
            [
                "x = 3",
                "println(x)\nx ^ 2",
                'error("test")',
                "x + 5",
                "readline()",
                "x + 7",
            ],
        )
        self.assertEqual(rows[1], ["3\n", "", "9", ""])
        self.assertIn("test", rows[2][3])
        self.assertEqual(rows[3][2], "8")
        self.assertEqual(rows[4][2], '""')
        self.assertEqual(rows[5][2], "10")
