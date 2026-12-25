"""Set up the current folder and manage its local skill files."""

import fcntl
import hashlib
import json
import os
import re
import stat
import sys
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ("check-result", "review-period", "check-sources")
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
ACTIVE = "SKILL.md"
OFF = "SKILL.md.disabled"
DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
LIMIT = 64 * 1024


def valid(name):
    return isinstance(name, str) and len(name) <= 64 and NAME.fullmatch(name)


@contextmanager
def folder(*parts, create=False):
    fd = os.open(".", DIR)
    try:
        for part in parts:
            if create:
                try:
                    os.mkdir(part, 0o700, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(part, DIR, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def regular(fd, name):
    try:
        info = os.stat(name, dir_fd=fd, follow_symlinks=False)
    except FileNotFoundError:
        return False
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Check {name}. Choose a regular file without links.")
    return True


def write_new(fd, name, text):
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
    with os.fdopen(os.open(name, flags, 0o600, dir_fd=fd), "w", encoding="utf-8") as f:
        f.write(text)


def skill_state(fd):
    on, off = regular(fd, ACTIVE), regular(fd, OFF)
    if on and off:
        raise ValueError("Both skill files exist. Check this folder before continuing.")
    return ACTIVE if on else OFF if off else None


def installed():
    rows = []
    try:
        with folder(".dsh", "skills") as skills, os.scandir(skills) as entries:
            for entry in entries:
                if not valid(entry.name) or not entry.is_dir(follow_symlinks=False):
                    continue
                try:
                    with folder(".dsh", "skills", entry.name) as fd:
                        state = skill_state(fd)
                except (OSError, ValueError):
                    rows.append({"name": entry.name, "blocked": True})
                else:
                    if state:
                        rows.append({"name": entry.name, "enabled": state == ACTIVE})
                if len(rows) > 500:
                    raise ValueError("This project has over 500 skills.")
    except FileNotFoundError:
        pass
    return sorted(rows, key=lambda row: row["name"])


def overview():
    state = {"name": Path.cwd().name, "catalog": CATALOG}
    try:
        with folder(".aura") as fd:
            state["ready"] = regular(fd, "runs.json") and regular(fd, "papers.json")
            if not state["ready"]:
                state["problem"] = "Check the missing indexes in .aura."
    except FileNotFoundError:
        state["ready"] = False
    except (ValueError, OSError):
        state["problem"] = "Check the .aura folder and its files."
    try:
        with folder() as fd:
            state["question"] = regular(fd, "question.md")
    except ValueError as error:
        state["questionError"] = str(error)
    try:
        state["skills"] = installed()
    except (OSError, ValueError):
        state["skillError"] = "Check the .dsh/skills folder and its permissions."
    return state


def new_skill(message, name):
    if message["op"] == "install":
        if name not in CATALOG:
            raise ValueError("Choose a skill from the list.")
        text = (ROOT / "skills" / name / ACTIVE).read_text(encoding="utf-8")
    else:
        if name in CATALOG:
            raise ValueError("This name belongs to a built-in skill.")
        description, steps = message.get("description"), message.get("steps")
        if not isinstance(description, str) or not isinstance(steps, str):
            raise ValueError("Enter a description and instructions.")
        description, steps = description.strip(), steps.strip()
        if not description or len(description) > 300 or not description.isprintable():
            raise ValueError("Use a single line of up to 300 characters.")
        if not steps or len(steps) > 10000 or "\0" in steps:
            raise ValueError("Enter up to 10,000 characters of instructions.")
        summary = json.dumps(description, ensure_ascii=False)
        text = f"---\nname: {name}\ndescription: {summary}\n---\n\n{steps}\n"
    with folder(".dsh", "skills", create=True) as parent:
        try:
            os.mkdir(name, 0o700, dir_fd=parent)
        except FileExistsError as error:
            raise ValueError(
                "That skill folder already exists. Refresh the list."
            ) from error
        with folder(".dsh", "skills", name) as fd:
            write_new(fd, ACTIVE, text)


def skill(message, name):
    with folder(".dsh", "skills", name) as fd:
        current = skill_state(fd)
        if not current:
            raise ValueError("This skill is missing. Refresh the list.")
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        with os.fdopen(os.open(current, flags, dir_fd=fd), "rb") as f:
            info = os.fstat(f.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise ValueError("Choose a regular skill file without links.")
            data = f.read(LIMIT + 1)
        if len(data) > LIMIT or b"\0" in data:
            raise ValueError("Choose a text skill up to 64 KiB.")
        revision = hashlib.sha256(current.encode() + data).hexdigest()
        if message["op"] == "read":
            return {"text": data.decode("utf-8"), "revision": revision}
        if message.get("revision") != revision:
            raise ValueError("This skill changed. Refresh and review it again.")
        target = OFF if current == ACTIVE else ACTIVE
        # Never replace a file created since the preview.
        os.link(current, target, src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
        os.unlink(current, dir_fd=fd)
    return overview()


def handle(message):
    op = message.get("op")
    if op == "list":
        return overview()
    with folder() as fd:
        fcntl.flock(fd, fcntl.LOCK_EX)
        if op == "setup":
            sys.path.insert(0, str(ROOT))
            import aura_papers

            if os.path.lexists(".aura"):
                raise ValueError("This folder already has .aura. Refresh the project.")
            aura_papers.start_project(Path.cwd())
            return overview()
        if op == "question":
            write_new(fd, "question.md", "# Research question\n\n")
            return overview()
        name = message.get("name")
        if not valid(name):
            raise ValueError(
                "Use up to 64 lowercase letters, numbers and single hyphens."
            )
        if op == "preview" and name in CATALOG:
            return {
                "text": (ROOT / "skills" / name / ACTIVE).read_text(encoding="utf-8")
            }
        if op in ("install", "create"):
            new_skill(message, name)
            return overview()
        if op in ("read", "toggle"):
            return skill(message, name)
        raise ValueError("Choose a project action.")
