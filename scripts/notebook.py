"""Read and update Jupyter v4 files without loading a notebook or running its code."""

import base64
import hashlib
import json
import re
import secrets
import struct
from collections import Counter

LIMIT = 4 * 1024 * 1024


def lines(value):
    if isinstance(value, str):
        return value
    if isinstance(value, list) and all(isinstance(line, str) for line in value):
        return "".join(value)
    raise ValueError("Invalid notebook text.")


def png(value):
    encoded = "".join(lines(value).split())
    try:
        data = base64.b64decode(encoded, validate=True)
    except ValueError:
        return None
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or len(data) < 24:
        return None
    width, height = struct.unpack(">II", data[16:24])
    if width * height > 16_000_000 or not 0 < width <= 8192 or not 0 < height <= 8192:
        return None
    return encoded


def load(raw):
    doc = json.loads(raw.decode("utf-8-sig"))
    if (
        not isinstance(doc, dict)
        or doc.get("nbformat") != 4
        or not isinstance(doc.get("cells"), list)
    ):
        raise ValueError("Choose a Jupyter notebook in format 4.")
    return doc


def language(doc):
    meta = doc.get("metadata") or {}
    spec = meta.get("kernelspec") or {}
    info = meta.get("language_info") or {}
    name = str(
        spec.get("language") or info.get("name") or spec.get("name") or "python"
    ).lower()
    return next((key for key in ("python", "julia") if name.startswith(key)), "")


def cell_keys(doc):
    """Match cells across edits without putting user-defined IDs in reports."""
    ids = [cell.get("id") if isinstance(cell, dict) else None for cell in doc["cells"]]
    counts = Counter(value for value in ids if isinstance(value, str))
    return [
        hashlib.sha256(value.encode()).hexdigest()
        if isinstance(value, str)
        and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value)
        and counts[value] == 1
        else None
        for value in ids
    ]


def view(doc):
    cells = []
    remaining = 256 * 1024
    for cell in doc["cells"]:
        if not isinstance(cell, dict) or cell.get("cell_type") not in (
            "markdown",
            "code",
            "raw",
        ):
            raise ValueError("Invalid notebook cell.")
        source = lines(cell.get("source", ""))
        outputs, images = [], []
        hidden = False
        for output in cell.get("outputs", []):
            if not isinstance(output, dict):
                raise TypeError("Invalid notebook output.")
            kind = output.get("output_type")
            data = output.get("data", {})
            if kind == "stream":
                outputs.append(lines(output.get("text", "")))
            elif kind == "error":
                outputs.append(
                    str(output.get("ename", "Error"))
                    + ": "
                    + str(output.get("evalue", ""))
                )
            elif isinstance(data, dict) and "image/png" in data:
                image = png(data["image/png"])
                if image and len(images) < 20:
                    images.append(image)
                else:
                    hidden = True
                    outputs.append("[Image hidden]")
            elif isinstance(data, dict) and "text/plain" in data:
                outputs.append(lines(data["text/plain"]))
            else:
                hidden = True
                outputs.append("[Rich output hidden]")
        output = "\n".join(outputs)
        remaining -= len(source) + len(output)
        if remaining < 0 or len(cells) >= 1000:
            raise ValueError("Choose a shorter notebook for this editor.")
        cells.append(
            {
                "type": cell["cell_type"],
                "source": source,
                "output": output,
                "images": images,
                "hiddenOutput": hidden,
                "count": cell.get("execution_count"),
            }
        )
    for cell, key in zip(cells, cell_keys(doc)):
        if key:
            cell["cellKey"] = key
    return {"kind": "notebook", "cells": cells, "language": language(doc)}


def results(result):
    count = result["count"]
    if type(count) is not int or count <= 0:
        raise ValueError("Invalid execution count.")
    outputs = []
    for key in ("stdout", "stderr"):
        if result.get(key):
            outputs.append(
                {"output_type": "stream", "name": key, "text": lines(result[key])}
            )
    if result.get("problem"):
        text = lines(result["problem"])
        outputs.append(
            {
                "output_type": "error",
                "ename": "CellError",
                "evalue": text,
                "traceback": text.splitlines(),
            }
        )
    if result.get("value"):
        outputs.append(
            {
                "output_type": "execute_result",
                "execution_count": count,
                "metadata": {},
                "data": {"text/plain": lines(result["value"])},
            }
        )
    for image in result.get("images", []):
        encoded = png(image)
        if not encoded:
            raise ValueError("Cannot save this plot. Choose a smaller PNG.")
        outputs.append(
            {
                "output_type": "display_data",
                "metadata": {},
                "data": {"image/png": encoded},
            }
        )
    return outputs


def update(doc, changes):
    original = doc["cells"]
    edits = changes.get("cells")
    lang = changes.get("language")
    if (
        lang not in ("python", "julia")
        or not isinstance(edits, list)
        or len(edits) > 1000
    ):
        raise ValueError("Check the notebook language and cells.")
    # Positions refer to the revision checked by study.py, including for
    # older notebooks without cell IDs. Only explicit ordering can delete.
    if "order" in changes:
        order = changes["order"]
        if not isinstance(order, list) or len(order) != len(edits):
            raise ValueError("Check the notebook cell order.")
    else:
        if len(edits) < len(original):
            raise ValueError("Missing notebook cells.")
        order = list(range(len(original))) + [None] * (len(edits) - len(original))
    seen = set()
    cells = []
    if lang != language(doc) or not doc.get("metadata", {}).get("kernelspec"):
        meta = doc.setdefault("metadata", {})
        if lang != language(doc):
            meta.pop("language_info", None)
        meta["kernelspec"] = {
            "name": "python3" if lang == "python" else "julia",
            "language": lang,
            "display_name": "Python 3" if lang == "python" else "Julia",
        }
    for index, edit in zip(order, edits):
        kind = edit["type"]
        if index is None:
            if kind not in ("code", "markdown"):
                raise ValueError("Choose a code or Markdown cell.")
            cell = {"cell_type": kind, "metadata": {}, "source": ""}
            if doc.get("nbformat_minor", 0) >= 5:
                cell["id"] = secrets.token_hex(8)
            if kind == "code":
                cell.update(execution_count=None, outputs=[])
        else:
            if type(index) is not int or not 0 <= index < len(original) or index in seen:
                raise ValueError("Invalid or duplicate notebook cell position.")
            seen.add(index)
            cell = original[index]
        cells.append(cell)
        if cell["cell_type"] != kind:
            raise ValueError("The cell type changed. Open the notebook again.")
        source = lines(edit["source"])
        changed = lines(cell.get("source", "")) != source
        if changed:
            cell["source"] = source
        if kind == "code":
            result = edit.get("result")
            if result:
                cell.update(outputs=results(result), execution_count=result["count"])
            elif changed or edit.get("clear"):
                cell.update(outputs=[], execution_count=None)
    doc["cells"] = cells
    view(doc)
    return json.dumps(doc, ensure_ascii=False, indent=1, allow_nan=False) + "\n"
