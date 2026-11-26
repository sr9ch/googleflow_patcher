#!/usr/bin/env python3
"""Build unpacked and distributable Flow Local Patcher packages.

The build is intentionally dependency-free: Python 3.9+ is enough.  Both
packages share src/patch.js and the icons in assets/icons.  Archive timestamps
are fixed so two builds from the same sources produce identical bytes.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import NoReturn

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SRC = ROOT / "src"
ASSETS = ROOT / "assets"
ICON_SIZES = (16, 32, 48, 128)
FIXED_TIME = (1980, 1, 1, 0, 0, 0)


def fail(message: str) -> NoReturn:
    print(f"build: {message}", file=sys.stderr)
    raise SystemExit(1)


def read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        fail(f"cannot read {path.relative_to(ROOT)}: {exc}")


def validate_manifest(platform: str, manifest: dict, version: str) -> None:
    where = f"platforms/{platform}/manifest.json"
    if manifest.get("manifest_version") != 3:
        fail(f"{where}: manifest_version must be 3")
    if manifest.get("version") != version:
        fail(f"{where}: version must be {version}, got {manifest.get('version')!r}")

    expected_background = (
        {"service_worker": "background.js"}
        if platform == "chromium"
        else {"scripts": ["patch.js", "background.js"]}
    )
    if manifest.get("background") != expected_background:
        fail(f"{where}: unexpected background entry")

    icons = manifest.get("icons", {})
    for size in ICON_SIZES:
        if icons.get(str(size)) != f"icons/icon{size}.png":
            fail(f"{where}: icons[{size}] must be icons/icon{size}.png")

    action_icons = manifest.get("action", {}).get("default_icon", {})
    for size in ICON_SIZES:
        if action_icons.get(str(size)) != f"icons/icon{size}.png":
            fail(f"{where}: action.default_icon[{size}] must be icons/icon{size}.png")

    if platform == "firefox":
        gecko = manifest.get("browser_specific_settings", {}).get("gecko", {})
        if not gecko.get("id"):
            fail(f"{where}: browser_specific_settings.gecko.id is required")


def copy_runtime(platform: str, target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "src" / "patch.js", target / "patch.js")
    shutil.copy2(ROOT / "platforms" / platform / "background.js", target / "background.js")
    shutil.copy2(ROOT / "platforms" / platform / "manifest.json", target / "manifest.json")

    icons_dir = target / "icons"
    icons_dir.mkdir(exist_ok=True)
    for size in ICON_SIZES:
        source = ASSETS / "icons" / f"icon{size}.png"
        if not source.is_file():
            fail(f"missing icon: {source.relative_to(ROOT)}")
        shutil.copy2(source, icons_dir / f"icon{size}.png")


def zip_directory(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    files = sorted(path for path in source.rglob("*") if path.is_file())
    with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in files:
            relative = path.relative_to(source).as_posix()
            info = zipfile.ZipInfo(relative, date_time=FIXED_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3  # Unix, for stable external_attr values
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes())


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check_javascript() -> None:
    node = shutil.which("node")
    if not node:
        print("build: node not found; skipping JavaScript syntax check", file=sys.stderr)
        return
    files = [
        SRC / "patch.js",
        ROOT / "platforms" / "chromium" / "background.js",
        ROOT / "platforms" / "firefox" / "background.js",
    ]
    for path in files:
        result = subprocess.run([node, "--check", str(path)], capture_output=True, text=True)
        if result.returncode != 0:
            fail(f"node --check failed for {path.relative_to(ROOT)}:\n{result.stderr}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-clean", action="store_true", help="keep the existing dist/ directory")
    parser.add_argument("--no-zip", action="store_true", help="build unpacked directories only")
    parser.add_argument("--check-only", action="store_true", help="validate sources without writing dist/")
    args = parser.parse_args()

    chromium_manifest = read_json(ROOT / "platforms" / "chromium" / "manifest.json")
    firefox_manifest = read_json(ROOT / "platforms" / "firefox" / "manifest.json")
    version = chromium_manifest.get("version")
    if not isinstance(version, str) or not version:
        fail("chromium manifest has no version")
    if firefox_manifest.get("version") != version:
        fail("Chromium and Firefox manifests must have the same version")
    validate_manifest("chromium", chromium_manifest, version)
    validate_manifest("firefox", firefox_manifest, version)

    if not (SRC / "patch.js").is_file():
        fail("missing src/patch.js")

    check_javascript()
    if args.check_only:
        print(f"build: sources OK, version {version}")
        return 0

    if DIST.exists() and not args.no_clean:
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True, exist_ok=True)

    chromium_dir = DIST / "chromium"
    firefox_dir = DIST / "firefox"
    copy_runtime("chromium", chromium_dir)
    copy_runtime("firefox", firefox_dir)

    archives: list[Path] = []
    if not args.no_zip:
        chromium_zip = DIST / f"flow-local-patcher-chromium-{version}.zip"
        firefox_xpi = DIST / f"flow-local-patcher-firefox-{version}.xpi"
        zip_directory(chromium_dir, chromium_zip)
        zip_directory(firefox_dir, firefox_xpi)
        archives.extend([chromium_zip, firefox_xpi])

    lines = []
    for archive in archives:
        lines.append(f"{sha256(archive)}  {archive.name}")
    if lines:
        (DIST / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"build: version {version}")
    print(f"  unpacked Chromium: {chromium_dir.relative_to(ROOT)}")
    print(f"  unpacked Firefox:  {firefox_dir.relative_to(ROOT)}")
    for archive in archives:
        print(f"  {archive.relative_to(ROOT)}  {archive.stat().st_size} bytes")
    if lines:
        print(f"  {DIST.relative_to(ROOT) / 'SHA256SUMS'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
