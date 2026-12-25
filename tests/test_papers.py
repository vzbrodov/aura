import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import aura
import aura_papers as papers

ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry><id>http://arxiv.org/abs/2401.00123v2</id>
    <title>Stars &amp; dust</title><published>2024-01-15T00:00:00Z</published>
    <author><name>A. Reader</name></author><arxiv:doi>10.1234/Dust</arxiv:doi>
  </entry></feed>"""
CROSSREF = {
    "message": {
        "items": [
            {
                "title": ["Dust &amp; stars"],
                "author": [{"given": "Alice", "family": "Reader"}],
                "type": "journal-article",
                "volume": "3",
                "issue": "2",
                "page": "7-12",
                "DOI": "10.1234/dust",
                "published": {"date-parts": [[2025, 1]]},
                "container-title": ["Star Journal"],
            }
        ]
    }
}
ADS = {
    "response": {
        "docs": [
            {
                "title": ["Stars and dust"],
                "year": "2024",
                "author": ["Reader, A."],
                "bibcode": "2024A...00123R",
                "identifier": ["arXiv:2401.00123"],
            }
        ]
    }
}
PDF = b"%PDF-1.4\n%%EOF\n"


class Papers(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.study = self.base / "Star field"
        self.study.mkdir()
        aura.attach(self.study)
        env = patch.dict(
            os.environ,
            {"XDG_CACHE_HOME": str(self.base / "cache"), "ADS_API_TOKEN": ""},
        )
        env.start()
        self.addCleanup(env.stop)

    def cli(self, *args):
        out = io.StringIO()
        with (
            patch("sys.argv", ["aura.py", "papers", str(self.study), *args]),
            redirect_stdout(out),
        ):
            self.assertEqual(aura.main(), 0)
        return out.getvalue()

    def test_search_save_and_merge_three_sources(self):
        with patch.object(
            papers,
            "fetch",
            side_effect=[ATOM, PDF, json.dumps(CROSSREF), json.dumps(ADS)],
        ) as fetch:
            self.assertIn("Stars & dust", self.cli("search", "stellar dust"))
            self.assertEqual(
                parse_qs(urlsplit(fetch.call_args.args[0]).query)["search_query"],
                ["all:stellar AND all:dust"],
            )
            key = self.cli("save", "1", "--pdf").split()[0]
            self.assertEqual(
                fetch.call_args.args[0], "https://arxiv.org/pdf/2401.00123v2"
            )
            self.assertEqual((self.study / f"papers/{key}.pdf").read_bytes(), PDF)
            self.cli("search", "dust", "--source", "crossref")
            self.assertIn("query.bibliographic=dust", fetch.call_args.args[0])
            self.assertIn(key, self.cli("save", "1"))
            os.environ["ADS_API_TOKEN"] = "local-test-value"
            self.cli("search", "title:dust", "--source", "ads")
            self.assertEqual(fetch.call_args.args[1], "local-test-value")
            self.assertNotIn("local-test-value", fetch.call_args.args[0])
            self.assertIn(key, self.cli("save", "1"))
        rows = papers.library(self.study)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["ads"], "2024A...00123R")
        self.assertEqual(rows[0]["year"], "2025")
        self.assertEqual(rows[0]["key"], key)
        self.assertEqual(rows[0]["pdf"], f"papers/{key}.pdf")
        bib = self.cli("bibtex")
        for value in (
            "@article{" + key,
            r"Dust \& stars",
            "journal = {Star Journal}",
            "eprint = {2401.00123v2}",
            "pages = {7-12}",
        ):
            self.assertIn(value, bib)
        for path in (self.study / ".aura").glob("*.json"):
            self.assertNotIn("local-test-value", path.read_text())

    def test_lost_or_invalid_search_cannot_save_an_old_result(self):
        with patch.object(papers, "fetch", return_value=ATOM) as fetch:
            self.cli("search", "arXiv:2401.00123")
            self.assertIn("id_list=2401.00123", fetch.call_args.args[0])
            with self.assertRaisesRegex(ValueError, "three seconds"):
                self.cli("search", "again")
            with self.assertRaisesRegex(ValueError, "Search for papers"):
                self.cli("save", "1")
            with self.assertRaisesRegex(ValueError, "ADS_API_TOKEN"):
                self.cli("search", "sky", "--source", "ads")
            self.assertEqual(fetch.call_count, 1)
        with (
            patch.object(papers, "fetch", return_value=b"<html>"),
            self.assertRaisesRegex(ValueError, "catalog response"),
        ):
            self.cli("search", "sky", "--source", "crossref")

    def test_offline_pdf_and_bibtex(self):
        path = self.base / "source.pdf"
        path.write_bytes(PDF)
        with patch.object(papers, "fetch", side_effect=AssertionError("offline")):
            key = self.cli(
                "add",
                "Цефеиды & stars_1",
                "--author",
                "Hill, A.",
                "--year",
                "2021",
                "--file",
                str(path),
            ).split()[0]
            self.assertIn(key, self.cli())
            self.assertIn(r"Цефеиды \& stars\_1", self.cli("bibtex"))
            path.write_bytes(b"%PDF-changed\n%%EOF")
            with self.assertRaisesRegex(ValueError, "already exists"):
                self.cli("pdf", key, "--file", str(path))
            self.assertEqual((self.study / f"papers/{key}.pdf").read_bytes(), PDF)

    def test_wrong_pdf_and_symlinks(self):
        candidate = self.base / "file.pdf"
        candidate.write_bytes(b"<html>not a paper</html>")
        with self.assertRaisesRegex(ValueError, "complete PDF"):
            self.cli("add", "Not a PDF", "--file", str(candidate))
        self.assertEqual(papers.library(self.study), [])
        (self.study / "papers").rmdir()
        (self.study / "papers").symlink_to(self.base)
        candidate.write_bytes(PDF)
        with self.assertRaisesRegex(ValueError, "regular papers folder"):
            self.cli("add", "A study", "--file", str(candidate))
        self.assertEqual(list(self.base.glob("*.pdf")), [candidate])
        with self.assertRaisesRegex(ValueError, "arXiv ID"):
            papers.paper("Bad", [], 2024, arxiv="../other")

    def test_damaged_library_is_preserved(self):
        path = self.study / ".aura/papers.json"
        path.write_text("incomplete")
        with self.assertRaisesRegex(ValueError, "Cannot read"):
            self.cli("add", "Another study")
        self.assertEqual(path.read_text(), "incomplete")

    def test_redirect_cannot_forward_ads_header(self):
        req = papers.Request("https://api.adsabs.harvard.edu/v1/search/query")
        with self.assertRaisesRegex(ValueError, "different site"):
            papers.CatalogRedirect().redirect_request(
                req, None, 302, "", {}, "https://example.org/"
            )

    def test_panel_keeps_cli_results_and_saves_selected_pdf(self):
        cli_results = self.study / ".aura/paper-search.json"
        cli_results.write_text("[]")
        request = {"action": "search", "source": "ads", "query": "title:stars"}
        with (
            patch.dict(os.environ, ADS_API_TOKEN="private-test-value"),
            patch.object(
                papers, "fetch", side_effect=[json.dumps(ADS), PDF, json.dumps(ADS)]
            ) as fetch,
        ):
            result = papers.panel_request(self.study, request)
            self.assertNotIn("private-test-value", json.dumps(result))
            row = result["results"][0]
            self.assertFalse(row["saved"])
            self.assertEqual(papers.library(self.study), [])
            saved = papers.panel_request(
                self.study,
                {
                    "action": "save",
                    "id": row["id"],
                    "pdf": True,
                    "file": "/not-a-client-option.pdf",
                    "url": "https://example.org/",
                },
            )["saved"]
            self.assertEqual(
                fetch.call_args.args[0], "https://arxiv.org/pdf/2401.00123"
            )
            self.assertEqual((self.study / saved["pdf"]).read_bytes(), PDF)
            again = papers.panel_request(self.study, request)["results"][0]
            self.assertEqual(again["saved"], saved["key"])
            self.assertTrue(again["pdf"])
        self.assertEqual(cli_results.read_text(), "[]")

    def test_panel_rejects_stale_selection_and_other_projects(self):
        other = self.base / "Other"
        other.mkdir()
        papers.start_project(other)
        request = {"action": "search", "source": "crossref", "query": "dust"}
        with patch.object(papers, "fetch", return_value=json.dumps(CROSSREF)):
            row = papers.panel_request(self.study, request)["results"][0]
        selection = {"action": "save", "id": row["id"], "pdf": False}
        with self.assertRaisesRegex(ValueError, "Search again"):
            papers.panel_request(other, selection)
        with patch.object(
            papers, "fetch", return_value=json.dumps({"message": {"items": []}})
        ):
            papers.panel_request(self.study, request)
        with self.assertRaisesRegex(ValueError, "Search again"):
            papers.panel_request(self.study, selection)
        self.assertEqual(papers.library(self.study), [])

    def test_panel_requires_explicit_setup_and_refuses_linked_store(self):
        empty = self.base / "Plain"
        empty.mkdir()
        self.assertTrue(papers.panel_request(empty, {"action": "status"})["needsSetup"])
        self.assertEqual(list(empty.iterdir()), [])
        with self.assertRaises(ValueError):
            papers.panel_request(empty, {"action": "add", "title": "Test"})
        (empty / ".aura").symlink_to(self.study / ".aura")
        with self.assertRaises(ValueError):
            papers.panel_request(empty, {"action": "add", "title": "Test"})
        with self.assertRaises(FileExistsError):
            papers.panel_request(empty, {"action": "init"})
        self.assertEqual(papers.library(self.study), [])
