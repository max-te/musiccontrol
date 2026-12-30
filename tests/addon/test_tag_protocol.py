import io
import json
import struct
from pathlib import Path

import pytest

import playlists

FIXTURE_PATH = Path(__file__).resolve().parent.parent / "fixtures" / "tag-protocol.json"
FIXTURE = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))


class BytesReader:
    def __init__(self, data: bytes):
        self._buf = io.BytesIO(data)
        self._size = len(data)

    def read(self, size: int) -> bytes:
        return self._buf.read(size)

    def seek(self, offset: int, whence: int = 0) -> int:
        return self._buf.seek(offset, whence)

    def size(self) -> int:
        return self._size

    def close(self) -> None:
        self._buf.close()


def _synchsafe(value: int) -> bytes:
    return bytes(
        [
            (value >> 21) & 0x7F,
            (value >> 14) & 0x7F,
            (value >> 7) & 0x7F,
            value & 0x7F,
        ]
    )


def _id3v23_tag(frames: list[tuple[str, str]]) -> bytes:
    body = b""
    for frame_id, text in frames:
        payload = b"\x03" + text.encode("utf-8")
        body += frame_id.encode("ascii") + struct.pack(">I", len(payload)) + b"\x00\x00" + payload
    return b"ID3\x03\x00\x00" + _synchsafe(len(body)) + body + b"\xff\xfb\x90\x00"


def _build_bytes(kind: str) -> bytes:
    if kind == "missing_title_mp3":
        return _id3v23_tag([("TPE1", "The Artist"), ("TALB", "The Album")])
    if kind == "no_tags_mp3":
        return b"\xff\xfb\x90\x00" + b"\x00" * 64
    if kind == "unsupported_wav":
        return b"RIFF" + struct.pack("<I", 36) + b"WAVE" + b"\x00" * 32
    if kind == "percent_encoded_ok":
        return _id3v23_tag([("TIT2", "Track 1"), ("TPE1", "Artist"), ("TALB", "Album")])
    raise ValueError(f"unknown fixture kind: {kind}")


def _make_open_file(opened: list[str]):
    files = FIXTURE["files"]

    def open_file(path: str) -> BytesReader:
        opened.append(path)
        spec = files.get(path)
        if spec is None or spec["kind"] == "unreadable":
            raise FileNotFoundError(path)
        return BytesReader(_build_bytes(spec["kind"]))

    return open_file


@pytest.mark.parametrize("case", FIXTURE["cases"], ids=[c["name"] for c in FIXTURE["cases"]])
def test_tag_protocol_case(tmp_path, case):
    opened: list[str] = []
    playlist_messages: list[dict] = []
    tag_messages: list[dict] = []

    def no_rpc(method, _params):
        raise AssertionError(f"unexpected call to {method}")

    existing = set(case.get("existingPaths", []))
    advancedsettings_path = None
    if "excludePatterns" in case:
        settings = tmp_path / "advancedsettings.xml"
        regexps = "".join(f"<regexp>{pattern}</regexp>" for pattern in case["excludePatterns"])
        settings.write_text(
            f"<advancedsettings><audio><excludefromscan>{regexps}</excludefromscan></audio></advancedsettings>",
            encoding="utf-8",
        )
        advancedsettings_path = str(settings)

    playlists.handle(
        case["request"],
        str(tmp_path),
        no_rpc,
        playlist_messages.append,
        notify_tags=tag_messages.append,
        open_file=_make_open_file(opened),
        advancedsettings_path=advancedsettings_path,
        exists=(lambda path: path in existing) if "existingPaths" in case else None,
    )

    assert playlist_messages == []
    assert opened == case["openedFiles"]
    assert tag_messages == case["messages"]
