"""Create a local science project and record script runs."""

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import signal
import struct
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

import aura_papers

ROOT = Path(__file__).resolve().parent
EXAMPLE = ROOT / "examples" / "period"


def attach(path):
    aura_papers.start_project(path)
    export(path)


def sample_image():
    """Two simulated point sources on a flat sky, in a 16-bit FITS image."""
    cards = [
        "SIMPLE  =                    T",
        "BITPIX  =                   16",
        "NAXIS   =                    2",
        "NAXIS1  =                   96",
        "NAXIS2  =                   96",
        "OBJECT  = 'Simulated stars'",
        "BUNIT   = 'ADU     '",
        "END",
    ]
    header = "".join(card.ljust(80) for card in cards).ljust(2880)
    pixels = bytearray()
    for y in range(1, 97):
        for x in range(1, 97):
            bright = 2400 * math.exp(-((x - 45) ** 2 + (y - 54) ** 2) / 18)
            faint = 160 * math.exp(-((x - 67) ** 2 + (y - 34) ** 2) / 18)
            pixels.extend(struct.pack(">h", round(100 + bright + faint)))
    return header.encode("ascii") + pixels + bytes(-len(pixels) % 2880)


def new_project(path, example=False):
    path.mkdir(parents=True, exist_ok=False)
    attach(path)
    for name in ("data", "src", "papers", "results"):
        (path / name).mkdir(parents=True)
    shutil.copytree(ROOT / "skills/check-result", path / ".dsh/skills/check-result")
    (path / ".gitignore").write_text(
        ".aura/\n.dsh/\n.env*\n.venv/\ndata/\npapers/\nresults/\n"
    )
    (path / "Project.toml").write_text("[deps]\n")
    question = "# Research question\n\n"
    if example:
        question += (
            "Which period fits the sample better, 4 or 6 hours?\n\n"
            "These data come from a sine wave with a period of 4 hours. "
            "The mean flux is 10 and the amplitude is 1. "
            "The values use arbitrary units. A lower RMSE means a closer fit.\n"
        )
        for name in ("period.py", "period.jl"):
            shutil.copyfile(EXAMPLE / name, path / "src" / name)
        shutil.copyfile(EXAMPLE / "flux.csv", path / "data/flux.csv")
        shutil.copyfile(EXAMPLE / "light-curve.ipynb", path / "light-curve.ipynb")
        (path / "data/stars.fits").write_bytes(sample_image())
    (path / "question.md").write_text(question, encoding="utf-8")


def project_file(project, name):
    path = (project / name).resolve(strict=True)
    if not path.is_relative_to(project) or not path.is_file():
        raise ValueError(f"Choose a file inside the project: {name}")
    return path


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def julia_executable():
    # Desktop launchers may not read the user's shell configuration.
    return shutil.which("julia") or shutil.which(
        str(Path.home() / ".juliaup/bin/julia")
    )


def runtime(project, suffix):
    if suffix == ".py":
        python = (
            project
            / ".venv"
            / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
        )
        return [str(python) if python.is_file() else sys.executable]
    if suffix == ".jl":
        julia = julia_executable()
        if not julia:
            raise ValueError("Install Julia with Juliaup or put julia on your PATH.")
        return [julia, "--startup-file=no", "--project=."]
    raise ValueError("Choose a .py or .jl script.")


def environment_files(suffix):
    if suffix == ".jl":
        return ("Project.toml", "Manifest.toml")
    return ("pyproject.toml", "uv.lock", "requirements.txt")


def read_run(project, uid):
    if not re.fullmatch(r"[0-9]{8}T[0-9]{12}Z-[a-f0-9]{8}", uid):
        raise ValueError("Use the full run ID from the report.")
    folder = project / ".aura/runs" / uid
    manifest = folder / "run.json"
    if manifest.resolve() != manifest or not manifest.is_file():
        raise ValueError(f"No local record for run {uid}.")
    record = json.loads(manifest.read_text(encoding="utf-8"))
    if record.get("id") != uid:
        raise ValueError("The run ID does not match its folder.")
    return record


def verify(project, record):
    """Check saved evidence and current files without starting an interpreter."""
    problems = []
    folder = project / ".aura/runs" / record["id"]
    script = record["script"]
    suffix = Path(script).suffix
    if record["status"] != "done":
        problems.append(f"Run status is {record['status']}.")
    if "inputs" not in record or not set(record["inputs"]).issubset(record["files"]):
        problems.append("The run has no complete input list. Start a new run.")
    expected = {
        **record["files"],
        script: record["source"],
        (folder / ("source" + suffix)).relative_to(project).as_posix(): record[
            "source"
        ],
    }
    if "stdout_sha256" in record:
        expected[(folder / "stdout.txt").relative_to(project).as_posix()] = record[
            "stdout_sha256"
        ]
    for name, digest in expected.items():
        try:
            path = project_file(project, name)
            if path.relative_to(project).as_posix() != name or checksum(path) != digest:
                problems.append(f"Changed: {name}")
        except (ValueError, OSError):
            problems.append(f"Missing or unreadable: {name}")
    for name in environment_files(suffix):
        if (project / name).is_file() and name not in record["files"]:
            problems.append(f"New package file: {name}")
    return problems


def execute(command, project, out, err, stop_requested):
    options = {
        "cwd": project,
        "stdout": out,
        "stderr": err,
        "stdin": subprocess.DEVNULL,
    }
    if stop_requested is None:
        return subprocess.run(command, check=False, **options).returncode, False
    if stop_requested():
        return -signal.SIGTERM, True
    # Study runs have their own Linux process group so Stop also reaches workers.
    with subprocess.Popen(command, start_new_session=True, **options) as process:
        while not stop_requested():
            try:
                return process.wait(timeout=0.2), False
            except subprocess.TimeoutExpired:
                pass
        try:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                pass
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        return process.wait(), True


def run(
    project,
    script,
    args,
    inputs,
    *,
    previous=None,
    stop_requested=None,
    expected_source=None,
):
    source = project_file(project, script)
    name = source.relative_to(project).as_posix()
    command = runtime(project, source.suffix)
    version = subprocess.check_output(
        [*command, "--version"],
        cwd=project,
        text=True,
        stderr=subprocess.STDOUT,
        timeout=30,
    ).strip()
    locks = environment_files(source.suffix)
    paths = [project_file(project, item) for item in inputs]
    paths += [project_file(project, f) for f in locks if (project / f).is_file()]
    files = {p.relative_to(project).as_posix(): checksum(p) for p in paths}
    if previous is not None:
        if version != previous["runtime"]:
            raise ValueError(
                f"Version changed from {previous['runtime']} to {version}."
            )
        if files != previous["files"] or checksum(source) != previous["source"]:
            raise ValueError("Files changed before the repeat run. Check them again.")
    if expected_source is not None and checksum(source) != expected_source:
        raise ValueError("The script changed. Reload it before you run it.")
    started = datetime.now(timezone.utc)
    uid = started.strftime("%Y%m%dT%H%M%S%fZ") + "-" + uuid.uuid4().hex[:8]
    folder = project / ".aura/runs" / uid
    folder.mkdir()
    snapshot = folder / ("source" + source.suffix)
    shutil.copyfile(source, snapshot)
    record = {
        "id": uid,
        "started": started.isoformat(),
        "script": name,
        "args": args,
        "runtime": version,
        "source": checksum(snapshot),
        "files": files,
        "inputs": [p.relative_to(project).as_posix() for p in paths[: len(inputs)]],
        "status": "running",
    }
    if previous is not None:
        record["repeat_of"] = previous["id"]
    manifest = folder / "run.json"

    def save():
        tmp = folder / "run.tmp"
        tmp.write_text(json.dumps(record, indent=2) + "\n")
        tmp.replace(manifest)

    save()
    try:
        with (
            (folder / "stdout.txt").open("wb") as out,
            (folder / "stderr.txt").open("wb") as err,
        ):
            if expected_source is not None and record["source"] != expected_source:
                raise ValueError("The script changed. Reload it before you run it.")
            code, stopped = execute(
                [*command, "./" + name, *args], project, out, err, stop_requested
            )
        record.update(
            status="interrupted" if stopped else "done" if code == 0 else "failed",
            code=code,
            stdout_sha256=checksum(folder / "stdout.txt"),
            metrics=metrics(folder) if code == 0 and not stopped else {},
        )
    except BaseException:
        record["status"] = "interrupted"
        raise
    finally:
        record["finished"] = datetime.now(timezone.utc).isoformat()
        save()
    return folder, code


def repeat(project, uid):
    previous = read_run(project, uid)
    problems = verify(project, previous)
    if problems:
        raise ValueError("Cannot repeat this run.\n" + "\n".join(problems))
    return run(
        project,
        previous["script"],
        previous["args"],
        previous["inputs"],
        previous=previous,
    )


def metrics(folder):
    output = folder / "stdout.txt"
    if not output.is_file() or output.stat().st_size > 65536:
        return {}
    try:
        values = json.loads(output.read_text(encoding="utf-8"))
    except (ValueError, RecursionError):
        return {}
    if not isinstance(values, dict):
        return {}
    return {
        k: v
        for k, v in values.items()
        if type(v) in (int, float) and abs(v) <= 2**53 and math.isfinite(v)
    }


def export(project):
    runs = []
    for file in sorted((project / ".aura/runs").glob("*/run.json"), reverse=True):
        record = read_run(project, file.parent.name)
        if record["status"] == "done" and "metrics" not in record:
            record["metrics"] = metrics(file.parent)
        runs.append(record)
    data = {"schema": "aura.runs.v1", "project": project.name, "runs": runs}
    dest = project / ".aura"
    encoded = json.dumps(data, allow_nan=False).replace("<", r"\u003c")
    aura_papers.write_atomic(dest / "runs.json", encoded)
    template = (ROOT / "ui/report.html").read_text(encoding="utf-8")
    script = (ROOT / "ui/research.js").read_text(encoding="utf-8")
    html = template.replace("/* AURA_SCRIPT */", script).replace(
        "/* AURA_DATA */", encoded
    )
    report = dest / "report.html"
    aura_papers.write_atomic(report, html)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    new = sub.add_parser("new", help="Create a project in a new folder")
    new.add_argument("project", type=Path)
    new.add_argument("--example", action="store_true")
    sub.add_parser("attach", help="Add a run log to an existing folder").add_argument(
        "project", type=Path
    )
    sub.add_parser("demo", help="Compare two periods in a new folder").add_argument(
        "project", type=Path
    )
    for action in ("run", "report", "verify", "repeat"):
        cmd = sub.add_parser(action)
        cmd.add_argument("project", type=Path)
        if action == "run":
            cmd.add_argument(
                "--input",
                action="append",
                default=[],
                help="File to track, relative to project",
            )
            cmd.add_argument("script")
            cmd.add_argument("args", nargs=argparse.REMAINDER)
        if action in ("verify", "repeat"):
            cmd.add_argument("run_id", help="Full ID from the run folder or report")
    aura_papers.add_commands(sub)
    opt = parser.parse_args()
    project = opt.project.resolve()
    if opt.action == "attach":
        attach(project)
        print(project / ".aura")
        return 0
    if opt.action in ("new", "demo"):
        new_project(project, opt.action == "demo" or opt.example)
        if opt.action == "demo":
            for period in ("6", "4"):
                folder, code = run(
                    project, "src/period.py", [period], ["data/flux.csv"]
                )
                if code:
                    sys.exit(f"Run failed. Read {folder / 'stderr.txt'}")
            print(export(project))
            return 0
        print(project)
        return 0
    store = project / ".aura/runs"
    if not store.is_dir() or store.resolve() != store:
        parser.error("Choose an AURA project.")
    if opt.action == "papers":
        aura_papers.run(project, opt)
        return 0
    if opt.action == "verify":
        record = read_run(project, opt.run_id)
        problems = verify(project, record)
        if problems:
            print("\n".join(problems))
            return 1
        print("The script and tracked files match the saved run.")
        if not record["inputs"]:
            print("No input data files were listed.")
        if "stdout_sha256" not in record:
            print("This older run has no hash for the output.")
        return 0
    code = 0
    if opt.action in ("run", "repeat"):
        if opt.action == "repeat":
            folder, code = repeat(project, opt.run_id)
        else:
            folder, code = run(project, opt.script, opt.args, opt.input)
        print(folder, flush=True)
        for channel in ("stdout", "stderr"):
            with (folder / (channel + ".txt")).open("rb") as stream:
                shutil.copyfileobj(stream, getattr(sys, channel).buffer)
    print(export(project))
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f"AURA: {error}")
