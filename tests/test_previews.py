import json
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


def header(**keywords):
    cards = "".join(
        (
            f"{key:8}= "
            + (str(value) if str(value).startswith("'") else str(value).rjust(20))
        ).ljust(80)
        for key, value in keywords.items()
    )
    return (cards + "END").ljust(2880).encode("ascii")


def cube():
    return (
        header(SIMPLE="T", BITPIX=8, NAXIS=0, EXTEND="T")
        + header(
            XTENSION="'IMAGE   '",
            BITPIX=16,
            NAXIS=3,
            NAXIS1=2,
            NAXIS2=2,
            NAXIS3=2,
            PCOUNT=0,
            GCOUNT=1,
            EXTNAME="'SCI'",
            BSCALE=2,
            BZERO=10,
            BLANK=-99,
            BUNIT="'ADU/s'",
        )
        + struct.pack(">8h", -99, 1, 2, 3, 5, 6, 7, 8).ljust(2880, b"\0")
    )


class Preview(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def request(self, file, action="open", **kwargs):
        service = Path(__file__).resolve().parents[1] / "scripts/study.py"
        return json.loads(
            subprocess.check_output(
                [sys.executable, "-I", "-S", "-B", service],
                cwd=self.root,
                input=json.dumps(dict(path=file, action=action, **kwargs)).encode(),
            )
        )

    def test_image_extension_and_cube(self):
        (self.root / "star.FITS").write_bytes(cube())
        image = self.request("star.FITS")
        self.assertEqual(image["hdu"], 1)
        self.assertEqual(image["hdus"][1]["name"], "SCI")
        self.assertEqual(image["pixels"], [None, 12, 14, 16])
        self.assertEqual(image["unit"], "ADU/s")
        self.assertEqual(self.request("star.FITS", plane=1)["pixels"], [20, 22, 24, 26])
        self.assertNotIn("pixels", self.request("star.FITS", hdu=0))
        self.assertIn("error", self.request("star.FITS", plane=2))
        self.assertIn("error", self.request("star.FITS", action="save"))
        self.assertEqual((self.root / "star.FITS").read_bytes(), cube())

    def test_float_and_subsample(self):
        file = self.root / "image.fit"
        file.write_bytes(
            header(SIMPLE="T", BITPIX=-32, NAXIS=2, NAXIS1=321, NAXIS2=1)
            + struct.pack(">321f", float("nan"), *range(1, 321)).ljust(2880, b"\0")
        )
        image = self.request(file.name)
        self.assertEqual(image["step"], 2)
        self.assertEqual(image["pixels"], [None, *range(2, 321, 2)])
        file.write_bytes(file.read_bytes()[:2900])
        self.assertIn("error", self.request(file.name))
        file.write_bytes(b"not fits")
        self.assertIn("error", self.request(file.name))

    def test_notebook_never_executes_cells_or_html(self):
        path = self.root / "star.ipynb"
        doc = {
            "nbformat": 4,
            "cells": [
                {"cell_type": "markdown", "source": ["# Data\n", "Notes"]},
                {
                    "cell_type": "code",
                    "source": "open('side-effect','w')",
                    "outputs": [
                        {"output_type": "stream", "text": ["OK", "\n"]},
                        {
                            "output_type": "display_data",
                            "data": {"text/html": "<script>unsafe</script>"},
                        },
                        {"output_type": "execute_result", "data": {"text/plain": "42"}},
                    ],
                },
            ],
        }
        path.write_text(json.dumps(doc))
        result = self.request(path.name)
        self.assertEqual(result["cells"][0]["source"], "# Data\nNotes")
        self.assertEqual(result["cells"][1]["output"], "OK\n\n[Rich output hidden]\n42")
        self.assertTrue(result["cells"][1]["hiddenOutput"])
        self.assertFalse((self.root / "side-effect").exists())
        self.assertIn("error", self.request(path.name, action="save"))
        path.write_text('{"nbformat":3}')
        self.assertIn("error", self.request(path.name))
