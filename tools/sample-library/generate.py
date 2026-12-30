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
UNSCANNED_SECONDS = 5


FIRST_ADDED = datetime(2026, 1, 1, 12, tzinfo=timezone.utc)


def silent_mp3(path: Path, seconds: int, *, strip_tags: bool = False) -> None:
    command = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
        "-t", str(seconds), "-codec:a", "libmp3lame", "-b:a", "32k",
    ]
    if strip_tags:
        command.extend(["-write_id3v1", "0", "-id3v2_version", "0"])
    command.append(str(path))
    subprocess.run(command, check=True)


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


def cover_png() -> bytes:
    data = hashlib.shake_256(b"Missing Title").digest(128 * 128 * 3)
    image = Image.frombytes("RGB", (128, 128), data)
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    png = buffer.getvalue()
    assert len(png) > 10_240, f"Expected PNG > 10 KB, got {len(png)} bytes"
    return png


def write_unscanned_fixtures(out_dir: Path, tmp_dir: Path) -> int:
    unsorted = out_dir / "Unsorted"
    unsorted.mkdir(parents=True, exist_ok=True)
    short_template = tmp_dir / "silence_short.mp3"
    silent_mp3(short_template, UNSCANNED_SECONDS, strip_tags=True)

    missing_title = unsorted / "Missing Title.mp3"
    shutil.copyfile(short_template, missing_title)
    tags = ID3()
    tags.add(APIC(encoding=3, mime="image/png", type=3, desc="Cover", data=cover_png()))
    tags.add(TPE1(encoding=3, text="Chip Artist"))
    tags.add(TDRC(encoding=3, text="2020"))
    tags.add(TCON(encoding=3, text="Chiptune"))
    # Convert TDRC to TYER so the ID3v2.3 file uses v2.3 frame IDs on disk.
    tags.update_to_v23()
    tags.save(missing_title, v2_version=3)

    no_tags = unsorted / "No Tags.mp3"
    shutil.copyfile(short_template, no_tags)
    ID3().delete(no_tags)

    excluded = out_dir / "Excluded"
    excluded.mkdir(parents=True, exist_ok=True)
    hidden = excluded / "Hidden Track.mp3"
    shutil.copyfile(short_template, hidden)
    hidden_tags = ID3()
    hidden_tags.add(TIT2(encoding=3, text="Hidden Track"))
    hidden_tags.add(TPE1(encoding=3, text="Quiet Band"))
    hidden_tags.add(TALB(encoding=3, text="Secret Album"))
    hidden_tags.add(TDRC(encoding=3, text="2021"))
    hidden_tags.add(TCON(encoding=3, text="Ambient"))
    hidden_tags.update_to_v23()
    hidden_tags.save(hidden, v2_version=3)
    (excluded / ".nomedia").write_bytes(b"")
    return 3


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
        unscanned = write_unscanned_fixtures(args.out, Path(tmp))

    print(f"Wrote {count} tracks in {len(spec['albums'])} albums to {args.out}")
    print(f"Wrote {unscanned} unscanned tracks to {args.out / 'Unsorted'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
