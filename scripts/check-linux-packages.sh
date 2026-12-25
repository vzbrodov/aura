#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../build/packages"
version=${1:?Pass the AURA version}
deb=aura-linux-amd64.deb
rpm=aura-linux-x86_64.rpm
sha256sum --check SHA256SUMS
test "$(dpkg-deb -f "$deb" Package)" = aura-ide
test "$(dpkg-deb -f "$deb" Architecture)" = amd64
test "$(dpkg-deb -f "$deb" Version)" = "$version-1"
test "$(rpm -qp --queryformat '%{NAME}-%{VERSION}-%{RELEASE}.%{ARCH}' "$rpm")" = "aura-ide-$version-1.x86_64"

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir "$scratch/rpm"
dpkg-deb -x "$deb" "$scratch/deb"
rpm2cpio "$rpm" | (cd "$scratch/rpm" && cpio --quiet -id --no-absolute-filenames)
for root in "$scratch/deb" "$scratch/rpm"; do
  test -x "$root/usr/bin/aura"
  test -x "$root/opt/aura/aura"
  test -s "$root/opt/aura/resources/app.asar"
  test -s "$root/opt/aura/CREDITS.md"
  test -s "$root/opt/aura/licenses/THIRD_PARTY_NOTICES.md"
  desktop-file-validate "$root/usr/share/applications/aura.desktop"
  "$root/usr/bin/aura-run" demo "$root/study"
  test -s "$root/study/.aura/report.html"
  test -s "$root/study/light-curve.ipynb"
  test -s "$root/study/data/stars.fits"
  (cd "$root/study" && python3 -I -S -B "$root/opt/aura/scripts/study.py" <<<'{"action":"project","path":"","op":"install","name":"review-period"}') |
    python3 -c 'import json, sys; assert any(s["name"] == "review-period" and s["enabled"] for s in json.load(sys.stdin)["skills"])'
  test -s "$root/opt/aura/skills/check-sources/SKILL.md"
  test -s "$root/opt/aura/scripts/launch.py"
  test -s "$root/opt/aura/scripts/cells.jl"
  printf 'eCA9IDM=\neCAqIDQ=\n' | python3 -I -u "$root/opt/aura/scripts/cells.py" |
    python3 -c 'import sys; assert sys.stdin.readlines()[1].split("\t")[2] == "MTI="'
  (cd "$root/study" && python3 -I -S -B "$root/opt/aura/scripts/study.py" <<<'{"action":"open","path":"data/stars.fits"}') |
    python3 -c 'import json, sys; assert json.load(sys.stdin)["width"] == 96'
  "$root/usr/bin/aura-run" papers "$root/study" add "Test paper" --year 2026
  "$root/usr/bin/aura-run" papers "$root/study" bibtex | grep -F 'Test paper'
done
