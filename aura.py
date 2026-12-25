"""Create a local science project and record script runs."""

import argparse
import hashlib
import json
import math
import shutil
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EXAMPLE = ROOT / "examples" / "period"


def attach(path):
    if not path.is_dir():
        raise ValueError("Choose an existing folder.")
    store = path / ".aura"
    store.mkdir(mode=0o700)
    (store / ".gitignore").write_text("*\n")
    (store / "runs").mkdir()


def new_project(path, example=False):
    path.mkdir(parents=True, exist_ok=False)
    attach(path)
    for name in ("data", "src", "papers", "results"):
        (path / name).mkdir(parents=True)
    shutil.copytree(ROOT / "skills", path / ".dsh/skills")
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
    (path / "question.md").write_text(question, encoding="utf-8")


def project_file(project, name):
    path = (project / name).resolve(strict=True)
    if not path.is_relative_to(project) or not path.is_file():
        raise ValueError(f"Choose a file inside the project: {name}")
    return path


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def runtime(project, suffix):
    if suffix == ".py":
        python = (
            project
            / ".venv"
            / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
        )
        return [str(python) if python.is_file() else sys.executable]
    if suffix == ".jl":
        julia = shutil.which("julia")
        if not julia:
            raise ValueError("Install Julia and put julia on your PATH.")
        return [julia, "--startup-file=no", "--project=."]
    raise ValueError("Choose a .py or .jl script.")


def run(project, script, args, inputs):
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
    locks = (
        ("Project.toml", "Manifest.toml")
        if source.suffix == ".jl"
        else ("pyproject.toml", "uv.lock", "requirements.txt")
    )
    paths = [project_file(project, item) for item in inputs]
    paths += [project_file(project, f) for f in locks if (project / f).is_file()]
    files = {p.relative_to(project).as_posix(): checksum(p) for p in paths}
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
            result = subprocess.run(
                [*command, "./" + name, *args],
                cwd=project,
                stdout=out,
                stderr=err,
                stdin=subprocess.DEVNULL,
                check=False,
            )
        record.update(
            status="done" if result.returncode == 0 else "failed",
            code=result.returncode,
        )
    except BaseException:
        record["status"] = "interrupted"
        raise
    finally:
        record["finished"] = datetime.now(timezone.utc).isoformat()
        save()
    return folder, result.returncode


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
        record = json.loads(file.read_text())
        if record["status"] == "done":
            record["metrics"] = metrics(file.parent)
        runs.append(record)
    data = {"schema": "aura.runs.v1", "project": project.name, "runs": runs}
    dest = project / ".aura"
    encoded = json.dumps(data, allow_nan=False).replace("<", r"\u003c")
    (dest / "runs.json").write_text(encoded)
    template = (ROOT / "ui/report.html").read_text(encoding="utf-8")
    script = (ROOT / "ui/research.js").read_text(encoding="utf-8")
    html = template.replace("/* AURA_SCRIPT */", script).replace(
        "/* AURA_DATA */", encoded
    )
    report = dest / "report.html"
    report.write_text(html, encoding="utf-8")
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
    for action in ("run", "report"):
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
    code = 0
    if opt.action == "run":
        folder, code = run(project, opt.script, opt.args, opt.input)
        print(folder)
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
