# /// script
# requires-python = ">=3.12"
# dependencies = ["mutagen>=1.47", "pyyaml>=6.0", "pillow>=11.0"]
# ///
"""Generate a small, deliberately messy MP3 library for development and E2E tests.

Usage: uv run tools/sample-library/generate.py <library.yaml> <output-dir>
The output directory is deleted and recreated.
"""

from __future__ import annotations

import argparse
import colorsys
import hashlib
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml
from mutagen.id3 import APIC, ID3, TALB, TCMP, TCON, TDRC, TIT2, TPE1, TPE2, TPOS, TRCK
from PIL import Image, ImageDraw

TRACK_SECONDS = 60


FIRST_ADDED = datetime(2026, 1, 1, 12, tzinfo=timezone.utc)


def silent_mp3(path: Path, seconds: int) -> None:
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
            "-t", str(seconds), "-codec:a", "libmp3lame", "-b:a", "32k",
            str(path),
        ],
        check=True,
    )


def cover_jpeg(title: str) -> bytes:
    digest = hashlib.sha1(title.encode("utf-8")).digest()
    r, g, b = (round(c * 255) for c in colorsys.hsv_to_rgb(digest[0] / 255, 0.55, 0.75))
    image = Image.new("RGB", (500, 500), (r, g, b))
    draw = ImageDraw.Draw(image)
    draw.multiline_text((32, 180), title.replace(" ", "\n", 2), fill=(255, 255, 255), font_size=56)
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=85)
    return buffer.getvalue()


def safe_name(value: str) -> str:
    return re.sub(r'[\\/:*?"<>|]', "_", value).strip()


def album_discs(album: dict) -> list[list[dict]]:
    if "discs" in album:
        return [disc["tracks"] for disc in album["discs"]]
    return [album["tracks"]]


def write_tags(
    path: Path,
    album: dict,
    track: dict,
    number: int,
    total: int,
    disc: int,
    disc_count: int,
    cover: bytes | None,
) -> None:
    album_artist = album.get("albumartist")
    tags = ID3()
    tags.add(TIT2(encoding=3, text=track["title"]))
    tags.add(TPE1(encoding=3, text=track.get("artist") or album_artist or ""))
    if album_artist:
        tags.add(TPE2(encoding=3, text=album_artist))
    if album.get("title"):
        tags.add(TALB(encoding=3, text=album["title"]))
    tags.add(TRCK(encoding=3, text=f"{number}/{total}"))
    if disc_count > 1:
        tags.add(TPOS(encoding=3, text=f"{disc}/{disc_count}"))
    if "year" in album:
        tags.add(TDRC(encoding=3, text=str(album["year"])))
    if "genre" in album:
        tags.add(TCON(encoding=3, text=album["genre"]))
    if album.get("compilation"):
        tags.add(TCMP(encoding=3, text="1"))
    if cover is not None:
        tags.add(APIC(encoding=3, mime="image/jpeg", type=3, desc="Cover", data=cover))
    tags.save(path, v2_version=3)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()

    spec = yaml.safe_load(args.spec.read_text(encoding="utf-8"))
    if args.out.exists():
        shutil.rmtree(args.out)
    args.out.mkdir(parents=True)

    count = 0
    with tempfile.TemporaryDirectory() as tmp:
        template = Path(tmp) / "silence.mp3"
        silent_mp3(template, TRACK_SECONDS)
        for index, album in enumerate(spec["albums"]):
            folder = args.out / safe_name(album.get("title") or album["folder"])
            folder.mkdir()
            cover = cover_jpeg(album["title"]) if album.get("cover", True) and album.get("title") else None
            discs = album_discs(album)
            for disc_number, tracks in enumerate(discs, start=1):
                for number, track in enumerate(tracks, start=1):
                    prefix = f"{disc_number}-{number:02d}" if len(discs) > 1 else f"{number:02d}"
                    path = folder / f"{prefix} {safe_name(track['title'])}.mp3"
                    shutil.copyfile(template, path)
                    write_tags(path, album, track, number, len(tracks), disc_number, len(discs), cover)
                    # Kodi dates songs by file time, so later albums in the spec count as added later.
                    added = (FIRST_ADDED + timedelta(days=index)).timestamp()
                    os.utime(path, (added, added))
                    count += 1

    print(f"Wrote {count} tracks in {len(spec['albums'])} albums to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
