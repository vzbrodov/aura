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
        saved = self.request("save", **fields)
        self.assertIn("revision", saved)
        self.assertIn("error", self.request("save", **fields))
        result = self.request("open")["cells"]
        self.assertEqual(saved["cellKeys"], [cell["cellKey"] for cell in result])
        self.assertEqual(opened["cells"][0]["cellKey"], result[0]["cellKey"])
        self.assertNotEqual(result[0]["cellKey"], result[1]["cellKey"])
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

    def test_remembered_paths_round_trip_without_changing_other_metadata(self):
        self.request("create", language="julia")
        path = self.project / self.name
        doc = json.loads(path.read_bytes())
        doc["metadata"]["aura"] = {"custom": {"version": 2}}
        path.write_text(json.dumps(doc))
        (self.project / "data").mkdir()
        (self.project / "data/звезда.csv").write_text("x,y\n1,2\n")
        (self.project / "link.fit").symlink_to(self.project / "data/звезда.csv")
        (self.project / "outside").symlink_to(self.project / "data")
        paths = ["data/звезда.csv", "missing.tsv", "link.fit", "outside/звезда.csv"]
        original = self.request("open")
        fields = {"language": "julia", "cells": original["cells"]}
        self.request("save", revision=original["revision"], checkInputs=paths, **fields)
        saved = json.loads(path.read_bytes())
        self.assertEqual(saved["metadata"]["aura"]["check_inputs"], paths)
        self.assertEqual(saved["cells"], doc["cells"])
        opened = self.request("open")
        self.assertEqual(opened["checkInputs"], paths)
        self.assertEqual(opened["unavailableInputs"], paths[1:])
        stale = self.request("save", revision=original["revision"], checkInputs=[], **fields)
        self.assertIn("error", stale)
        edited = self.request("save", revision=opened["revision"], **fields)
        self.assertEqual(json.loads(path.read_bytes()), saved)
        self.request("save", revision=edited["revision"], checkInputs=[], **fields)
        self.assertEqual(json.loads(path.read_bytes()), doc)

    def test_invalid_input_paths_are_ignored_on_open_and_rejected_on_save(self):
        self.request("create", language="python")
        path = self.project / self.name
        doc = json.loads(path.read_bytes())
        doc["metadata"]["aura"] = {"check_inputs": ["good.csv", "../private.csv"]}
        path.write_text(json.dumps(doc))
        original = path.read_bytes()
        opened = self.request("open")
        self.assertTrue(opened["inputSettingsError"])
        self.assertNotIn("checkInputs", opened)
        fields = dict(language="python", cells=opened["cells"], revision=opened["revision"])
        for paths in (
            None, "x.csv", [None], ["/x.csv"], ["../x.csv"], [".aura/x.csv"],
            ["data/.secret.tsv"], ["a\\b.csv"], ["x.py"], ["a.csv", "a.csv"],
            [f"{i}.csv" for i in range(17)],
        ):
            with self.subTest(paths=paths):
                self.assertIn("error", self.request("save", checkInputs=paths, **fields))
                self.assertEqual(path.read_bytes(), original)
        self.request("save", **fields)
        self.assertEqual(json.loads(path.read_bytes()), doc)

    def test_reorder_preserves_legacy_cells_and_hidden_data(self):
        path = self.project / self.name
        note = {
            "cell_type": "markdown",
            "metadata": {"tags": ["observations"]},
            "source": ["![star](attachment:star.png)"],
            "attachments": {"star.png": {"image/png": "AA=="}},
        }
        code = {
            "cell_type": "code",
            "metadata": {"custom": 5},
            "source": "plot()",
            "execution_count": 4,
            "outputs": [
                {
                    "output_type": "display_data",
                    "metadata": {},
                    "data": {"text/html": "<b>plot</b>"},
                }
            ],
        }
        raw = {"cell_type": "raw", "metadata": {}, "source": "Appendix"}
        doc = {
            "nbformat": 4,
            "nbformat_minor": 4,
            "metadata": {},
            "cells": [note, code, raw, {**code, "metadata": {"custom": 6}}],
        }
        path.write_text(json.dumps(doc))
        opened = self.request("open")
        cells = opened["cells"]
        saved = self.request(
            "save",
            language="python",
            revision=opened["revision"],
            order=[3, None, 0, 1],
            cells=[cells[3], {"type": "code", "source": "x = 2"}, cells[0], cells[1]],
        )
        self.assertIn("revision", saved)
        after = json.loads(path.read_bytes())["cells"]
        self.assertEqual(after[0], doc["cells"][3])
        self.assertEqual(after[2:], [note, code])
        self.assertNotIn("id", after[1])
        self.assertEqual(after[1]["outputs"], [])

    def test_invalid_cell_order_cannot_replace_notebook(self):
        self.request("create", language="python")
        path = self.project / self.name
        before = path.read_bytes()
        opened = self.request("open")
        for order in ([0, 0], [True], [1], [-1], ["0"], [], None):
            with self.subTest(order=order):
                saved = self.request(
                    "save",
                    language="python",
                    revision=opened["revision"],
                    order=order,
                    cells=opened["cells"] * (2 if order == [0, 0] else 1),
                )
                self.assertIn("error", saved)
                self.assertEqual(path.read_bytes(), before)

    def test_check_keys_follow_moved_cells_and_ignore_ambiguous_ids(self):
        cells = [
            {"cell_type": "code", "source": "1", "id": key}
            for key in ["first", "dup", "dup", None, "bad id", "last"]
        ]
        path = self.project / self.name
        path.write_text(json.dumps({"nbformat": 4, "cells": cells}))
        opened = self.request("open")
        keys = [cell.get("cellKey") for cell in opened["cells"]]
        self.assertRegex(keys[0], "^[0-9a-f]{64}$")
        self.assertEqual(keys[1:5], [None] * 4)
        saved = self.request(
            "save", revision=opened["revision"], language="python",
            order=[5, 0], cells=[opened["cells"][5], opened["cells"][0]],
        )
        self.assertEqual(saved["cellKeys"], [keys[5], keys[0]])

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
