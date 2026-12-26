"""Read local study files and save edits for the project owner."""

import csv
import fcntl
import hashlib
import io
import json
import os
import secrets
import stat
import sys
from contextlib import contextmanager
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import notebook
import preview
import project

EDIT = (".py", ".jl", ".md")
TABLE = (".csv", ".tsv")
LIMIT = 256 * 1024
INPUT_LIMIT = 512 * 1024 * 1024
DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def valid(name):
    return (
        name
        and not name.startswith(".")
        and name != "__pycache__"
        and name != "node_modules"
        and name.isprintable()
        and "/" not in name
        and "\\" not in name
    )


@contextmanager
def directory(parts):
    folder = os.open(".", DIR)
    try:
        for part in parts:
            child = os.open(part, DIR, dir_fd=folder)
            os.close(folder)
            folder = child
        yield folder
    finally:
        os.close(folder)


def listing(folder):
    entries = []
    with os.scandir(folder) as items:
        for item in items:
            name = item.name
            if not valid(name):
                continue
            if item.is_dir(follow_symlinks=False):
                kind = "folder"
            elif item.is_file(follow_symlinks=False) and name.lower().endswith(
                EDIT + TABLE + preview.FITS + preview.NOTEBOOK
            ):
                kind = "table" if name.lower().endswith(TABLE) else "text"
            else:
                continue
            entries.append({"name": name, "kind": kind})
            if len(entries) > 1000:
                raise ValueError(
                    "This folder has over 1,000 items. Open a smaller project folder."
                )
    entries.sort(key=lambda e: (e["kind"] != "folder", e["name"].casefold()))
    return {"entries": entries}


def file_names():
    """A bounded name search. Do not read file contents or follow links."""
    pending, paths, visited, size = [()], [], 0, 0
    limited = False
    while pending:
        parts = pending.pop()
        try:
            with directory(parts) as fd, os.scandir(fd) as entries:
                for item in entries:
                    visited += 1
                    if visited > 25000 or size > 400000:
                        return {"paths": sorted(paths), "limited": True}
                    if not valid(item.name):
                        continue
                    child = (*parts, item.name)
                    if item.is_dir(follow_symlinks=False):
                        if len(child) < 24:
                            pending.append(child)
                        else:
                            limited = True
                    elif item.name.lower().endswith(
                        EDIT + TABLE + preview.FITS + preview.NOTEBOOK
                    ) and item.is_file(follow_symlinks=False):
                        name = "/".join(child)
                        paths.append(name)
                        size += len(name.encode("utf-8"))
        except OSError:
            limited = True
    return {"paths": sorted(paths), "limited": limited}


@contextmanager
def regular_file(folder, name):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(name, flags, dir_fd=folder), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError("Choose a regular file with no links.")
        yield stream, info


def check_input_paths(paths):
    """Validate the whole selection before using any notebook-supplied path."""
    if not isinstance(paths, list) or len(paths) > 16:
        raise ValueError("Choose up to 16 notebook inputs.")
    seen = set()
    for path in paths:
        if (
            not isinstance(path, str)
            or path in seen
            or len(path) > 4096
            or not path.lower().endswith(TABLE + preview.FITS)
            or not all(map(valid, path.split("/")))
        ):
            raise ValueError("Choose distinct CSV, TSV or FITS files in the project.")
        seen.add(path)
    return paths


def unavailable_inputs(paths):
    """Check directory entries only. Reading data requires a confirmed check."""
    unavailable = []
    for path in paths:
        parts = path.split("/")
        try:
            with directory(parts[:-1]) as folder:
                info = os.stat(parts[-1], dir_fd=folder, follow_symlinks=False)
            if (
                stat.S_ISREG(info.st_mode)
                and info.st_nlink == 1
                and info.st_size <= INPUT_LIMIT
            ):
                continue
        except OSError:
            pass
        unavailable.append(path)
    return unavailable


def notebook_inputs(doc):
    settings = doc.get("metadata", {}).get("aura", {})
    if not isinstance(settings, dict):
        return {"inputSettingsError": True}
    if "check_inputs" not in settings:
        return {}
    try:
        paths = check_input_paths(settings["check_inputs"])
    except ValueError:
        return {"inputSettingsError": True}
    return {"checkInputs": paths, "unavailableInputs": unavailable_inputs(paths)}


def fingerprint(parts):
    if not parts or not parts[-1].lower().endswith(TABLE + preview.FITS):
        raise ValueError("Choose a CSV, TSV or FITS input.")
    with directory(parts[:-1]) as folder, regular_file(folder, parts[-1]) as (stream, info):
        if info.st_size > INPUT_LIMIT:
            raise ValueError("Choose an input up to 512 MiB.")
        digest = hashlib.sha256()
        remaining = info.st_size
        while remaining:
            block = stream.read(min(1024 * 1024, remaining))
            if not block:
                raise ValueError("Input changed while being read. Try again.")
            digest.update(block)
            remaining -= len(block)
        # Resolve the path again in case the file or a parent was replaced.
        with directory(parts[:-1]) as current:
            end = os.stat(parts[-1], dir_fd=current, follow_symlinks=False)
        if (
            not os.path.samestat(info, end)
            or info.st_size != end.st_size
            or info.st_mtime_ns != end.st_mtime_ns
            or info.st_ctime_ns != end.st_ctime_ns
        ):
            raise ValueError("Input changed while being read. Try again.")
        return {"sha256": digest.hexdigest()}


def read(folder, name, limit=LIMIT):
    with regular_file(folder, name) as (stream, info):
        raw = stream.read(limit + 1)
    if len(raw) > limit:
        if limit == notebook.LIMIT:
            raise ValueError("Choose a notebook up to 4 MiB.")
        raise ValueError("Choose a file up to 256 KiB.")
    if b"\0" in raw:
        raise ValueError("Choose a UTF-8 text file.")
    return raw, info


def file_revision(folder, name, data):
    # A session can switch to another directory with an identical script.
    info = os.fstat(folder)
    location = f"{info.st_dev}:{info.st_ino}:{name}\0".encode()
    return hashlib.sha256(location + data).hexdigest()


def save(folder, name, raw, info, text, limit=LIMIT):
    if not isinstance(text, str) or "\0" in text:
        raise ValueError("Choose UTF-8 text.")
    if info.st_uid != os.geteuid() or not info.st_mode & stat.S_IWUSR:
        raise ValueError("You need to own this file and have write access.")
    if raw.count(b"\r\n") == raw.count(b"\n") and b"\r\n" in raw:
        text = text.replace("\r\n", "\n").replace("\n", "\r\n")
    data = text.encode("utf-8-sig" if raw.startswith(b"\xef\xbb\xbf") else "utf-8")
    if len(data) > limit:
        if limit == notebook.LIMIT:
            raise ValueError("Keep the notebook under 4 MiB.")
        raise ValueError("Keep the file under 256 KiB.")
    temp = ".aura-edit-" + secrets.token_hex(12)
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=folder)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(fd, info.st_mode & 0o777)
            os.fsync(fd)
        current = os.stat(name, dir_fd=folder, follow_symlinks=False)
        if (
            not os.path.samestat(info, current)
            or current.st_ctime_ns != info.st_ctime_ns
        ):
            raise ValueError("The file changed. Copy your edits before you reopen it.")
        os.replace(temp, name, src_dir_fd=folder, dst_dir_fd=folder)
    finally:
        try:
            os.unlink(temp, dir_fd=folder)
        except FileNotFoundError:
            pass
    return {"revision": file_revision(folder, name, data)}


def table(text, name):
    rows = csv.reader(
        io.StringIO(text, newline=""),
        delimiter="\t" if name.lower().endswith(".tsv") else ",",
        strict=True,
    )
    headers = next(rows, [])
    if not 2 <= len(headers) <= 128:
        raise ValueError("Choose a table with a header and 2 to 128 columns.")
    values = []
    for row in rows:
        if not row:
            continue
        if len(row) != len(headers):
            raise ValueError(f"Check the number of columns near line {rows.line_num}.")
        values.append(row)
        if len(values) > 10000:
            raise ValueError("Choose a table with up to 10,000 rows.")
    return {"headers": headers, "rows": values}


def handle(message):
    if not isinstance(message, dict):
        raise TypeError("Invalid request.")
    path = message.get("path")
    action = message.get("action")
    if action == "project" and path == "":
        return project.handle(message)
    if not isinstance(path, str):
        raise TypeError("Choose a project path.")
    parts = path.split("/") if path else []
    if not all(map(valid, parts)):
        raise ValueError("Choose a path inside the project.")
    if action == "fingerprint":
        return fingerprint(parts)
    if (
        action == "create"
        and len(parts) == 1
        and path.lower().endswith(preview.NOTEBOOK)
    ):
        doc = {"nbformat": 4, "nbformat_minor": 5, "metadata": {}, "cells": []}
        text = notebook.update(
            doc,
            {
                "language": message.get("language"),
                "cells": [{"type": "code", "source": ""}],
            },
        )
        try:
            fd = os.open(
                path, os.O_CREAT | os.O_WRONLY | os.O_EXCL | os.O_NOFOLLOW, 0o600
            )
        except FileExistsError as error:
            raise ValueError(
                "That file already exists. Choose a different name."
            ) from error
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(text)
        return {"path": path}
    if action == "files" and not parts:
        result = file_names()
        if "checkInputs" in message:
            paths = check_input_paths(message["checkInputs"])
            result["unavailableInputs"] = unavailable_inputs(paths)
        return result
    if action == "list":
        with directory(parts) as folder:
            result = listing(folder)
        if not parts:
            result["project"] = Path.cwd().name
        return result
    if (
        not parts
        or not path.lower().endswith(EDIT + TABLE + preview.FITS + preview.NOTEBOOK)
        or action not in ("open", "save")
    ):
        raise ValueError("Choose a supported file.")
    name = parts.pop()
    with directory(parts) as folder:
        if action == "save":
            fcntl.flock(folder, fcntl.LOCK_EX)
        if name.lower().endswith(preview.NOTEBOOK):
            raw, info = read(folder, name, notebook.LIMIT)
            revision = file_revision(folder, name, raw)
            doc = notebook.load(raw)
            if action == "open":
                return {**notebook.view(doc), **notebook_inputs(doc), "revision": revision}
            if revision != message.get("revision"):
                raise ValueError(
                    "The notebook changed on disk. Copy your edits before reloading."
                )
            if "checkInputs" in message:
                paths = check_input_paths(message["checkInputs"])
                metadata = doc.setdefault("metadata", {})
                settings = metadata.setdefault("aura", {})
                if not isinstance(settings, dict):
                    raise ValueError("Check the AURA metadata in this notebook.")
                if paths:
                    settings["check_inputs"] = paths
                else:
                    settings.pop("check_inputs", None)
                    if not settings:
                        metadata.pop("aura")
            text = notebook.update(doc, message)
            saved = save(folder, name, raw, info, text, notebook.LIMIT)
            return {**saved, "cellKeys": notebook.cell_keys(doc)}
        if name.lower().endswith(preview.FITS):
            if action != "open":
                raise ValueError("Previews are read-only.")
            with regular_file(folder, name) as (stream, info):
                return preview.fits(stream, info.st_size, message)
        raw, info = read(folder, name)
        text = raw.decode("utf-8-sig")
        revision = file_revision(folder, name, raw)
        if action == "open":
            if name.lower().endswith(TABLE):
                return table(text, name)
            return {"text": text, "revision": revision}
        if not name.lower().endswith(EDIT):
            raise ValueError("Data files are read-only.")
        if revision != message.get("revision"):
            raise ValueError("The file changed. Copy your edits before you reopen it.")
        return save(folder, name, raw, info, message.get("text"))


if __name__ == "__main__":
    try:
        reply = handle(json.load(sys.stdin))
    except (UnicodeError, csv.Error, RecursionError, OverflowError):
        reply = {"error": "Check the file format and UTF-8 encoding."}
    except (KeyError, AttributeError):
        reply = {"error": "Check the notebook structure."}
    except (TypeError, ValueError) as error:
        reply = {"error": str(error)}
    except OSError:
        reply = {"error": "Check the project path and file permissions."}
    print(json.dumps(reply))
