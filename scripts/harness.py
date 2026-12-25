"""Build the AURA shell from the pinned DeepSeek Harness source."""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "vendor/harness"
BUILD = ROOT / "build/harness"
PIN = "e018ed8b99eca2bef24dcd5299146e4e9ab002c4"


def check_source():
    if not (SOURCE / ".git").exists():
        subprocess.run(
            [
                "git",
                "submodule",
                "update",
                "--init",
                "--depth",
                "1",
                "--",
                "vendor/harness",
            ],
            cwd=ROOT,
            check=True,
        )
    revision = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=SOURCE, text=True
    )
    if revision.strip() != PIN:
        raise ValueError(
            f"Expected DeepSeek Harness commit {PIN}. Check vendor/harness."
        )


def apply_aura(tree):
    for notice in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
        if not (tree / notice).is_file():
            raise ValueError(f"Missing upstream file: {notice}")
    desktop = tree / "apps/desktop/package.json"
    package = json.loads(desktop.read_text(encoding="utf-8"))
    if package.get("name") != "@deepseek-ai/dsh-desktop":
        raise ValueError("Unknown desktop package.")
    package.update(
        productName="AURA",
        desktopName="aura.desktop",
        description="A scientific IDE for local research projects",
    )
    desktop.write_text(
        json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    web = tree / "apps/web"
    index = web / "index.html"
    html = index.read_text(encoding="utf-8")
    if "</head>" not in html or "</body>" not in html:
        raise ValueError("Unknown web entry page.")
    html = re.sub(
        r"<title\b[^>]*>.*?</title>", "", html, flags=re.IGNORECASE | re.DOTALL
    )
    html = html.replace("</head>", "<title>AURA · Scientific IDE</title>\n</head>", 1)
    html = html.replace(
        "</body>",
        '<script type="module" src="./aura-research.js"></script>\n</body>',
        1,
    )
    index.write_text(html, encoding="utf-8")
    shutil.copyfile(ROOT / "ui/research.js", web / "aura-research.js")
    shutil.copyfile(ROOT / "LICENSE", tree / "AURA-LICENSE")
    shutil.copyfile(ROOT / "THIRD_PARTY_NOTICES.md", tree / "AURA-NOTICES.md")


def prepare():
    if BUILD.exists():
        raise ValueError(
            "Move build/harness to a new path before preparing a fresh copy."
        )
    check_source()
    BUILD.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD.parent) as scratch:
        archive = Path(scratch) / "harness.tar"
        subprocess.run(
            ["git", "archive", "--format=tar", "-o", str(archive), PIN],
            cwd=SOURCE,
            check=True,
        )
        tree = Path(scratch) / "source"
        with tarfile.open(archive) as tar:
            tar.extractall(tree, filter="data")
        apply_aura(tree)
        tree.rename(BUILD)
    print(BUILD)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "install", "web", "desktop"))
    action = parser.parse_args().action
    if action == "prepare":
        return prepare()
    if not (BUILD / "AURA-LICENSE").is_file():
        parser.error("Run python3 scripts/harness.py prepare first.")
    pnpm = ["pnpm"] if shutil.which("pnpm") else ["corepack", "pnpm"]
    home = Path.home() / ".aura" / "harness"
    env = dict(
        os.environ,
        DSH_HOME=str(home),
        DSH_DESKTOP_USER_DATA_DIR=str(home / "browser"),
        DSH_DESKTOP_OPEN_DEVTOOLS="0",
    )

    def execute(*args):
        subprocess.run([*pnpm, *args], cwd=BUILD, env=env, check=True)

    if action == "install":
        execute("install", "--frozen-lockfile")
    elif action == "desktop":
        execute("--filter", "@deepseek-ai/dsh-desktop", "exec", "install-electron")
        execute("run", "dev:desktop")
    else:
        execute("run", "build")
        execute("dsh", "web")


if __name__ == "__main__":
    try:
        main()
    except (
        OSError,
        ValueError,
        subprocess.CalledProcessError,
        tarfile.TarError,
    ) as error:
        sys.exit(f"AURA: {error}")
