import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

import aura

ROOT = Path(__file__).resolve().parents[1]


class Launch(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.project = Path(folder.name) / "star"
        aura.new_project(self.project, example=True)
        self.command = [sys.executable, "-I", "-S", "-B", ROOT / "scripts/launch.py"]

    def request(self):
        query = {"path": "src/period.py", "action": "open"}
        service = self.command[:-1] + [ROOT / "scripts/study.py"]
        data = json.loads(
            subprocess.check_output(
                service, cwd=self.project, input=json.dumps(query).encode()
            )
        )
        return {
            "path": query["path"],
            "revision": data["revision"],
            "confirmed": True,
            "args": ["5"],
            "input": "data/flux.csv",
        }

    def launch(self, request):
        return json.loads(
            subprocess.check_output(
                self.command,
                cwd=self.project,
                input=json.dumps(request).encode(),
                timeout=15,
            )
        )

    def test_rejects_stale_or_unconfirmed_code(self):
        request = self.request()
        for change in (
            {"confirmed": False},
            {"input": "../other.csv"},
            {"path": "question.md"},
            {"args": "not a list"},
        ):
            self.assertIn("error", self.launch(request | change))
        (self.project / request["path"]).write_text("print('changed')")
        self.assertIn("changed", self.launch(request)["error"])
        self.assertFalse(list((self.project / ".aura/runs").iterdir()))

    def test_records_success_failure_and_literal_args(self):
        request = self.request()
        result = self.launch(request)
        self.assertEqual(result["status"], "done")
        self.assertEqual(json.loads(result["stdout"])["period_h"], 5)
        self.assertEqual(
            aura.verify(self.project, aura.read_run(self.project, result["id"])), []
        )
        result = self.launch(request | {"args": ["5; echo test"]})
        self.assertEqual(result["status"], "failed")
        self.assertIn("ValueError", result["stderr"])
        record = aura.read_run(self.project, result["id"])
        self.assertEqual(record["args"], ["5; echo test"])
        self.assertEqual(
            len(json.loads((self.project / ".aura/runs.json").read_text())["runs"]), 2
        )

    def test_stop_saves_an_interrupted_record(self):
        (self.project / "src/period.py").write_text(
            "from pathlib import Path\nimport time\nPath('ready').touch()\ntime.sleep(30)"
        )
        payload = json.dumps(self.request()).encode()
        with subprocess.Popen(
            self.command,
            cwd=self.project,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        ) as worker:
            try:
                worker.stdin.write(payload)
                worker.stdin.close()
                deadline = time.monotonic() + 6
                while (
                    not (self.project / "ready").exists()
                    and time.monotonic() < deadline
                ):
                    time.sleep(0.05)
                self.assertTrue((self.project / "ready").exists())
            finally:
                worker.terminate()
                worker.wait(timeout=6)
            result = json.load(worker.stdout)
        self.assertEqual(result["status"], "interrupted")
        record = json.loads((self.project / ".aura/runs.json").read_text())["runs"][0]
        self.assertEqual(record["status"], "interrupted")
