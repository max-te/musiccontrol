"""Pure-stdlib bounded audio container and tag parsers (ID3, FLAC, MP4, Ogg/Opus)."""

import os
import struct
from typing import Protocol

MAX_HEADER_BYTES = 262_144
MAX_TAG_SKIP_BYTES = 4 * 1024 * 1024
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


class ParseState:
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


def seek_succeeded(result: object) -> bool:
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
    return seek_succeeded(result)


def _try_size(reader: FileReader) -> int:
    try:
        raw = reader.size()
    except (OSError, ValueError, TypeError, AttributeError):
        return -1
    if isinstance(raw, int) and raw > 0:
        return raw
    return -1


def read_exact(reader: FileReader, length: int) -> bytes:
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


def _read_bounded(state: ParseState, length: int) -> bytes | None:
    if state.bytes_read + length > MAX_HEADER_BYTES:
        state.truncated = True
        return None
    data = read_exact(state.reader, length)
    state.bytes_read += len(data)
    if len(data) < length:
        state.truncated = True
        return None
    return data


def _discard_bounded(state: ParseState, length: int) -> bool:
    if state.bytes_read + length > MAX_HEADER_BYTES:
        state.truncated = True
        return False
    discarded = _discard_bytes(state.reader, length)
    state.bytes_read += discarded
    if discarded < length:
        state.truncated = True
        return False
    return True


def _skip_payload(state: ParseState, pos: int, length: int) -> tuple[bool, int]:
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
    if not _discard_bounded(state, length):
        return False, pos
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


def _skip_id3v2_ext_header(
    state: ParseState,
    major: int,
    pos: int,
    tag_end: int,
) -> int | None:
    ext_hdr = read_exact(state.reader, 4)
    state.bytes_read += len(ext_hdr)
    if len(ext_hdr) < 4:
        state.truncated = True
        return None
    ext_size = _decode_synchsafe(ext_hdr) if major == 4 else struct.unpack(">I", ext_hdr)[0]
    if ext_size is None:
        state.truncated = True
        return None
    skip_ext = max(0, ext_size - 4) if major == 4 else ext_size
    if pos + 4 + skip_ext > tag_end:
        state.truncated = True
        return None
    ok, next_pos = _skip_payload(state, pos + 4, skip_ext)
    if not ok:
        state.truncated = True
        return None
    return next_pos


def _decode_id3v2_frame_header(
    state: ParseState,
    frame_hdr: bytes,
    major: int,
) -> tuple[str, int] | None:
    if frame_hdr[0] == 0:
        return None
    id_len = 3 if major == 2 else 4
    raw_id = frame_hdr[:id_len]
    if not all((65 <= b <= 90) or (48 <= b <= 57) for b in raw_id):
        return None
    if major == 2:
        frame_size = int.from_bytes(frame_hdr[3:6], "big")
    elif major == 3:
        frame_size = struct.unpack(">I", frame_hdr[4:8])[0]
    else:
        decoded_size = _decode_synchsafe(frame_hdr[4:8])
        if decoded_size is None:
            state.truncated = True
            return None
        frame_size = decoded_size
    return raw_id.decode("ascii"), frame_size


def parse_id3v2(state: ParseState, header: bytes) -> None:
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
        next_pos = _skip_id3v2_ext_header(state, major, pos, tag_end)
        if next_pos is None:
            return
        pos = next_pos

    while pos + frame_hdr_len <= tag_end:
        frame_hdr = _read_bounded(state, frame_hdr_len)
        if frame_hdr is None:
            break
        decoded = _decode_id3v2_frame_header(state, frame_hdr, major)
        if decoded is None:
            break
        frame_id, frame_size = decoded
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
            payload = _read_bounded(state, frame_size)
            if payload is None:
                break
            pos += frame_size
            text = _decode_id3_text(payload)
            field = field_map[frame_id]
            state.set_field(field, _normalize_id3_genre(text) if field == "genre" else text)
        elif _discard_bounded(state, frame_size):
            pos += frame_size
        else:
            break


def parse_id3v1(state: ParseState) -> bool:
    if state.file_size >= 128:
        if not _try_seek(state.reader, state.file_size - 128, os.SEEK_SET):
            return False
    elif not _try_seek(state.reader, -128, os.SEEK_END):
        return False

    tail = read_exact(state.reader, 128)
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


def _parse_vorbis_comments(state: ParseState, data: bytes) -> None:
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


def parse_flac(state: ParseState) -> None:
    pos = 4
    while True:
        header = _read_bounded(state, 4)
        if header is None:
            break
        is_last = bool(header[0] & 0x80)
        block_type = header[0] & 0x7F
        length = int.from_bytes(header[1:4], "big")
        pos += 4

        if block_type == 4:
            state.add_format("vorbis")
            payload = _read_bounded(state, length)
            if payload is None:
                break
            pos += length
            _parse_vorbis_comments(state, payload)
        else:
            if block_type == 6:
                state.has_artwork = True
            ok, pos = _skip_payload(state, pos, length)
            if not ok:
                break

        if is_last:
            break


def _read_mp4_box_header(state: ParseState, pos: int, limit: int) -> tuple[str, int, int] | None:
    if pos + 8 > limit:
        return None
    if not _try_seek(state.reader, pos, os.SEEK_SET):
        state.truncated = True
        return None
    header = _read_bounded(state, 8)
    if header is None:
        return None
    box_size = struct.unpack(">I", header[:4])[0]
    name = header[4:8].decode("latin-1")
    hdr_size = 8
    if box_size == 1:
        if pos + 16 > limit:
            state.truncated = True
            return None
        ext = _read_bounded(state, 8)
        if ext is None:
            return None
        box_size = struct.unpack(">Q", ext)[0]
        hdr_size = 16
    elif box_size == 0:
        if state.file_size <= pos:
            return None
        box_size = state.file_size - pos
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


def _apply_mp4_atom(state: ParseState, name: str, data_type: int, value_bytes: bytes) -> None:
    text_field = _MP4_TEXT_ATOM_MAP.get(name)
    if text_field is not None:
        encoding = {1: "utf-8", 2: "utf-16-be"}.get(data_type)
        if encoding is not None:
            state.set_field(text_field, value_bytes.decode(encoding, errors="replace"))
        return
    if len(value_bytes) < 4:
        return
    number = struct.unpack_from(">H", value_bytes, 2)[0]
    if number <= 0:
        return
    total = struct.unpack_from(">H", value_bytes, 4)[0] if len(value_bytes) >= 6 else 0
    state.set_field(_MP4_PAIR_ATOM_MAP[name], f"{number}/{total}" if total > 0 else str(number))


def _parse_mp4_ilst(state: ParseState, start: int, end: int) -> None:
    pos = start
    boxes = 0
    while pos < end and boxes < _MAX_MP4_BOXES:
        boxes += 1
        info = _read_mp4_box_header(state, pos, end)
        if info is None:
            break
        name, payload_start, box_end = info
        state.add_format("mp4")
        state.add_key(name)
        if name == "covr":
            state.has_artwork = True
        elif name in _MP4_TEXT_ATOM_MAP or name in _MP4_PAIR_ATOM_MAP:
            payload = _read_bounded(state, box_end - payload_start)
            if payload is None:
                break
            data_atom = _extract_mp4_data_atom(payload)
            if data_atom is not None:
                _apply_mp4_atom(state, name, *data_atom)
        pos = box_end


def _parse_mp4_container(state: ParseState, start: int, end: int, path: tuple[str, ...]) -> None:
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


def parse_mp4(state: ParseState) -> None:
    limit = state.file_size if state.file_size >= 0 else MAX_TAG_SKIP_BYTES
    _parse_mp4_container(state, 0, limit, ())


def _read_ogg_page(state: ParseState) -> tuple[int, bytes, bytes] | None:
    if state.bytes_read + 27 > MAX_HEADER_BYTES:
        state.truncated = True
        return None
    header = read_exact(state.reader, 27)
    state.bytes_read += len(header)
    if len(header) < 27 or header[:4] != b"OggS":
        return None
    lacing = _read_bounded(state, header[26])
    if lacing is None:
        return None
    body = _read_bounded(state, sum(lacing))
    if body is None:
        return None
    return header[5], lacing, body


def _apply_ogg_packet(state: ParseState, packet: bytes) -> bool:
    if packet.startswith(b"\x01vorbis"):
        state.container = "ogg"
        return False
    if packet.startswith(b"\x03vorbis"):
        state.container = "ogg"
        state.add_format("vorbis")
        _parse_vorbis_comments(state, packet[7:])
        return True
    if packet.startswith(b"OpusHead"):
        state.container = "opus"
        return False
    if packet.startswith(b"OpusTags"):
        state.container = "opus"
        state.add_format("opus")
        _parse_vorbis_comments(state, packet[8:])
        return True
    return False


def parse_ogg(state: ParseState) -> None:
    packet_buf = bytearray()
    for _ in range(_MAX_OGG_PAGES):
        page = _read_ogg_page(state)
        if page is None:
            return
        header_type, lacing, body = page
        if not (header_type & 0x01):
            packet_buf.clear()
        cursor = 0
        for seg_len in lacing:
            packet_buf.extend(body[cursor : cursor + seg_len])
            cursor += seg_len
            if seg_len < 255:
                packet = bytes(packet_buf)
                packet_buf.clear()
                if _apply_ogg_packet(state, packet):
                    return
