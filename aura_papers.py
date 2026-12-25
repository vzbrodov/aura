"""Search public catalogs and keep a small reading list in one AURA project."""

import hashlib
import http.client
import json
import os
import re
import sys
import time
import unicodedata
import uuid
import xml.etree.ElementTree as ET
from contextlib import contextmanager
from html import unescape
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

AGENT = "AURA/0.2 (https://github.com/vzbrodov/aura)"
ARXIV = r"(?:[0-9]{4}\.[0-9]{4,5}|[a-zA-Z][a-zA-Z.\-]*/[0-9]{7})(?:v[0-9]+)?"
MAX_PDF = 64 * 1024 * 1024


def write_atomic(target, text):
    temporary = target.with_name(f".{target.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_text(text, encoding="utf-8")
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


class CatalogRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Never send an ADS credential or a download request to another host.
        target = urlsplit(newurl)
        if target.scheme != "https" or target.netloc != urlsplit(req.full_url).netloc:
            raise ValueError("The catalog redirected to a different site.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url, token=None, limit=4 * 1024 * 1024):
    headers = {"User-Agent": AGENT}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        with build_opener(CatalogRedirect()).open(
            Request(url, headers=headers), timeout=25
        ) as reply:
            data = reply.read(limit + 1)
    except HTTPError as exc:
        if exc.code == 429:
            raise ValueError("Too many searches. Wait and try again.") from exc
        raise ValueError(f"The catalog returned HTTP {exc.code}.") from exc
    except (URLError, OSError, http.client.HTTPException) as exc:
        raise ValueError("Could not reach the catalog. Check your connection.") from exc
    if len(data) > limit:
        raise ValueError("The file is too large.")
    return data


def clean(value):
    return " ".join(re.sub(r"[\x00-\x1f\x7f-\x9f]", " ", str(value or "")).split())


def first(values):
    return values[0] if values else ""


def paper(
    title,
    authors,
    year,
    *,
    doi="",
    arxiv="",
    ads="",
    journal="",
    volume="",
    pages="",
    number="",
):
    if not isinstance(authors, list) or not all(
        isinstance(name, str) for name in authors
    ):
        raise ValueError("Check the author list.")
    title = clean(title)
    if not title:
        raise ValueError("A paper needs a title.")
    doi = re.sub(
        r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", clean(doi), flags=re.IGNORECASE
    )
    if doi and not re.fullmatch(r"10\.[0-9]{4,9}/[^\s]+", doi):
        raise ValueError("Check the DOI.")
    if arxiv and not re.fullmatch(ARXIV, arxiv):
        raise ValueError("Check the arXiv ID.")
    if year and not re.fullmatch(r"[0-9]{4}", str(year)):
        raise ValueError("Use four digits for the year.")
    return {
        "title": title,
        "authors": [clean(a) for a in authors if clean(a)],
        "year": clean(year),
        "doi": doi,
        "arxiv": arxiv,
        "ads": clean(ads),
        "journal": clean(journal),
        "volume": clean(volume),
        "number": clean(number),
        "pages": clean(pages),
    }


def parse_arxiv(data):
    root = ET.fromstring(data)
    if root.tag != "{http://www.w3.org/2005/Atom}feed":
        raise ValueError("Expected an arXiv feed.")
    for entry in root.findall("{*}entry"):
        identifier = entry.findtext("{*}id", "").split("/abs/")[-1]
        yield paper(
            entry.findtext("{*}title"),
            [a.text for a in entry.findall("{*}author/{*}name")],
            entry.findtext("{*}published", "")[:4],
            doi=entry.findtext("{*}doi", ""),
            arxiv=identifier,
        )


def parse_crossref(data):
    for item in json.loads(data)["message"]["items"]:
        if not first(item.get("title")):
            continue

        def plain(text):
            return unescape(re.sub(r"<[^>]+>", "", text))

        authors = [
            a.get("name") or ", ".join(filter(None, (a.get("family"), a.get("given"))))
            for a in item.get("author", [])
        ]
        date = item.get("published") or item.get("issued") or {}
        yield paper(
            plain(item["title"][0]),
            authors,
            first(first(date.get("date-parts"))),
            doi=item["DOI"],
            journal=plain(first(item.get("container-title")))
            if item.get("type") == "journal-article"
            else "",
            volume=item.get("volume"),
            number=item.get("issue"),
            pages=item.get("page"),
        )


def parse_ads(data):
    for item in json.loads(data)["response"]["docs"]:
        if not first(item.get("title")):
            continue
        arxiv = next(
            (
                v[6:]
                for v in item.get("identifier", [])
                if v.lower().startswith("arxiv:") and re.fullmatch(ARXIV, v[6:])
            ),
            "",
        )
        yield paper(
            item["title"][0],
            item.get("author", []),
            item.get("year"),
            doi=first(item.get("doi")),
            ads=item["bibcode"],
            journal=item.get("pub"),
            volume=item.get("volume"),
            number=item.get("issue"),
            pages=first(item.get("page")),
            arxiv=arxiv,
        )


def search(source, query, limit):
    query = clean(query)
    if not query or len(query) > 500 or not 1 <= limit <= 30:
        raise ValueError("Use a short search and ask for 1 to 30 results.")
    token = None
    if source == "arxiv":
        url = "https://export.arxiv.org/api/query?"
        term = query.removeprefix("arXiv:")
        params = (
            {"id_list": term}
            if re.fullmatch(ARXIV, term)
            else {"search_query": " AND ".join("all:" + word for word in query.split())}
        )
        params["max_results"] = limit
        parse = parse_arxiv
    elif source == "crossref":
        url = "https://api.crossref.org/works?"
        params = {"query.bibliographic": query, "rows": limit}
        parse = parse_crossref
    elif source == "ads":
        token = os.getenv("ADS_API_TOKEN", "").strip()
        if not token or not token.isascii() or not token.isprintable():
            raise ValueError("Set ADS_API_TOKEN to search NASA ADS.")
        url = "https://api.adsabs.harvard.edu/v1/search/query?"
        params = {
            "q": query,
            "rows": limit,
            "fl": "bibcode,title,author,year,doi,identifier,pub,volume,issue,page",
        }
        parse = parse_ads
    else:
        raise ValueError("Choose arxiv, crossref or ads.")
    data = fetch(url + urlencode(params), token)
    try:
        return list(parse(data))[:limit]
    except (
        ET.ParseError,
        ValueError,
        TypeError,
        KeyError,
        IndexError,
        AttributeError,
    ) as exc:
        raise ValueError(
            "Could not read the catalog response. Check your search."
        ) from exc


def identifiers(item):
    ids = set()
    for name in ("doi", "arxiv", "ads"):
        value = item[name].lower()
        if value:
            ids.add(
                (name, re.sub(r"v[0-9]+$", "", value) if name == "arxiv" else value)
            )
    return ids or {
        ("manual", (item["title"].casefold(), tuple(item["authors"]), item["year"]))
    }


def citation_key(item):
    author = first(item["authors"])
    surname = author.split(",")[0] if "," in author else author.split(" ")[-1]
    stem = (
        re.sub("[^a-zA-Z]", "", unicodedata.normalize("NFKD", surname))[:24] or "Paper"
    )
    digest = result_id(item)
    return stem + item["year"] + "_" + digest[:8]


def link(item):
    if item["doi"]:
        return "https://doi.org/" + quote(item["doi"])
    if item["arxiv"]:
        return "https://arxiv.org/abs/" + item["arxiv"]
    if item["ads"]:
        return (
            "https://ui.adsabs.harvard.edu/abs/"
            + quote(item["ads"], safe="")
            + "/abstract"
        )
    return ""


def bibtex(item):
    def escape(value):
        special = {
            "\\": r"\textbackslash{}",
            "^": r"\textasciicircum{}",
            "~": r"\textasciitilde{}",
        }
        return "".join(special.get(c, "\\" + c if c in "&%$#_{}" else c) for c in value)

    kind = "article" if item["journal"] else "misc"
    fields = {
        "title": item["title"],
        "author": " and ".join(item["authors"]),
        "year": item["year"],
        "journal": item["journal"],
        "volume": item["volume"],
        "number": item["number"],
        "pages": item["pages"],
        "doi": item["doi"],
        "eprint": item["arxiv"],
        "archivePrefix": "arXiv" if item["arxiv"] else "",
        "url": link(item),
    }
    lines = ["@" + kind + "{" + item["key"] + ","]
    for name, value in fields.items():
        if value:
            text = escape(value)
            if name in ("doi", "url") and not any(c in value for c in "{}\\"):
                text = value
            if name == "title":
                text = "{" + text + "}"
            lines.append(f"  {name} = {{{text}}},")
    return "\n".join([*lines, "}", ""])


def library(project):
    path = project / ".aura/papers.json"
    if not path.exists() and not path.is_symlink():
        return []
    if path.is_symlink():
        raise ValueError("Use a regular papers.json file.")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if data["schema"] != "aura.papers.v1" or not isinstance(data["papers"], list):
            raise ValueError
        for row in data["papers"]:
            if not re.fullmatch(r"[A-Za-z0-9_]+", row["key"]):
                raise ValueError
            record = paper(
                **{
                    k: row[k]
                    for k in (
                        "title",
                        "authors",
                        "year",
                        "journal",
                        "doi",
                        "ads",
                        "arxiv",
                        "volume",
                        "number",
                        "pages",
                    )
                }
            )
            if any(record[k] != row[k] for k in record):
                raise ValueError
            if "pdf" in row and row["pdf"] != f"papers/{row['key']}.pdf":
                raise ValueError
        return data["papers"]
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        raise ValueError(
            "Cannot read .aura/papers.json. Check the file before saving."
        ) from exc


def store(project, rows):
    for row in rows:
        row["url"] = link(row)
        row["bibtex"] = bibtex(row)
    data = {"schema": "aura.papers.v1", "project": project.name, "papers": rows}
    write_atomic(
        project / ".aura/papers.json",
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
    )


def start_project(project):
    """Create the shared indexes without touching existing project files."""
    if not project.is_dir():
        raise ValueError("Choose an existing folder.")
    root = project / ".aura"
    root.mkdir(mode=0o700)
    (root / ".gitignore").write_text("*\n")
    (root / "runs").mkdir()
    store(project, [])
    index = {"schema": "aura.runs.v1", "project": project.name, "runs": []}
    write_atomic(root / "runs.json", json.dumps(index))


def attach_pdf(project, row, file=None):
    folder = project / "papers"
    if folder.is_symlink():
        raise ValueError("Use a regular papers folder in this project.")
    folder.mkdir(exist_ok=True)
    target = folder / (row["key"] + ".pdf")
    if target.exists() or target.is_symlink():
        raise ValueError("The PDF already exists. AURA left it unchanged.")
    if file is not None:
        with Path(file).open("rb") as stream:
            data = stream.read(MAX_PDF + 1)
    elif re.fullmatch(ARXIV, row["arxiv"]):
        data = fetch("https://arxiv.org/pdf/" + row["arxiv"], limit=MAX_PDF)
    else:
        raise ValueError("No arXiv copy found. Use --file to attach a PDF.")
    if (
        len(data) > MAX_PDF
        or not data.startswith(b"%PDF-")
        or b"%%EOF" not in data[-4096:]
    ):
        raise ValueError("Choose a complete PDF up to 64 MiB.")
    # Cancellation must not leave a partial PDF under its final name.
    temp = folder / f".{uuid.uuid4().hex}.tmp"
    try:
        temp.write_bytes(data)
        os.link(temp, target)
    finally:
        temp.unlink(missing_ok=True)
    row["pdf"] = target.relative_to(project).as_posix()


def save(project, item, *, download=False, file=None):
    rows = library(project)
    ids = identifiers(item)
    matches = [r for r in rows if identifiers(r) & ids]
    if len(matches) > 1:
        raise ValueError("This paper matches two saved entries. Check their IDs.")
    if matches:
        row = matches[0]
        published = bool(item["journal"] and not row["journal"])
        for field in item:
            if item[field] and (
                not row[field] or (published and field in ("year", "authors", "title"))
            ):
                row[field] = item[field]
    else:
        row = dict(item, key=citation_key(item))
        if any(r["key"] == row["key"] for r in rows):
            raise ValueError("The citation key is already in use.")
        rows.insert(0, row)
    if download or file:
        attach_pdf(project, row, file)
    store(project, rows)
    return row


def add_commands(sub):
    cmd = sub.add_parser("papers", help="Search and save papers in this project")
    cmd.add_argument("project", type=Path)
    actions = cmd.add_subparsers(dest="operation")
    find = actions.add_parser("search")
    find.add_argument("query")
    find.add_argument("--source", choices=("arxiv", "crossref", "ads"), default="arxiv")
    find.add_argument("--limit", type=int, default=8)
    pick = actions.add_parser("save")
    pick.add_argument("number", type=int)
    pick.add_argument("--pdf", action="store_true")
    manual = actions.add_parser("add")
    manual.add_argument("title")
    manual.add_argument("--author", action="append", default=[])
    manual.add_argument("--year", default="")
    manual.add_argument("--doi", default="")
    pdf = actions.add_parser("pdf")
    for action in (manual, pdf):
        action.add_argument("--file", type=Path)
    pdf.add_argument("key")
    actions.add_parser("bibtex")


@contextmanager
def lock(folder):
    # Keep two local agents from updating the same index at once.
    if os.name != "posix":
        yield
        return
    import fcntl

    fd = os.open(folder, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def catalog_results(source, query, limit):
    if source != "arxiv":
        return search(source, query, limit)
    cache = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "aura"
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = cache / "last-arxiv-search"
    with lock(cache):
        if (
            stamp.exists()
            and not stamp.is_symlink()
            and time.time() - stamp.stat().st_mtime < 3
        ):
            raise ValueError("Wait three seconds between arXiv searches.")
        write_atomic(stamp, "")
        return search(source, query, limit)


def run(project, opt):
    with lock(project / ".aura"):
        run_locked(project, opt)


def run_locked(project, opt):
    cache = project / ".aura/paper-search.json"
    if opt.operation == "search":
        cache.unlink(missing_ok=True)
        results = catalog_results(opt.source, opt.query, opt.limit)
        write_atomic(cache, json.dumps(results))
        for n, row in enumerate(results, 1):
            print(
                f"{n}. {row['title']} ({row['year']})\n   {', '.join(row['authors'][:3])}\n   {link(row)}"
            )
        if not results:
            print("No papers found.")
        return
    if opt.operation == "save":
        if not cache.is_file() or cache.is_symlink():
            raise ValueError("Search for papers in this project first.")
        results = json.loads(cache.read_text())
        if not isinstance(results, list) or not 1 <= opt.number <= len(results):
            raise ValueError("Choose a number from the last search.")
        try:
            item = paper(**results[opt.number - 1])
        except TypeError as exc:
            raise ValueError("Search again to refresh the results.") from exc
        row = save(project, item, download=opt.pdf)
    elif opt.operation == "add":
        row = save(
            project, paper(opt.title, opt.author, opt.year, doi=opt.doi), file=opt.file
        )
    elif opt.operation == "pdf":
        rows = library(project)
        row = next((r for r in rows if r["key"] == opt.key), None)
        if not row:
            raise ValueError("Choose a key from your saved papers.")
        attach_pdf(project, row, opt.file)
        store(project, rows)
    else:
        for row in library(project):
            print(
                bibtex(row)
                if opt.operation == "bibtex"
                else f"{row['key']}  {row['title']}  {row.get('pdf', '')}"
            )
        return
    print(row["key"], row["title"], row.get("pdf", ""))


def result_id(item):
    return hashlib.sha256(json.dumps(item, sort_keys=True).encode()).hexdigest()


def panel_request(project, message):
    """Handle an owner request in the session root chosen by the app."""
    root = project / ".aura"
    runs = root / "runs"
    if not isinstance(message, dict):
        raise TypeError("Invalid paper request.")
    operation = message.get("action")
    if operation == "init":
        start_project(project)
        return {"project": project.name}
    if operation == "status" and not root.exists() and not root.is_symlink():
        return {"project": project.name, "needsSetup": True}
    if not runs.is_dir() or runs.resolve() != runs:
        raise ValueError("Check the .aura folder in this project.")
    if operation == "status":
        return {"project": project.name, "papers": library(project)}
    cache = root / "catalog-results.json"
    if operation == "search":
        source, query = message.get("source"), message.get("query")
        if not isinstance(query, str) or not isinstance(source, str):
            raise ValueError("Enter a search term and choose a catalog.")
        items = catalog_results(source, query, 10)
        # A search must not hold the project lock while waiting on the network.
        with lock(root):
            saved = library(project)
            write_atomic(cache, json.dumps(items))
        results = []
        for item in items:
            ids = identifiers(item)
            match = next((r for r in saved if ids & identifiers(r)), None)
            results.append(
                {
                    "id": result_id(item),
                    "title": item["title"],
                    "authors": item["authors"][:3],
                    "authorCount": len(item["authors"]),
                    "year": item["year"],
                    "journal": item["journal"],
                    "url": link(item),
                    "doi": item["doi"],
                    "arxiv": item["arxiv"],
                    "ads": item["ads"],
                    "saved": match["key"] if match else "",
                    "pdf": bool(match and match.get("pdf")),
                }
            )
        return {"results": results}

    with lock(root):
        if operation == "add":
            values = [
                message.get(key, "") for key in ("title", "authors", "year", "doi")
            ]
            if not all(isinstance(value, str) for value in values):
                raise ValueError("Check the paper details.")
            title, names, year, doi = values
            item = paper(title, names.splitlines(), year, doi=doi)
            return {"saved": save(project, item)}
        if operation != "save" or type(message.get("pdf")) is not bool:
            raise ValueError("Invalid paper request.")
        # The renderer names a result, never a file path or a download URL.
        if (
            cache.is_file()
            and not cache.is_symlink()
            and cache.stat().st_size <= 32 * 1024 * 1024
        ):
            items = json.loads(cache.read_text(encoding="utf-8"))
            if isinstance(items, list):
                for data in items:
                    if result_id(data) == message.get("id"):
                        return {
                            "saved": save(
                                project, paper(**data), download=message["pdf"]
                            )
                        }
        raise ValueError("These results have changed. Search again to save this paper.")


def panel_main():
    try:
        payload = sys.stdin.buffer.read(16385)
        if len(payload) > 16384:
            raise ValueError("Shorten the paper details and try again.")
        answer = panel_request(Path.cwd(), json.loads(payload))
    except (
        TypeError,
        KeyError,
        AttributeError,
        RecursionError,
        json.JSONDecodeError,
        UnicodeError,
    ):
        answer = {"error": "Could not read the paper details. Try again."}
    except ValueError as exc:
        answer = {"error": str(exc)}
    except OSError:
        answer = {
            "error": "Could not update the library. Check the project folder and its permissions."
        }
    print(json.dumps(answer, ensure_ascii=False))


if __name__ == "__main__":
    panel_main()
