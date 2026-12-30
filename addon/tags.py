"""Pure-stdlib audio tag inspector run through Kodi's xbmcvfs."""

import os
import re
import sqlite3
import struct
import traceback
import xml.etree.ElementTree as ET
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Protocol
from urllib.parse import unquote

_ARCHIVE_SCHEME_RE = re.compile(r"^(?:zip|rar|tar|gz|bz2|7z)://", re.IGNORECASE)
_MUSIC_DB_RE = re.compile(r"^MyMusic(\d+)\.db$")

MAX_HEADER_BYTES = 262_144
MAX_TAG_SKIP_BYTES = 4 * 1024 * 1024
PROGRESS_BATCH = 10
MAX_PRESENT_KEYS = 32
MAX_FIELD_LENGTH = 512

_SKIP_CHUNK_BYTES = 65_536
_MAX_MP4_BOXES = 256
_MAX_OGG_PAGES = 16

ID3V1_GENRES = (
    "Blues", "Classic Rock", "Country", "Dance", "Disco", "Funk", "Grunge", "Hip-Hop",
    "Jazz", "Metal", "New Age", "Oldies", "Other", "Pop", "R&B", "Rap",
    "Reggae", "Rock", "Techno", "Industrial", "Alternative", "Ska", "Death Metal", "Pranks",
    "Soundtrack", "Euro-Techno", "Ambient", "Trip-Hop", "Vocal", "Jazz+Funk", "Fusion", "Trance",
    "Classical", "Instrumental", "Acid", "House", "Game", "Sound Clip", "Gospel", "Noise",
    "AlternRock", "Bass", "Soul", "Punk", "Space", "Meditative", "Instrumental Pop", "Instrumental Rock",
    "Ethnic", "Gothic", "Darkwave", "Techno-Industrial", "Electronic", "Pop-Folk", "Eurodance", "Dream",
    "Southern Rock", "Comedy", "Cult", "Gangsta", "Top 40", "Christian Rap", "Pop/Funk", "Jungle",
    "Native American", "Cabaret", "New Wave", "Psychadelic", "Rave", "Showtunes", "Trailer", "Lo-Fi",
    "Tribal", "Acid Punk", "Acid Jazz", "Polka", "Retro", "Musical", "Rock & Roll", "Hard Rock",
)

_ID3V22_FIELD_MAP = {
    "TT2": "title",
    "TP1": "artist",
    "TP2": "albumArtist",
    "TAL": "album",
    "TRK": "track",
    "TPA": "disc",
    "TYE": "year",
    "TCO": "genre",
}

_ID3V23_FIELD_MAP = {
    "TIT2": "title",
    "TPE1": "artist",
    "TPE2": "albumArtist",
    "TALB": "album",
    "TRCK": "track",
    "TPOS": "disc",
    "TYER": "year",
    "TDRC": "year",
    "TCON": "genre",
}

_VORBIS_FIELD_MAP = {
    "TITLE": "title",
    "ARTIST": "artist",
    "ALBUMARTIST": "albumArtist",
    "ALBUM ARTIST": "albumArtist",
    "ALBUM": "album",
    "TRACKNUMBER": "track",
    "DISCNUMBER": "disc",
    "DATE": "year",
    "YEAR": "year",
    "GENRE": "genre",
}

_MP4_TEXT_ATOM_MAP = {
    "\xa9nam": "title",
    "\xa9ART": "artist",
    "aART": "albumArtist",
    "\xa9alb": "album",
    "\xa9day": "year",
    "\xa9gen": "genre",
}

_MP4_PAIR_ATOM_MAP = {
    "trkn": "track",
    "disk": "disc",
}


class FileReader(Protocol):
    def read(self, size: int) -> bytes: ...
    def seek(self, offset: int, whence: int = 0) -> object: ...
    def size(self) -> int: ...
    def close(self) -> None: ...


class XbmcVfsReader:
    """Adapter around xbmcvfs.File matching FileReader."""

    def __init__(self, vfs_file: object):
        self._file = vfs_file

    def read(self, size: int) -> bytes:
        data = self._file.readBytes(size)  # type: ignore[attr-defined]
        return bytes(data) if data else b""

    def seek(self, offset: int, whence: int = 0) -> object:
        try:
            result = self._file.seek(offset, whence)  # type: ignore[attr-defined]
        except (OSError, ValueError, TypeError, AttributeError):
            return False
        return result if _seek_succeeded(result) else False

    def size(self) -> int:
        try:
            raw = self._file.size()  # type: ignore[attr-defined]
            return int(raw) if raw is not None and int(raw) > 0 else -1
        except (OSError, ValueError, TypeError, AttributeError):
            return -1

    def close(self) -> None:
        self._file.close()  # type: ignore[attr-defined]


def open_xbmcvfs_file(path: str) -> XbmcVfsReader:
    import xbmcvfs

    return XbmcVfsReader(xbmcvfs.File(path))


def empty_fields() -> dict[str, str | None]:
    return {
        "title": None,
        "artist": None,
        "albumArtist": None,
        "album": None,
        "track": None,
        "disc": None,
        "year": None,
        "genre": None,
    }


def derive_issues(status: str, tag_formats: list[str], tags: dict[str, str | None]) -> list[str]:
    if status == "unreadable":
        return ["unreadable"]
    if status == "unsupported":
        return ["unsupported_format"]
    if status == "error":
        return ["read_error"]
    if not tag_formats:
        return ["no_tags"]
    issues: list[str] = []
    if not tags.get("title"):
        issues.append("missing_title")
    if not tags.get("artist") and not tags.get("albumArtist"):
        issues.append("missing_artist")
    if not tags.get("album"):
        issues.append("missing_album")
    return issues


class _ParseState:
    def __init__(self, reader: FileReader, container: str):
        self.reader = reader
        self.container = container
        self.tag_formats: list[str] = []
        self.tags = empty_fields()
        self.present_keys: list[str] = []
        self._seen_keys: set[str] = set()
        self.truncated = False
        self.has_artwork = False
        self.file_size = _try_size(reader)
        self.bytes_read = 0
        self.skip_used = 0

    def add_format(self, fmt: str) -> None:
        if fmt not in self.tag_formats:
            self.tag_formats.append(fmt)

    def add_key(self, key: str) -> None:
        if key not in self._seen_keys and len(self.present_keys) < MAX_PRESENT_KEYS:
            self._seen_keys.add(key)
            self.present_keys.append(key)

    def set_field(self, field: str, value: str | None) -> None:
        if self.tags[field] is not None:
            return
        cleaned = _clean_text(value)
        if cleaned is not None:
            self.tags[field] = cleaned


def _clean_text(value: str | None) -> str | None:
    if value is None:
        return None
    parts = [part.strip() for part in value.split("\x00") if part.strip()]
    if not parts:
        return None
    return " / ".join(parts)[:MAX_FIELD_LENGTH]


def _seek_succeeded(result: object) -> bool:
    if isinstance(result, bool):
        return result
    if isinstance(result, int):
        return result >= 0
    return True


def _try_seek(reader: FileReader, offset: int, whence: int = os.SEEK_SET) -> bool:
    try:
        result = reader.seek(offset, whence)
    except (OSError, ValueError, TypeError, AttributeError):
        return False
    return _seek_succeeded(result)


def _try_size(reader: FileReader) -> int:
    try:
        raw = reader.size()
    except (OSError, ValueError, TypeError, AttributeError):
        return -1
    if isinstance(raw, int) and raw > 0:
        return raw
    return -1


def _read_exact(reader: FileReader, length: int) -> bytes:
    if length <= 0:
        return b""
    chunks: list[bytes] = []
    remaining = length
    while remaining > 0:
        chunk = reader.read(remaining)
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def _discard_bytes(reader: FileReader, length: int) -> int:
    discarded = 0
    remaining = length
    while remaining > 0:
        step = min(remaining, _SKIP_CHUNK_BYTES)
        chunk = reader.read(step)
        if not chunk:
            break
        discarded += len(chunk)
        remaining -= len(chunk)
    return discarded


def _skip_payload(state: _ParseState, pos: int, length: int) -> tuple[bool, int]:
    """Advance past a payload via seek when possible, or bounded reads otherwise."""
    if length > MAX_TAG_SKIP_BYTES or state.skip_used + length > MAX_TAG_SKIP_BYTES:
        state.truncated = True
        return False, pos
    target = pos + length
    if state.file_size >= 0 and target > state.file_size:
        state.truncated = True
        return False, pos
    if _try_seek(state.reader, target, os.SEEK_SET):
        state.skip_used += length
        return True, target
    if state.bytes_read + length > MAX_HEADER_BYTES:
        state.truncated = True
        return False, pos
    discarded = _discard_bytes(state.reader, length)
    state.bytes_read += discarded
    if discarded < length:
        state.truncated = True
        return False, pos + discarded
    return True, target


def _decode_synchsafe(raw: bytes) -> int | None:
    if len(raw) != 4 or any(byte & 0x80 for byte in raw):
        return None
    return (raw[0] << 21) | (raw[1] << 14) | (raw[2] << 7) | raw[3]


def _decode_id3_text(payload: bytes) -> str | None:
    if not payload:
        return None
    encoding = payload[0]
    raw = payload[1:]
    if encoding == 0:
        return raw.decode("latin-1", errors="replace")
    if encoding == 1:
        if raw.startswith(b"\xff\xfe"):
            return raw[2:].decode("utf-16-le", errors="replace")
        if raw.startswith(b"\xfe\xff"):
            return raw[2:].decode("utf-16-be", errors="replace")
        return raw.decode("utf-16-le", errors="replace")
    if encoding == 2:
        return raw.decode("utf-16-be", errors="replace")
    if encoding == 3:
        return raw.decode("utf-8", errors="replace")
    return raw.decode("latin-1", errors="replace")


def _normalize_id3_genre(value: str | None) -> str | None:
    cleaned = _clean_text(value)
    if cleaned is None:
        return None
    if cleaned.startswith("(") and ")" in cleaned:
        index_text, _, remainder = cleaned[1:].partition(")")
        if index_text.isdecimal():
            genre_id = int(index_text)
            if remainder.strip():
                return remainder.strip()
            if 0 <= genre_id < len(ID3V1_GENRES):
                return ID3V1_GENRES[genre_id]
    return cleaned


def _parse_id3v2(state: _ParseState, header: bytes) -> None:
    if len(header) < 10:
        state.truncated = True
        return
    major = header[3]
    flags = header[5]
    tag_size = _decode_synchsafe(header[6:10])
    if major not in (2, 3, 4) or tag_size is None:
        state.truncated = True
        return

    state.add_format(f"id3v2.{major}")
    pos = 10
    tag_end = 10 + tag_size
    frame_hdr_len = 6 if major == 2 else 10
    field_map = _ID3V22_FIELD_MAP if major == 2 else _ID3V23_FIELD_MAP
    picture_id = "PIC" if major == 2 else "APIC"

    # Skip extended header when flagged (v2.3 and v2.4).
    if major in (3, 4) and (flags & 0x40):
        ext_hdr = _read_exact(state.reader, 4)
        state.bytes_read += len(ext_hdr)
        if len(ext_hdr) < 4:
            state.truncated = True
            return
        ext_size = _decode_synchsafe(ext_hdr) if major == 4 else struct.unpack(">I", ext_hdr)[0]
        if ext_size is None:
            state.truncated = True
            return
        skip_ext = max(0, ext_size - 4) if major == 4 else ext_size
        if pos + 4 + skip_ext > tag_end:
            state.truncated = True
            return
        ok, pos = _skip_payload(state, pos + 4, skip_ext)
        if not ok:
            state.truncated = True
            return

    while pos + frame_hdr_len <= tag_end:
        if state.bytes_read + frame_hdr_len > MAX_HEADER_BYTES:
            state.truncated = True
            break
        frame_hdr = _read_exact(state.reader, frame_hdr_len)
        state.bytes_read += len(frame_hdr)
        if len(frame_hdr) < frame_hdr_len:
            state.truncated = True
            break
        if frame_hdr[0] == 0:
            break

        id_len = 3 if major == 2 else 4
        raw_id = frame_hdr[:id_len]
        if not all((65 <= b <= 90) or (48 <= b <= 57) for b in raw_id):
            break
        frame_id = raw_id.decode("ascii")

        if major == 2:
            frame_size = int.from_bytes(frame_hdr[3:6], "big")
        elif major == 3:
            frame_size = struct.unpack(">I", frame_hdr[4:8])[0]
        else:
            decoded_size = _decode_synchsafe(frame_hdr[4:8])
            if decoded_size is None:
                state.truncated = True
                break
            frame_size = decoded_size

        pos += frame_hdr_len
        if frame_size == 0:
            continue
        if pos + frame_size > tag_end:
            state.truncated = True
            break

        state.add_key(frame_id)
        if frame_id == picture_id:
            state.has_artwork = True
            ok, pos = _skip_payload(state, pos, frame_size)
            if not ok:
                break
            continue

        if frame_id in field_map:
            if state.bytes_read + frame_size > MAX_HEADER_BYTES:
                state.truncated = True
                break
            payload = _read_exact(state.reader, frame_size)
            state.bytes_read += len(payload)
            if len(payload) < frame_size:
                state.truncated = True
                break
            pos += frame_size
            text = _decode_id3_text(payload)
            field = field_map[frame_id]
            if field == "genre":
                text = _normalize_id3_genre(text)
            state.set_field(field, text)
        else:
            if state.bytes_read + frame_size > MAX_HEADER_BYTES:
                state.truncated = True
                break
            discarded = _discard_bytes(state.reader, frame_size)
            state.bytes_read += discarded
            if discarded < frame_size:
                state.truncated = True
                break
            pos += frame_size


def _parse_id3v1(state: _ParseState) -> bool:
    if state.file_size >= 128:
        if not _try_seek(state.reader, state.file_size - 128, os.SEEK_SET):
            return False
    elif not _try_seek(state.reader, -128, os.SEEK_END):
        return False

    tail = _read_exact(state.reader, 128)
    if len(tail) < 128 or tail[:3] != b"TAG":
        return False

    state.add_format("id3v1")
    state.set_field("title", tail[3:33].decode("latin-1", errors="replace"))
    state.set_field("artist", tail[33:63].decode("latin-1", errors="replace"))
    state.set_field("album", tail[63:93].decode("latin-1", errors="replace"))
    state.set_field("year", tail[93:97].decode("latin-1", errors="replace"))
    if tail[125] == 0 and tail[126] != 0:
        state.set_field("track", str(tail[126]))
    genre_id = tail[127]
    if 0 <= genre_id < len(ID3V1_GENRES):
        state.set_field("genre", ID3V1_GENRES[genre_id])
    return True


def _parse_vorbis_comments(state: _ParseState, data: bytes) -> None:
    if len(data) < 4:
        state.truncated = True
        return
    offset = 0
    vendor_len = struct.unpack_from("<I", data, offset)[0]
    offset += 4 + vendor_len
    if offset + 4 > len(data):
        state.truncated = True
        return
    count = struct.unpack_from("<I", data, offset)[0]
    offset += 4
    for _ in range(count):
        if offset + 4 > len(data):
            state.truncated = True
            break
        item_len = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        if offset + item_len > len(data):
            state.truncated = True
            break
        entry = data[offset : offset + item_len].decode("utf-8", errors="replace")
        offset += item_len
        key, sep, value = entry.partition("=")
        if not sep:
            continue
        upper_key = key.upper()
        state.add_key(upper_key)
        field = _VORBIS_FIELD_MAP.get(upper_key)
        if field is not None:
            state.set_field(field, value)


def _parse_flac(state: _ParseState) -> None:
    pos = 4
    while True:
        if state.bytes_read + 4 > MAX_HEADER_BYTES:
            state.truncated = True
            break
        header = _read_exact(state.reader, 4)
        state.bytes_read += len(header)
        if len(header) < 4:
            state.truncated = True
            break
        is_last = bool(header[0] & 0x80)
        block_type = header[0] & 0x7F
        length = int.from_bytes(header[1:4], "big")
        pos += 4

        if block_type == 6:
            state.has_artwork = True
            ok, pos = _skip_payload(state, pos, length)
            if not ok:
                break
        elif block_type == 4:
            state.add_format("vorbis")
            if state.bytes_read + length > MAX_HEADER_BYTES:
                state.truncated = True
                break
            payload = _read_exact(state.reader, length)
            state.bytes_read += len(payload)
            if len(payload) < length:
                state.truncated = True
                break
            pos += length
            _parse_vorbis_comments(state, payload)
        else:
            ok, pos = _skip_payload(state, pos, length)
            if not ok:
                break

        if is_last:
            break


def _read_mp4_box_header(state: _ParseState, pos: int, limit: int) -> tuple[str, int, int] | None:
    if pos + 8 > limit:
        return None
    if state.bytes_read + 8 > MAX_HEADER_BYTES:
        state.truncated = True
        return None
    if not _try_seek(state.reader, pos, os.SEEK_SET):
        state.truncated = True
        return None
    header = _read_exact(state.reader, 8)
    state.bytes_read += len(header)
    if len(header) < 8:
        state.truncated = True
        return None
    box_size = struct.unpack(">I", header[:4])[0]
    name = header[4:8].decode("latin-1")
    hdr_size = 8
    if box_size == 1:
        if pos + 16 > limit:
            state.truncated = True
            return None
        ext = _read_exact(state.reader, 8)
        state.bytes_read += len(ext)
        if len(ext) < 8:
            state.truncated = True
            return None
        box_size = struct.unpack(">Q", ext)[0]
        hdr_size = 16
    elif box_size == 0:
        if state.file_size > pos:
            box_size = state.file_size - pos
        else:
            return None
    if box_size < hdr_size:
        state.truncated = True
        return None
    return name, pos + hdr_size, min(pos + box_size, limit)


def _extract_mp4_data_atom(payload: bytes) -> tuple[int, bytes] | None:
    offset = 0
    while offset + 8 <= len(payload):
        atom_size = struct.unpack_from(">I", payload, offset)[0]
        atom_name = payload[offset + 4 : offset + 8]
        if atom_size < 8 or offset + atom_size > len(payload):
            break
        if atom_name == b"data" and atom_size >= 16:
            data_type = struct.unpack_from(">I", payload, offset + 8)[0]
            return data_type, payload[offset + 16 : offset + atom_size]
        offset += atom_size
    return None


def _parse_mp4_ilst(state: _ParseState, start: int, end: int) -> None:
    pos = start
    boxes = 0
    while pos < end and boxes < _MAX_MP4_BOXES:
        boxes += 1
        info = _read_mp4_box_header(state, pos, end)
        if info is None:
            break
        name, payload_start, box_end = info
        payload_len = box_end - payload_start
        state.add_format("mp4")
        state.add_key(name)
        if name == "covr":
            state.has_artwork = True
        elif name in _MP4_TEXT_ATOM_MAP or name in _MP4_PAIR_ATOM_MAP:
            if state.bytes_read + payload_len > MAX_HEADER_BYTES:
                state.truncated = True
                break
            payload = _read_exact(state.reader, payload_len)
            state.bytes_read += len(payload)
            if len(payload) < payload_len:
                state.truncated = True
                break
            data_atom = _extract_mp4_data_atom(payload)
            if data_atom is not None:
                data_type, value_bytes = data_atom
                if name in _MP4_TEXT_ATOM_MAP:
                    if data_type == 1:
                        state.set_field(_MP4_TEXT_ATOM_MAP[name], value_bytes.decode("utf-8", errors="replace"))
                    elif data_type == 2:
                        state.set_field(_MP4_TEXT_ATOM_MAP[name], value_bytes.decode("utf-16-be", errors="replace"))
                else:
                    if len(value_bytes) >= 4:
                        number = struct.unpack_from(">H", value_bytes, 2)[0]
                        total = struct.unpack_from(">H", value_bytes, 4)[0] if len(value_bytes) >= 6 else 0
                        if number > 0:
                            formatted = f"{number}/{total}" if total > 0 else str(number)
                            state.set_field(_MP4_PAIR_ATOM_MAP[name], formatted)
        pos = box_end


def _parse_mp4_container(state: _ParseState, start: int, end: int, path: tuple[str, ...]) -> None:
    target_order = ("moov", "udta", "meta", "ilst")
    if len(path) >= len(target_order):
        return
    wanted = target_order[len(path)]
    pos = start
    boxes = 0
    while pos < end and boxes < _MAX_MP4_BOXES:
        boxes += 1
        info = _read_mp4_box_header(state, pos, end)
        if info is None:
            break
        name, payload_start, box_end = info
        if name == wanted:
            if name == "meta":
                payload_start += 4  # full-box version and flags
            if name == "ilst":
                _parse_mp4_ilst(state, payload_start, box_end)
            else:
                _parse_mp4_container(state, payload_start, box_end, (*path, name))
            return
        pos = box_end


def _parse_mp4(state: _ParseState) -> None:
    limit = state.file_size if state.file_size >= 0 else MAX_TAG_SKIP_BYTES
    _parse_mp4_container(state, 0, limit, ())


def _parse_ogg(state: _ParseState) -> None:
    packet_buf = bytearray()
    for _ in range(_MAX_OGG_PAGES):
        if state.bytes_read + 27 > MAX_HEADER_BYTES:
            state.truncated = True
            return
        header = _read_exact(state.reader, 27)
        state.bytes_read += len(header)
        if len(header) < 27 or header[:4] != b"OggS":
            return
        header_type = header[5]
        segment_count = header[26]
        if state.bytes_read + segment_count > MAX_HEADER_BYTES:
            state.truncated = True
            return
        lacing = _read_exact(state.reader, segment_count)
        state.bytes_read += len(lacing)
        if len(lacing) < segment_count:
            state.truncated = True
            return
        body_len = sum(lacing)
        if state.bytes_read + body_len > MAX_HEADER_BYTES:
            state.truncated = True
            return
        body = _read_exact(state.reader, body_len)
        state.bytes_read += len(body)
        if len(body) < body_len:
            state.truncated = True
            return

        if not (header_type & 0x01):
            packet_buf.clear()

        cursor = 0
        for seg_len in lacing:
            packet_buf.extend(body[cursor : cursor + seg_len])
            cursor += seg_len
            if seg_len < 255:
                packet = bytes(packet_buf)
                packet_buf.clear()
                if packet.startswith(b"\x01vorbis"):
                    state.container = "ogg"
                elif packet.startswith(b"\x03vorbis"):
                    state.container = "ogg"
                    state.add_format("vorbis")
                    _parse_vorbis_comments(state, packet[7:])
                    return
                elif packet.startswith(b"OpusHead"):
                    state.container = "opus"
                elif packet.startswith(b"OpusTags"):
                    state.container = "opus"
                    state.add_format("opus")
                    _parse_vorbis_comments(state, packet[8:])
                    return


def load_excludefromscan_patterns(advancedsettings_path: str) -> list[re.Pattern[str]]:
    """Reads compiled audio/excludefromscan regexes from advancedsettings.xml."""
    try:
        root = ET.parse(advancedsettings_path).getroot()
    except (OSError, ET.ParseError):
        return []
    patterns: list[re.Pattern[str]] = []
    for elem in root.findall("audio/excludefromscan/regexp"):
        raw = (elem.text or "").strip()
        if not raw:
            continue
        try:
            patterns.append(re.compile(raw, re.IGNORECASE))
        except re.error:
            continue
    return patterns


def _parent_dir(path: str) -> str | None:
    trimmed = path.rstrip("/\\")
    idx = max(trimmed.rfind("/"), trimmed.rfind("\\"))
    if idx < 0:
        return None
    dir_path = trimmed[: idx + 1]
    # Do not step above a URI host to a bare scheme like "smb://".
    if dir_path.endswith("://"):
        return None
    return dir_path


def nomedia_in_ancestors(
    path: str,
    exists: Callable[[str], bool],
    cache: dict[str, bool],
) -> bool:
    """Checks whether path's directory or any ancestor contains a .nomedia marker."""
    if _ARCHIVE_SCHEME_RE.match(path):
        return False
    current = _parent_dir(path)
    while current is not None:
        hit = cache.get(current)
        if hit is None:
            try:
                hit = bool(exists(f"{current}.nomedia"))
            except OSError:
                hit = False
            cache[current] = hit
        if hit:
            return True
        current = _parent_dir(current)
    return False


def _normalize_dir(path: str) -> str:
    trimmed = path.rstrip("/\\")
    return trimmed if trimmed else path


def load_scanned_paths(database_dir: str) -> frozenset[str] | None:
    """Reads scanned directory paths from Kodi's newest MyMusic*.db, or None if unavailable."""
    try:
        candidates: list[tuple[int, str]] = []
        for entry in os.listdir(database_dir):
            match = _MUSIC_DB_RE.match(entry)
            if match:
                candidates.append((int(match.group(1)), os.path.join(database_dir, entry)))
    except OSError:
        return None
    if not candidates:
        return None
    _, db_path = max(candidates, key=lambda item: item[0])
    conn: sqlite3.Connection | None = None
    try:
        uri = f"{Path(db_path).resolve().as_uri()}?mode=ro"
        conn = sqlite3.connect(uri, uri=True, timeout=2.0)
        rows = conn.execute("SELECT strPath FROM path").fetchall()
        return frozenset(_normalize_dir(row[0]) for row in rows if isinstance(row[0], str) and row[0])
    except (OSError, sqlite3.Error):
        return None
    finally:
        if conn is not None:
            try:
                conn.close()
            except sqlite3.Error:
                pass


def _archive_container_path(path: str) -> str:
    match = _ARCHIVE_SCHEME_RE.match(path)
    if not match:
        return path
    # Decode only the archive container URI for path-table matching; never pass it to open_file.
    rest = path[match.end() :]
    slash = min((i for i in (rest.find("/"), rest.find("\\")) if i >= 0), default=-1)
    encoded_inner = rest[:slash] if slash >= 0 else rest
    return unquote(encoded_inner)


def is_in_scanned_paths(path: str, scanned_paths: frozenset[str] | None) -> bool | None:
    """Checks whether path's directory or any ancestor is in Kodi's scanned path table."""
    if scanned_paths is None:
        return None
    target = _archive_container_path(path)
    current = _parent_dir(target)
    while current is not None:
        if _normalize_dir(current) in scanned_paths:
            return True
        current = _parent_dir(current)
    return False


def exclusion_reason(
    path: str,
    patterns: Sequence[re.Pattern[str]],
    exists: Callable[[str], bool] | None = None,
    nomedia_cache: dict[str, bool] | None = None,
) -> str | None:
    """Returns why Kodi excludes path from scanning, or None if not excluded."""
    for pattern in patterns:
        if pattern.search(path):
            return "excluded_from_scan"
    if exists is not None:
        cache = nomedia_cache if nomedia_cache is not None else {}
        if nomedia_in_ancestors(path, exists, cache):
            return "nomedia"
    return None


def _build_report(
    file_path: str,
    status: str,
    container: str,
    tag_formats: list[str] | None = None,
    tags: dict[str, str | None] | None = None,
    present_keys: list[str] | None = None,
    truncated: bool = False,
    has_artwork: bool = False,
    exclusion: str | None = None,
) -> dict:
    resolved_formats = tag_formats if tag_formats is not None else []
    resolved_tags = tags if tags is not None else empty_fields()
    issues = derive_issues(status, resolved_formats, resolved_tags)
    if exclusion is not None:
        issues.insert(0, exclusion)
    return {
        "file": file_path,
        "status": status,
        "container": container,
        "tagFormats": resolved_formats,
        "tags": resolved_tags,
        "presentKeys": present_keys if present_keys is not None else [],
        "issues": issues,
        "truncated": truncated,
        "hasArtwork": has_artwork,
    }


class _PrefixedReader:
    """Replays already-read header bytes before forwarding to the underlying reader."""

    def __init__(self, prefix: bytes, reader: FileReader):
        self._prefix = prefix
        self._offset = 0
        self._reader = reader

    def read(self, size: int) -> bytes:
        if self._offset >= len(self._prefix):
            return self._reader.read(size)
        end = min(len(self._prefix), self._offset + size)
        head = self._prefix[self._offset : end]
        self._offset = end
        remaining = size - len(head)
        if remaining > 0:
            return head + self._reader.read(remaining)
        return head

    def seek(self, offset: int, whence: int = 0) -> object:
        result = self._reader.seek(offset, whence)
        if _seek_succeeded(result):
            self._offset = len(self._prefix)
        return result

    def size(self) -> int:
        return self._reader.size()

    def close(self) -> None:
        self._reader.close()


def inspect_file(
    path: str,
    open_file: Callable[[str], FileReader],
    *,
    exclude_patterns: Sequence[re.Pattern[str]] = (),
    exists: Callable[[str], bool] | None = None,
    nomedia_cache: dict[str, bool] | None = None,
    scanned_paths: frozenset[str] | None = None,
) -> dict:
    """Inspect audio container and tags for one file path within bounded I/O."""
    exclusion = exclusion_reason(path, exclude_patterns, exists, nomedia_cache)
    if exclusion is None and scanned_paths is not None and not is_in_scanned_paths(path, scanned_paths):
        exclusion = "not_in_library_path"
    try:
        reader = open_file(path)
    except OSError:
        return _build_report(path, "unreadable", "unknown", exclusion=exclusion)
    except Exception:
        return _build_report(path, "error", "unknown", exclusion=exclusion)

    try:
        head = _read_exact(reader, 16)
        if not head:
            return _build_report(path, "unreadable", "unknown", exclusion=exclusion)
        if head.startswith(b"ID3"):
            source: FileReader = _PrefixedReader(head[10:], reader) if len(head) > 10 else reader
            state = _ParseState(source, "mp3")
            state.bytes_read = min(len(head), 10)
            _parse_id3v2(state, head[:10])
            _parse_id3v1(state)
            return _build_report(
                path,
                "ok",
                state.container,
                state.tag_formats,
                state.tags,
                state.present_keys,
                state.truncated,
                state.has_artwork,
                exclusion=exclusion,
            )

        if head.startswith(b"fLaC"):
            source = _PrefixedReader(head[4:], reader) if len(head) > 4 else reader
            state = _ParseState(source, "flac")
            state.bytes_read = 4
            _parse_flac(state)
            return _build_report(
                path,
                "ok",
                state.container,
                state.tag_formats,
                state.tags,
                state.present_keys,
                state.truncated,
                state.has_artwork,
                exclusion=exclusion,
            )

        if len(head) >= 8 and head[4:8] == b"ftyp":
            state = _ParseState(reader, "m4a")
            state.bytes_read = len(head)
            _parse_mp4(state)
            return _build_report(
                path,
                "ok",
                state.container,
                state.tag_formats,
                state.tags,
                state.present_keys,
                state.truncated,
                state.has_artwork,
                exclusion=exclusion,
            )

        if head.startswith(b"OggS"):
            state = _ParseState(_PrefixedReader(head, reader), "ogg")
            state.bytes_read = 0
            _parse_ogg(state)
            return _build_report(
                path,
                "ok",
                state.container,
                state.tag_formats,
                state.tags,
                state.present_keys,
                state.truncated,
                state.has_artwork,
                exclusion=exclusion,
            )

        if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WAVE":
            return _build_report(path, "unsupported", "wav", exclusion=exclusion)

        is_mp3_sync = len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0
        if is_mp3_sync or path.lower().endswith(".mp3"):
            state = _ParseState(reader, "mp3")
            found_v1 = _parse_id3v1(state)
            if is_mp3_sync or found_v1:
                return _build_report(
                    path,
                    "ok",
                    "mp3",
                    state.tag_formats,
                    state.tags,
                    state.present_keys,
                    state.truncated,
                    state.has_artwork,
                    exclusion=exclusion,
                )

        return _build_report(path, "unsupported", "unknown", exclusion=exclusion)
    except OSError:
        return _build_report(path, "unreadable", "unknown", exclusion=exclusion)
    except Exception:
        return _build_report(path, "error", "unknown", exclusion=exclusion)
    finally:
        try:
            reader.close()
        except Exception:
            pass


def inspect_tags(
    files: list[str],
    open_file: Callable[[str], FileReader],
    progress: Callable[[dict], None],
    *,
    exclude_patterns: Sequence[re.Pattern[str]] = (),
    exists: Callable[[str], bool] | None = None,
    scanned_paths: frozenset[str] | None = None,
) -> list[dict]:
    """Inspect every file path, emitting batched progress replies."""
    results: list[dict] = []
    nomedia_cache: dict[str, bool] = {}
    for start in range(0, len(files), PROGRESS_BATCH):
        batch = [
            inspect_file(
                file,
                open_file,
                exclude_patterns=exclude_patterns,
                exists=exists,
                nomedia_cache=nomedia_cache,
                scanned_paths=scanned_paths,
            )
            for file in files[start : start + PROGRESS_BATCH]
        ]
        progress({"offset": start, "results": batch})
        results.extend(batch)
    return results


def check_folder(
    folder: str,
    *,
    exclude_patterns: Sequence[re.Pattern[str]] = (),
    exists: Callable[[str], bool] | None = None,
    scanned_paths: frozenset[str] | None = None,
) -> str | None:
    """Checks folder-level exclusion or scan-table status without reading audio files."""
    if not folder:
        return None
    normalized = folder if folder.endswith(("/", "\\")) else f"{folder}/"
    probe = f"{normalized}_"
    for pattern in exclude_patterns:
        if pattern.search(normalized):
            return "excluded_from_scan"
    if exists is not None and nomedia_in_ancestors(probe, exists, {}):
        return "nomedia"
    if scanned_paths is not None and not is_in_scanned_paths(probe, scanned_paths):
        return "not_in_library_path"
    return None


def handle_check_folder(
    argv: list[str],
    notify: Callable[[dict], None],
    log: Callable[[str], None] = lambda _message: None,
    *,
    exclude_patterns: Sequence[re.Pattern[str]] = (),
    exists: Callable[[str], bool] | None = None,
    scanned_paths: frozenset[str] | None = None,
) -> None:
    """Handle check_folder arguments ([request_id, encoded_folder]) and notify reply."""
    request = argv[0] if argv else ""
    try:
        if len(argv) != 2 or not request or not argv[1]:
            notify({"request": request, "ok": False, "error": "invalid_request"})
            return
        folder = unquote(argv[1])
        reason = check_folder(
            folder,
            exclude_patterns=exclude_patterns,
            exists=exists,
            scanned_paths=scanned_paths,
        )
        reply = {"request": request, "ok": True, "folder": folder, "reason": reason}
    except Exception:
        log(traceback.format_exc())
        reply = {"request": request, "ok": False, "error": "failed"}
    notify(reply)


def handle_inspect(
    argv: list[str],
    open_file: Callable[[str], FileReader],
    notify: Callable[[dict], None],
    log: Callable[[str], None] = lambda _message: None,
    *,
    exclude_patterns: Sequence[re.Pattern[str]] = (),
    exists: Callable[[str], bool] | None = None,
    scanned_paths: frozenset[str] | None = None,
) -> None:
    """Handle inspect_tags arguments ([request_id, *encoded_files]) and notify replies."""
    request = argv[0] if argv else ""
    try:
        if not argv or not request:
            notify({"request": request, "ok": False, "error": "invalid_request"})
            return
        # Decode once to undo frontend percent-encoding for Kodi's comma-splitting ExecuteAddon.
        files = [unquote(arg) for arg in argv[1:]]

        def progress(body: dict) -> None:
            notify({"request": request, "ok": True, "partial": True, **body})

        results = inspect_tags(
            files,
            open_file,
            progress,
            exclude_patterns=exclude_patterns,
            exists=exists,
            scanned_paths=scanned_paths,
        )
        reply = {"request": request, "ok": True, "results": results}
    except Exception:
        log(traceback.format_exc())
        reply = {"request": request, "ok": False, "error": "failed"}
    notify(reply)
