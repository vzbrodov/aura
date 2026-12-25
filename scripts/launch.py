"""Run a saved script after the project owner confirms it in Study."""

import hashlib
import json
import signal
import subprocess
import sys
from pathlib import Path

# The host starts this helper in isolated mode. Only load installed AURA code.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import aura
from scripts import study


def launch(request, stopped):
    if not isinstance(request, dict) or request.get("confirmed") is not True:
        raise ValueError("Check the command and confirm the run.")
    name = request.get("path")
    args = request.get("args")
    data = request.get("input", "")
    if not isinstance(name, str) or not name.endswith((".py", ".jl")):
        raise ValueError("Select a Python or Julia script.")
    if not isinstance(args, list) or any(
        not isinstance(arg, str) or "\0" in arg for arg in args
    ):
        raise ValueError("Check the script arguments.")
    if not isinstance(data, str) or not all(
        study.valid(part) for file in [name, data] if file for part in file.split("/")
    ):
        raise ValueError("Choose files in this project.")
    project = Path.cwd()
    store = project / ".aura/runs"
    if not store.is_dir() or store.resolve() != store:
        raise ValueError("Run aura-run attach . in this project first.")
    for item in (name, data):
        if item and aura.project_file(project, item) != project / item:
            raise ValueError("Choose files without links.")
    parts = name.split("/")
    with study.directory(parts[:-1]) as folder:
        raw, _ = study.read(folder, parts[-1])
        if study.file_revision(folder, parts[-1], raw) != request.get("revision"):
            raise ValueError("The script changed. Reload it before you run it.")
    run, code = aura.run(
        project,
        name,
        args,
        [data] if data else [],
        stop_requested=stopped,
        expected_source=hashlib.sha256(raw).hexdigest(),
    )
    aura.export(project)
    record = aura.read_run(project, run.name)
    result = {"id": run.name, "code": code, "status": record["status"]}
    for key in ("stdout", "stderr"):
        with (run / (key + ".txt")).open("rb") as stream:
            chunk = stream.read(32769)
        result[key] = chunk[:32768].decode("utf-8", "replace")
        if len(chunk) > 32768:
            result[key] += f"\n… Full log in .aura/runs/{run.name}/{key}.txt"
    return result


if __name__ == "__main__":
    stopped = False

    def stop(signum, frame):
        global stopped
        stopped = True

    signal.signal(signal.SIGTERM, stop)
    try:
        reply = launch(json.load(sys.stdin), lambda: stopped)
    except ValueError as error:
        reply = {"error": str(error)}
    except (OSError, subprocess.SubprocessError):
        reply = {"error": "Check the runtime, input file and project permissions."}
    print(json.dumps(reply))
