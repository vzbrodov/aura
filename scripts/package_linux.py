"""Build the Linux x86-64 desktop app and package it for Debian and Fedora."""

import argparse
import hashlib
import os
import re
import shutil
import subprocess
import tempfile
from contextlib import ExitStack, contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TREE = ROOT / "build/harness"
DESKTOP = TREE / "apps/desktop"
APP = DESKTOP / ".desktop-build/targets/linux-x64/unsigned-artifacts/linux-unpacked"
CONFIG = ROOT / "packaging/linux"
OUTPUT = ROOT / "build/packages"
# Include only the files the installed research command needs.
RESEARCH = (
    "aura_papers.py",
    "scripts/study.py",
    "scripts/project.py",
    "scripts/preview.py",
    "scripts/launch.py",
    "scripts/cells.py",
    "scripts/cells.jl",
    "scripts/notebook.py",
    "examples/period/flux.csv",
    "examples/period/light-curve.ipynb",
    "examples/period/period.py",
    "examples/period/period.jl",
    "skills/check-result/SKILL.md",
    "skills/review-period/SKILL.md",
    "skills/check-sources/SKILL.md",
    "ui/report.html",
    "ui/research.js",
)


def version_number(value):
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", value):
        raise ValueError("Use a version like 0.1.0.")
    return value


@contextmanager
def configure(desktop, version):
    """Set the installer identity in the prepared copy. Keep workspace versions intact."""
    version_number(version)
    edits = {
        "scripts/desktop-package-environment.mjs": (
            (
                r"DSH_DESKTOP_APP_ID: '[^']+'",
                "DSH_DESKTOP_APP_ID: 'io.github.vzbrodov.aura'",
            ),
        ),
        "scripts/electron-builder-config.mjs": (
            (r"executableName: '[^']+'", "executableName: 'aura'"),
            (r"protocols: \[\{ name: 'AURA', schemes: \['dsh'\] \}\]", "protocols: []"),
            (
                r"\.\.\.buildVersion === productVersion \? \{\} : \{ version: buildVersion \}",
                f"version: '{version}'",
            ),
        ),
        "scripts/desktop-build-paths.mjs": (
            (r"windows \? 'AURA.exe' : '[^']+'", "windows ? 'AURA.exe' : 'aura'"),
        ),
        "src/main.ts": (
            (
                r" else if \(app.isPackaged \|\| process.env.DSH_DESKTOP_DEV_APP === '1'\) app.setAsDefaultProtocolClient\('dsh'\)",
                "",
            ),
        ),
    }
    with ExitStack() as restore:
        for name, replacements in edits.items():
            path = desktop / name
            text = path.read_text()
            restore.callback(path.write_text, text)
            for pattern, replacement in replacements:
                text, count = re.subn(pattern, replacement, text)
                if count != 1:
                    raise ValueError(f"Check the Linux package settings in {name}.")
            path.write_text(text)
        yield


def stage(app, root, tree):
    for name in ("aura", "chrome-sandbox", "resources/app.asar"):
        item = app / name
        if not item.is_file() or item.is_symlink() or not item.stat().st_size:
            raise ValueError(f"Missing desktop file: {name}")
    installed = root / "opt/aura"
    shutil.copytree(app, installed, symlinks=True)
    # Package managers install the Chromium sandbox helper as root.
    (installed / "chrome-sandbox").chmod(0o4755)

    def install(source, target, mode=0o644):
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        target.chmod(mode)

    for name in ("LICENSE", "CREDITS.md", *RESEARCH):
        install(ROOT / name, installed / name)
    for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
        install(tree / name, installed / "licenses" / name)
    install(CONFIG / "aura", root / "usr/bin/aura", 0o755)
    install(CONFIG / "aura.desktop", root / "usr/share/applications/aura.desktop")
    install(
        ROOT / "ui/icons/aura-512.png",
        root / "usr/share/icons/hicolor/512x512/apps/aura.png",
    )
    command = installed / "aura.py"
    command.write_bytes(b"#!/usr/bin/python3\n" + (ROOT / "aura.py").read_bytes())
    command.chmod(0o755)
    (root / "usr/bin/aura-run").symlink_to("../../opt/aura/aura.py")


def package(version):
    version_number(version)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    deb = OUTPUT / "aura-linux-amd64.deb"
    rpm = OUTPUT / "aura-linux-x86_64.rpm"
    with tempfile.TemporaryDirectory(dir=OUTPUT) as scratch:
        work = Path(scratch)
        root = work / "root"
        stage(APP, root, TREE)
        subprocess.run(
            ["desktop-file-validate", root / "usr/share/applications/aura.desktop"],
            check=True,
        )
        subprocess.run(
            [
                "rpmbuild",
                "-bb",
                "--define",
                f"_topdir {work}",
                "--define",
                f"aura_version {version}",
                "--define",
                f"aura_root {root}",
                CONFIG / "aura.spec",
            ],
            check=True,
        )
        (work / f"RPMS/x86_64/aura-ide-{version}-1.x86_64.rpm").replace(rpm)
        (root / "DEBIAN").mkdir()
        (root / "DEBIAN/control").write_text(
            (CONFIG / "control").read_text().replace("@VERSION@", version)
        )
        subprocess.run(
            ["dpkg-deb", "--root-owner-group", "-Zzstd", "-z3", "--build", root, deb],
            check=True,
        )

    with (OUTPUT / "SHA256SUMS").open("w") as sums:
        for path in (deb, rpm):
            if not 0 < path.stat().st_size < 2**31:
                raise ValueError(f"Check the release file size of {path.name}.")
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            sums.write(f"{digest}  {path.name}\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", type=version_number)
    args = parser.parse_args()
    if not (TREE / "AURA-LICENSE").is_file():
        parser.error("Prepare AURA and install its dependencies first.")
    with configure(DESKTOP, args.version):
        subprocess.run(
            [
                "pnpm",
                "--dir",
                "apps/desktop",
                "run",
                "package:linux:x64:local",
                "--",
                "--dir",
            ],
            cwd=TREE,
            env=dict(os.environ, DSH_TELEMETRY_DISABLED="1"),
            check=True,
        )
    package(args.version)
