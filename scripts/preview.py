"""Bounded read-only previews for FITS images."""

import math
import struct

FITS = (".fits", ".fit", ".fts")
NOTEBOOK = (".ipynb",)
BLOCK = 2880
TYPES = {8: "B", 16: "h", 32: "i", 64: "q", -32: "f", -64: "d"}


def header(stream):
    fields = {}
    cards = []
    for _ in range(64):
        block = stream.read(BLOCK)
        if len(block) != BLOCK:
            raise ValueError("Incomplete FITS header.")
        for i in range(0, BLOCK, 80):
            card = block[i : i + 80].decode("ascii")
            key = card[:8].strip()
            if key == "END":
                return fields, cards
            cards.append(card.rstrip())
            if card[8:10] == "= ":
                value = card[10:].strip()
                fields[key] = (
                    value[1:].split("'", 1)[0].strip()
                    if value.startswith("'")
                    else value.split("/", 1)[0].strip()
                )
    raise ValueError("The FITS header is too large to preview.")


def samples(stream, fields, width, height, bitpix, plane):
    item = struct.Struct(">" + TYPES[bitpix])
    scale = float(fields.get("BSCALE", "1").replace("D", "E"))
    zero = float(fields.get("BZERO", "0").replace("D", "E"))
    if not math.isfinite(scale) or not math.isfinite(zero):
        raise ValueError("Invalid FITS image scale.")
    blank = int(fields["BLANK"]) if bitpix > 0 and "BLANK" in fields else None
    step = max(1, math.ceil(max(width, height) / 320))
    size = width * item.size
    start = stream.tell() + plane * height * size
    pixels = []
    for y in range(0, height, step):
        stream.seek(start + y * size)
        row = stream.read(size)
        if len(row) != size:
            raise ValueError("Incomplete FITS image.")
        for x in range(0, width, step):
            value = item.unpack_from(row, x * item.size)[0]
            scaled = value * scale + zero
            pixels.append(scaled if value != blank and math.isfinite(scaled) else None)
    return {"pixels": pixels, "step": step, "width": width, "height": height}


def fits(stream, size, message):
    if size > 512 * 1024 * 1024:
        raise ValueError("Choose a FITS file up to 512 MiB.")
    selected = message.get("hdu")
    plane = message.get("plane", 0)
    if (selected is not None and type(selected) is not int) or type(plane) is not int:
        raise ValueError("Choose a valid HDU and plane.")
    units = []
    first_image = None
    while stream.tell() < size:
        index = len(units)
        if index >= 128:
            raise ValueError("Choose a FITS file with up to 128 HDUs.")
        header_offset = stream.tell()
        fields, cards = header(stream)
        if not index and (
            fields.get("SIMPLE") != "T" or not cards[0].startswith("SIMPLE  =")
        ):
            raise ValueError("Expected a FITS primary header.")
        if index and "XTENSION" not in fields:
            raise ValueError("Invalid FITS extension.")
        bitpix = int(fields.get("BITPIX", "0"))
        axes = int(fields.get("NAXIS", "-1"))
        if bitpix not in TYPES or not 0 <= axes <= 9 or fields.get("GROUPS") == "T":
            raise ValueError("Unsupported FITS image format.")
        dims = [int(fields.get(f"NAXIS{i + 1}", "-1")) for i in range(axes)]
        extra, groups = int(fields.get("PCOUNT", 0)), int(fields.get("GCOUNT", 1))
        if any(n < 0 for n in dims) or extra < 0 or groups < 1:
            raise ValueError("Invalid FITS dimensions.")
        count = math.prod(dims) if axes else 0
        length = ((count + extra) * groups * abs(bitpix)) // 8
        if stream.tell() + length > size:
            raise ValueError("Incomplete FITS data.")
        kind = fields.get("XTENSION", "PRIMARY")
        image = (
            kind in ("PRIMARY", "IMAGE")
            and axes in (2, 3)
            and count > 0
            and max(dims[:2]) <= 65536
        )
        if image and first_image is None:
            first_image = index
        units.append(
            {
                "name": fields.get("EXTNAME", kind)[:64],
                "header": header_offset,
                "dims": dims,
                "bitpix": bitpix,
                "image": image,
            }
        )
        stream.seek(((length + BLOCK - 1) // BLOCK) * BLOCK, 1)
    if selected is None:
        selected = first_image or 0
    if not 0 <= selected < len(units):
        raise ValueError("Choose a valid FITS HDU.")
    unit = units[selected]
    # Re-read just the chosen header rather than storing every header.
    stream.seek(unit["header"])
    fields, cards = header(stream)
    result = {
        "kind": "fits",
        "hdus": units,
        "hdu": selected,
        "cards": cards,
        "unit": fields.get("BUNIT", ""),
    }
    if unit["image"]:
        width, height, *depth = unit["dims"]
        if not 0 <= plane < (depth[0] if depth else 1):
            raise ValueError("Choose a valid FITS plane.")
        result.update(
            samples(stream, fields, width, height, unit["bitpix"], plane), plane=plane
        )
    return result
