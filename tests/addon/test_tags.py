import io
import struct
import sys
import types

import tags


# --- Synthetic binary fixture helpers ---


def synchsafe(value: int) -> bytes:
    return bytes(
        [
            (value >> 21) & 0x7F,
            (value >> 14) & 0x7F,
            (value >> 7) & 0x7F,
            value & 0x7F,
        ]
    )


def id3v22_frame(frame_id: str, payload: bytes) -> bytes:
    size = len(payload)
    return frame_id.encode("ascii") + size.to_bytes(3, "big") + payload


def id3v22_text(frame_id: str, text: str, encoding: int = 0) -> bytes:
    codec = {0: "latin-1", 1: "utf-16", 2: "utf-16-be", 3: "utf-8"}[encoding]
    return id3v22_frame(frame_id, bytes([encoding]) + text.encode(codec))


def id3v23_frame(frame_id: str, payload: bytes) -> bytes:
    return frame_id.encode("ascii") + struct.pack(">I", len(payload)) + b"\x00\x00" + payload


def id3v23_text(frame_id: str, text: str, encoding: int = 0) -> bytes:
    codec = {0: "latin-1", 1: "utf-16", 2: "utf-16-be", 3: "utf-8"}[encoding]
    return id3v23_frame(frame_id, bytes([encoding]) + text.encode(codec))


def id3v24_frame(frame_id: str, payload: bytes) -> bytes:
    return frame_id.encode("ascii") + synchsafe(len(payload)) + b"\x00\x00" + payload


def id3v24_text(frame_id: str, text: str, encoding: int = 3) -> bytes:
    codec = {0: "latin-1", 1: "utf-16", 2: "utf-16-be", 3: "utf-8"}[encoding]
    return id3v24_frame(frame_id, bytes([encoding]) + text.encode(codec))


def build_id3v2(major: int, frames: bytes, declared_size: int | None = None, flags: int = 0) -> bytes:
    total = len(frames) if declared_size is None else declared_size
    return b"ID3" + bytes([major, 0, flags]) + synchsafe(total) + frames


def build_id3v1(
    title: str = "",
    artist: str = "",
    album: str = "",
    year: str = "",
    comment: str = "",
    track: int | None = None,
    genre: int = 255,
) -> bytes:
    if track is not None:
        comment_bytes = comment.encode("latin-1")[:28].ljust(28, b"\x00") + b"\x00" + bytes([track])
    else:
        comment_bytes = comment.encode("latin-1")[:30].ljust(30, b"\x00")
    return (
        b"TAG"
        + title.encode("latin-1")[:30].ljust(30, b"\x00")
        + artist.encode("latin-1")[:30].ljust(30, b"\x00")
        + album.encode("latin-1")[:30].ljust(30, b"\x00")
        + year.encode("latin-1")[:4].ljust(4, b"\x00")
        + comment_bytes
        + bytes([genre])
    )


def mp3_sync(length: int = 64) -> bytes:
    return b"\xff\xfb\x90\x00" + b"\x00" * max(0, length - 4)


def vorbis_comment_block(vendor: str, comments: list[str]) -> bytes:
    vendor_bytes = vendor.encode("utf-8")
    out = struct.pack("<I", len(vendor_bytes)) + vendor_bytes + struct.pack("<I", len(comments))
    for item in comments:
        encoded = item.encode("utf-8")
        out += struct.pack("<I", len(encoded)) + encoded
    return out


def flac_block(block_type: int, payload: bytes, last: bool = False) -> bytes:
    header = bytes([(0x80 if last else 0x00) | (block_type & 0x7F)]) + len(payload).to_bytes(3, "big")
    return header + payload


def mp4_box(name: str, payload: bytes) -> bytes:
    return struct.pack(">I", 8 + len(payload)) + name.encode("latin-1") + payload


def mp4_data(data_type: int, payload: bytes) -> bytes:
    return mp4_box("data", struct.pack(">II", data_type, 0) + payload)


def ogg_page(packet: bytes, serial: int = 1, seq: int = 0, header_type: int = 0) -> bytes:
    segments = []
    remaining = len(packet)
    while remaining >= 255:
        segments.append(255)
        remaining -= 255
    segments.append(remaining)
    return (
        b"OggS"
        + bytes([0, header_type])
        + struct.pack("<Q", 0)
        + struct.pack("<I", serial)
        + struct.pack("<I", seq)
        + struct.pack("<I", 0)
        + bytes([len(segments)])
        + bytes(segments)
        + packet
    )


class BytesReader:
    def __init__(self, data: bytes):
        self._buf = io.BytesIO(data)
        self._size = len(data)
        self.closed = False

    def read(self, size: int) -> bytes:
        return self._buf.read(size)

    def seek(self, offset: int, whence: int = 0) -> int:
        return self._buf.seek(offset, whence)

    def size(self) -> int:
        return self._size

    def close(self) -> None:
        self.closed = True


class NonSeekableReader:
    def __init__(self, data: bytes, *, raise_seek: bool = True, seek_result: object = False, fake_size: int = -1):
        self._buf = io.BytesIO(data)
        self._raise_seek = raise_seek
        self._seek_result = seek_result
        self._fake_size = fake_size
        self.closed = False

    def read(self, size: int) -> bytes:
        return self._buf.read(size)

    def seek(self, offset: int, whence: int = 0) -> object:
        if self._raise_seek:
            raise OSError("not seekable")
        return self._seek_result

    def size(self) -> int:
        return self._fake_size

    def close(self) -> None:
        self.closed = True


def open_map(mapping: dict[str, bytes]):
    def opener(path: str):
        if path not in mapping:
            raise OSError(f"missing: {path}")
        return BytesReader(mapping[path])

    return opener


# --- Tests ---


def test_mp3_id3v22_with_pic_skip_missing_title():
    pic_payload = b"\x00PNG\x00desc\x00" + (b"\x89PNG" * 3100)  # > 12 KB
    frames = b"".join(
        [
            id3v22_frame("PIC", pic_payload),
            id3v22_text("TP1", "Chip"),
            id3v22_text("TCM", "Composer"),
            id3v22_text("TAL", "Retro"),
            id3v22_text("TYE", "2020"),
            id3v22_text("TCO", "Chiptune"),
        ]
    )
    data = build_id3v2(2, frames) + mp3_sync()
    report = tags.inspect_file("/music/Escape from the City 8 Bit.mp3", open_map({"/music/Escape from the City 8 Bit.mp3": data}))

    assert report["status"] == "ok"
    assert report["container"] == "mp3"
    assert report["tagFormats"] == ["id3v2.2"]
    assert report["tags"]["title"] is None
    assert report["tags"]["artist"] == "Chip"
    assert report["tags"]["album"] == "Retro"
    assert report["tags"]["year"] == "2020"
    assert report["tags"]["genre"] == "Chiptune"
    assert report["hasArtwork"] is True
    assert report["truncated"] is False
    assert "PIC" in report["presentKeys"]
    assert "TP1" in report["presentKeys"]
    assert "TCM" in report["presentKeys"]
    assert report["issues"] == ["missing_title"]


def test_mp3_id3v23_utf16_and_id3v24_utf8_synchsafe():
    # ID3v2.3 with UTF-16 BOM and big-endian frame sizes
    v23_apic = b"\x00image/jpeg\x00\x03\x00" + (b"J" * 300)
    v23_frames = b"".join(
        [
            id3v23_text("TIT2", "Über Track\x00", encoding=1),
            id3v23_text("TPE1", "Lead Artist", encoding=1),
            id3v23_text("TPE2", "Album Artist", encoding=1),
            id3v23_text("TALB", "Great Album", encoding=1),
            id3v23_text("TRCK", "3/12", encoding=0),
            id3v23_text("TPOS", "1/2", encoding=0),
            id3v23_text("TYER", "1999", encoding=0),
            id3v23_text("TCON", "Synth", encoding=0),
            id3v23_frame("APIC", v23_apic),
        ]
    )
    v23_data = build_id3v2(3, v23_frames) + mp3_sync()
    r23 = tags.inspect_file("/v23.mp3", open_map({"/v23.mp3": v23_data}))

    assert r23["status"] == "ok"
    assert r23["container"] == "mp3"
    assert r23["tagFormats"] == ["id3v2.3"]
    assert r23["tags"] == {
        "title": "Über Track",
        "artist": "Lead Artist",
        "albumArtist": "Album Artist",
        "album": "Great Album",
        "track": "3/12",
        "disc": "1/2",
        "year": "1999",
        "genre": "Synth",
    }
    assert r23["hasArtwork"] is True
    assert r23["truncated"] is False
    assert r23["issues"] == []

    # ID3v2.4 with UTF-8, synchsafe frame size > 127, TDRC, and only TPE2 (no TPE1)
    long_title = "Synchsafe " + ("ä" * 100)  # > 127 UTF-8 bytes
    v24_frames = b"".join(
        [
            id3v24_text("TIT2", long_title, encoding=3),
            id3v24_text("TPE2", "Various Artists", encoding=3),
            id3v24_text("TALB", "Compilations", encoding=3),
            id3v24_text("TDRC", "2024-05-01", encoding=3),
            id3v24_text("TCON", "Electronic", encoding=3),
        ]
    )
    v24_data = build_id3v2(4, v24_frames) + mp3_sync()
    r24 = tags.inspect_file("/v24.mp3", open_map({"/v24.mp3": v24_data}))

    assert r24["status"] == "ok"
    assert r24["tagFormats"] == ["id3v2.4"]
    assert r24["tags"]["title"] == long_title
    assert r24["tags"]["artist"] is None
    assert r24["tags"]["albumArtist"] == "Various Artists"
    assert r24["tags"]["year"] == "2024-05-01"
    assert r24["issues"] == []


def test_mp3_id3v1_fallback_and_no_tags():
    # ID3v1-only
    v1_only = mp3_sync(256) + build_id3v1(
        title="Old Title",
        artist="Old Artist",
        album="Old Album",
        year="1995",
        track=7,
        genre=17,
    )
    r_v1 = tags.inspect_file("/v1.mp3", open_map({"/v1.mp3": v1_only}))
    assert r_v1["status"] == "ok"
    assert r_v1["container"] == "mp3"
    assert r_v1["tagFormats"] == ["id3v1"]
    assert r_v1["tags"]["title"] == "Old Title"
    assert r_v1["tags"]["artist"] == "Old Artist"
    assert r_v1["tags"]["album"] == "Old Album"
    assert r_v1["tags"]["year"] == "1995"
    assert r_v1["tags"]["track"] == "7"
    assert r_v1["tags"]["genre"] == "Rock"
    assert r_v1["issues"] == []

    # ID3v2 missing title falls back to ID3v1 title
    v2_partial = build_id3v2(3, id3v23_text("TPE1", "V2 Artist")) + mp3_sync(128) + build_id3v1(
        title="Fallback Title",
        artist="V1 Artist",
        album="Fallback Album",
    )
    r_both = tags.inspect_file("/both.mp3", open_map({"/both.mp3": v2_partial}))
    assert r_both["tagFormats"] == ["id3v2.3", "id3v1"]
    assert r_both["tags"]["title"] == "Fallback Title"
    assert r_both["tags"]["artist"] == "V2 Artist"
    assert r_both["tags"]["album"] == "Fallback Album"
    assert r_both["issues"] == []

    # Raw MP3 sync bytes with no tags
    raw = mp3_sync(256)
    r_raw = tags.inspect_file("/raw.mp3", open_map({"/raw.mp3": raw}))
    assert r_raw["status"] == "ok"
    assert r_raw["container"] == "mp3"
    assert r_raw["tagFormats"] == []
    assert r_raw["issues"] == ["no_tags"]


def test_mp3_truncated_and_oversized_frame_bounds():
    # (a) Header exceeding MAX_HEADER_BYTES stops and marks truncated, keeping parsed frames
    big_filler = id3v24_frame("PRIV", b"x" * (tags.MAX_HEADER_BYTES + 1024))
    head_frame = id3v24_text("TPE1", "Kept Artist")
    tail_frame = id3v24_text("TIT2", "Unreached Title")
    data_a = build_id3v2(4, head_frame + big_filler + tail_frame) + mp3_sync()
    r_a = tags.inspect_file("/a.mp3", open_map({"/a.mp3": data_a}))
    assert r_a["status"] == "ok"
    assert r_a["truncated"] is True
    assert r_a["tags"]["artist"] == "Kept Artist"
    assert r_a["tags"]["title"] is None

    # (b) APIC frame larger than MAX_TAG_SKIP_BYTES stops and marks truncated
    oversized_apic_header = b"APIC" + synchsafe(tags.MAX_TAG_SKIP_BYTES + 10) + b"\x00\x00" + b"\x00image/png\x00"
    data_b = build_id3v2(4, oversized_apic_header, declared_size=tags.MAX_TAG_SKIP_BYTES + 100)
    r_b = tags.inspect_file("/b.mp3", open_map({"/b.mp3": data_b}))
    assert r_b["status"] == "ok"
    assert r_b["hasArtwork"] is True
    assert r_b["truncated"] is True

    # (c) Frame claiming length past remaining tag bytes
    bad_frame = b"TIT2" + struct.pack(">I", 5000) + b"\x00\x00\x00short"
    data_c = build_id3v2(3, bad_frame, declared_size=20)
    r_c = tags.inspect_file("/c.mp3", open_map({"/c.mp3": data_c}))
    assert r_c["status"] == "ok"
    assert r_c["truncated"] is True

    # (d) File truncated mid-frame
    data_d = b"ID3\x04\x00\x00" + synchsafe(100) + b"TIT2\x00\x00"
    r_d = tags.inspect_file("/d.mp3", open_map({"/d.mp3": data_d}))
    assert r_d["status"] == "ok"
    assert r_d["truncated"] is True

    # (e) Extended header claiming size past tag_end stops before skipping
    ext_v23 = b"ID3\x03\x00\x40" + synchsafe(20) + struct.pack(">I", 500) + (b"\x00" * 16)
    r_e = tags.inspect_file("/e.mp3", open_map({"/e.mp3": ext_v23}))
    assert r_e["status"] == "ok"
    assert r_e["truncated"] is True

    ext_v24 = b"ID3\x04\x00\x40" + synchsafe(20) + synchsafe(25) + (b"\x00" * 16)
    r_f = tags.inspect_file("/f.mp3", open_map({"/f.mp3": ext_v24}))
    assert r_f["status"] == "ok"
    assert r_f["truncated"] is True

    # (f) Extended header past tag_end must not even attempt to seek/skip
    class TrackingReader(BytesReader):
        def __init__(self, data: bytes):
            super().__init__(data)
            self.seeks: list[tuple[int, int]] = []

        def seek(self, offset: int, whence: int = 0) -> int:
            self.seeks.append((offset, whence))
            return super().seek(offset, whence)

    tracker = TrackingReader(ext_v23 + mp3_sync(512))
    r_g = tags.inspect_file("/g.mp3", lambda _p: tracker)
    assert r_g["status"] == "ok"
    assert r_g["truncated"] is True
    # Only the ID3v1 tail seek may occur; no seek for the oversized extended header.
    assert all(offset != 14 + 500 for offset, _ in tracker.seeks)


def test_non_seekable_reader_degrades_gracefully():
    pic_payload = b"\x00PNG\x00\x00" + (b"P" * 4096)
    frames = id3v22_frame("PIC", pic_payload) + id3v22_text("TT2", "Stream Song") + id3v22_text("TP1", "Stream Artist")
    data = build_id3v2(2, frames) + mp3_sync() + build_id3v1(album="Tail Album")

    for kwargs in [
        {"raise_seek": True, "fake_size": -1},
        {"raise_seek": False, "seek_result": False, "fake_size": 0},
        {"raise_seek": False, "seek_result": -1, "fake_size": len(data)},
    ]:
        reader = NonSeekableReader(data, **kwargs)
        report = tags.inspect_file("http://stream/song.mp3", lambda _p, r=reader: r)
        assert report["status"] == "ok"
        assert report["container"] == "mp3"
        assert report["tagFormats"] == ["id3v2.2"]
        assert report["hasArtwork"] is True
        assert report["tags"]["title"] == "Stream Song"
        assert report["tags"]["artist"] == "Stream Artist"
        assert report["tags"]["album"] is None
        assert report["truncated"] is False
        assert reader.closed is True


def test_non_seekable_m4a_marks_truncated():
    ftyp = mp4_box("ftyp", b"M4A \x00\x00\x00\x00M4A mp42")
    reader = NonSeekableReader(ftyp + b"\x00" * 64, raise_seek=False, seek_result=-1, fake_size=-1)
    report = tags.inspect_file("http://stream/song.m4a", lambda _p: reader)
    assert report["status"] == "ok"
    assert report["container"] == "m4a"
    assert report["truncated"] is True
    assert reader.closed is True


def test_flac_vorbis_comment_and_picture():
    streaminfo = b"\x00" * 34
    vc = vorbis_comment_block(
        "test-encoder",
        [
            "TITLE=Flac Song",
            "ARTIST=Flac Artist",
            "ALBUMARTIST=Flac Album Artist",
            "ALBUM=Flac Album",
            "TRACKNUMBER=4",
            "DISCNUMBER=2",
            "DATE=2021",
            "GENRE=Jazz",
            "CUSTOMTAG=hello",
        ],
    )
    picture = b"\x00" * 64
    data = (
        b"fLaC"
        + flac_block(0, streaminfo, last=False)
        + flac_block(4, vc, last=False)
        + flac_block(6, picture, last=True)
    )
    report = tags.inspect_file("/music/track.flac", open_map({"/music/track.flac": data}))

    assert report["status"] == "ok"
    assert report["container"] == "flac"
    assert report["tagFormats"] == ["vorbis"]
    assert report["hasArtwork"] is True
    assert report["truncated"] is False
    assert report["tags"] == {
        "title": "Flac Song",
        "artist": "Flac Artist",
        "albumArtist": "Flac Album Artist",
        "album": "Flac Album",
        "track": "4",
        "disc": "2",
        "year": "2021",
        "genre": "Jazz",
    }
    for key in ["TITLE", "ARTIST", "ALBUMARTIST", "ALBUM", "TRACKNUMBER", "DISCNUMBER", "DATE", "GENRE", "CUSTOMTAG"]:
        assert key in report["presentKeys"]
    assert report["issues"] == []


def test_m4a_ilst_atoms():
    ftyp = mp4_box("ftyp", b"M4A \x00\x00\x00\x00M4A mp42")
    ilst_children = b"".join(
        [
            mp4_box("\xa9nam", mp4_data(1, "Apple Track".encode("utf-8"))),
            mp4_box("\xa9ART", mp4_data(1, "Apple Artist".encode("utf-8"))),
            mp4_box("aART", mp4_data(1, "Apple Album Artist".encode("utf-8"))),
            mp4_box("\xa9alb", mp4_data(1, "Apple Album".encode("utf-8"))),
            mp4_box("trkn", mp4_data(0, struct.pack(">HHHH", 0, 5, 10, 0))),
            mp4_box("disk", mp4_data(0, struct.pack(">HHH", 0, 1, 2))),
            mp4_box("\xa9day", mp4_data(1, b"2023")),
            mp4_box("\xa9gen", mp4_data(1, b"Indie")),
            mp4_box("covr", mp4_data(13, b"\xff\xd8\xff\xe0" + b"0" * 32)),
        ]
    )
    ilst = mp4_box("ilst", ilst_children)
    meta = mp4_box("meta", b"\x00\x00\x00\x00" + ilst)
    udta = mp4_box("udta", meta)
    moov = mp4_box("moov", udta)
    data = ftyp + moov

    report = tags.inspect_file("/music/track.m4a", open_map({"/music/track.m4a": data}))
    assert report["status"] == "ok"
    assert report["container"] == "m4a"
    assert report["tagFormats"] == ["mp4"]
    assert report["hasArtwork"] is True
    assert report["tags"] == {
        "title": "Apple Track",
        "artist": "Apple Artist",
        "albumArtist": "Apple Album Artist",
        "album": "Apple Album",
        "track": "5/10",
        "disc": "1/2",
        "year": "2023",
        "genre": "Indie",
    }
    for key in ["©nam", "©ART", "aART", "©alb", "trkn", "disk", "©day", "©gen", "covr"]:
        assert key in report["presentKeys"]
    assert report["issues"] == []


def test_ogg_vorbis_and_opus_comments():
    vorbis_id = b"\x01vorbis" + b"\x00" * 23
    vorbis_comments = b"\x03vorbis" + vorbis_comment_block(
        "libvorbis",
        ["TITLE=Ogg Title", "ARTIST=Ogg Artist", "ALBUM=Ogg Album", "DATE=2018", "GENRE=Folk"],
    ) + b"\x01"
    ogg_data = ogg_page(vorbis_id, seq=0, header_type=2) + ogg_page(vorbis_comments, seq=1)

    r_ogg = tags.inspect_file("/music/track.ogg", open_map({"/music/track.ogg": ogg_data}))
    assert r_ogg["status"] == "ok"
    assert r_ogg["container"] == "ogg"
    assert r_ogg["tagFormats"] == ["vorbis"]
    assert r_ogg["tags"]["title"] == "Ogg Title"
    assert r_ogg["tags"]["artist"] == "Ogg Artist"
    assert r_ogg["tags"]["album"] == "Ogg Album"
    assert r_ogg["tags"]["year"] == "2018"
    assert r_ogg["tags"]["genre"] == "Folk"
    assert r_ogg["issues"] == []

    opus_head = b"OpusHead" + b"\x01\x02" + b"\x00" * 9
    opus_tags = b"OpusTags" + vorbis_comment_block(
        "libopus",
        ["TITLE=Opus Title", "ARTIST=Opus Artist", "ALBUM=Opus Album"],
    )
    opus_data = ogg_page(opus_head, seq=0, header_type=2) + ogg_page(opus_tags, seq=1)

    r_opus = tags.inspect_file("/music/track.opus", open_map({"/music/track.opus": opus_data}))
    assert r_opus["status"] == "ok"
    assert r_opus["container"] == "opus"
    assert r_opus["tagFormats"] == ["opus"]
    assert r_opus["tags"]["title"] == "Opus Title"
    assert r_opus["tags"]["artist"] == "Opus Artist"
    assert r_opus["tags"]["album"] == "Opus Album"
    assert r_opus["issues"] == []


def test_unreadable_unsupported_and_caps():
    # Unreadable (OSError)
    r_unreadable = tags.inspect_file("/missing.mp3", open_map({}))
    assert r_unreadable["status"] == "unreadable"
    assert r_unreadable["issues"] == ["unreadable"]
    assert r_unreadable["tagFormats"] == []

    # Unexpected error during read
    class ExplodingReader:
        def read(self, _size: int) -> bytes:
            raise RuntimeError("boom")

        def seek(self, _offset: int, _whence: int = 0) -> int:
            return 0

        def size(self) -> int:
            return 100

        def close(self) -> None:
            pass

    r_err = tags.inspect_file("/boom.mp3", lambda _p: ExplodingReader())
    assert r_err["status"] == "error"
    assert r_err["issues"] == ["read_error"]

    # WAV unsupported
    wav_data = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 32
    r_wav = tags.inspect_file("/song.wav", open_map({"/song.wav": wav_data}))
    assert r_wav["status"] == "unsupported"
    assert r_wav["container"] == "wav"
    assert r_wav["issues"] == ["unsupported_format"]

    # Unknown unsupported
    r_unk = tags.inspect_file("/song.bin", open_map({"/song.bin": b"NOTAUDIO12345678"}))
    assert r_unk["status"] == "unsupported"
    assert r_unk["container"] == "unknown"
    assert r_unk["issues"] == ["unsupported_format"]

    # Caps: > MAX_PRESENT_KEYS unique keys and > MAX_FIELD_LENGTH value
    long_val = "A" * (tags.MAX_FIELD_LENGTH + 150)
    many_comments = [f"TITLE={long_val}"] + [f"KEY{i:02d}=val" for i in range(40)]
    vc = vorbis_comment_block("cap-test", many_comments)
    flac_data = b"fLaC" + flac_block(4, vc, last=True)
    r_cap = tags.inspect_file("/cap.flac", open_map({"/cap.flac": flac_data}))
    assert len(r_cap["presentKeys"]) == tags.MAX_PRESENT_KEYS
    assert len(r_cap["tags"]["title"]) == tags.MAX_FIELD_LENGTH


def test_inspect_tags_batches_and_isolates_errors():
    files = [f"/f/{i}.mp3" for i in range(12)]
    mapping = {f: mp3_sync() for f in files if f != "/f/4.mp3"}
    batches = []
    results = tags.inspect_tags(files, open_map(mapping), batches.append)

    assert len(results) == 12
    assert len(batches) == 2
    assert batches[0]["offset"] == 0
    assert len(batches[0]["results"]) == 10
    assert batches[1]["offset"] == 10
    assert len(batches[1]["results"]) == 2
    assert results[4]["status"] == "unreadable"
    assert results[0]["status"] == "ok"
    assert results[11]["status"] == "ok"


def test_handle_inspect_decodes_once_and_emits_errors():
    seen_paths = []
    replies = []
    logs = []

    def opener(path: str):
        seen_paths.append(path)
        return BytesReader(build_id3v2(3, id3v23_text("TIT2", "Decoded")) + mp3_sync())

    # Percent-encoded once by frontend so Kodi won't split commas:
    # "http://host/foo%20bar.mp3" -> "http%3A%2F%2Fhost%2Ffoo%2520bar.mp3"
    tags.handle_inspect(["req-1", "http%3A%2F%2Fhost%2Ffoo%2520bar.mp3"], opener, replies.append, logs.append)
    assert seen_paths == ["http://host/foo%20bar.mp3"]
    assert len(replies) == 2
    assert replies[0]["partial"] is True
    assert replies[0]["request"] == "req-1"
    assert replies[0]["ok"] is True
    assert replies[1]["request"] == "req-1"
    assert replies[1]["ok"] is True
    assert replies[1]["results"][0]["file"] == "http://host/foo%20bar.mp3"
    assert replies[1]["results"][0]["tags"]["title"] == "Decoded"
    assert logs == []

    # Invalid request (missing request id)
    bad_replies = []
    tags.handle_inspect([], opener, bad_replies.append, logs.append)
    assert bad_replies == [{"request": "", "ok": False, "error": "invalid_request"}]

    # Fatal failure inside inspect_tags
    fail_replies = []
    fail_logs = []

    def broken_notify(payload: dict) -> None:
        if payload.get("partial"):
            raise RuntimeError("notify boom")
        fail_replies.append(payload)

    tags.handle_inspect(["req-2", "/x.mp3"], opener, broken_notify, fail_logs.append)
    assert fail_replies == [{"request": "req-2", "ok": False, "error": "failed"}]
    assert len(fail_logs) == 1


def test_xbmcvfs_reader_wraps_file_methods(monkeypatch):
    class FakeVfsFile:
        def __init__(self, path: str):
            self.path = path
            self._buf = io.BytesIO(b"ID3hello")
            self.closed = False

        def readBytes(self, size: int = 0) -> bytearray:
            return bytearray(self._buf.read(size))

        def seek(self, offset: int, whence: int = 0) -> int:
            return self._buf.seek(offset, whence)

        def size(self) -> int:
            return 8

        def close(self) -> None:
            self.closed = True

    fake_mod = types.SimpleNamespace(File=FakeVfsFile)
    monkeypatch.setitem(sys.modules, "xbmcvfs", fake_mod)

    reader = tags.open_xbmcvfs_file("/music/x.mp3")
    assert isinstance(reader, tags.XbmcVfsReader)
    chunk = reader.read(3)
    assert chunk == b"ID3"
    assert isinstance(chunk, bytes)
    assert reader.size() == 8
    reader.seek(0)
    assert reader.read(8) == b"ID3hello"
    reader.close()

    # Negative seek sentinel (-1) from xbmcvfs.File is normalized to False.
    class UnseekableVfsFile(FakeVfsFile):
        def seek(self, offset: int, whence: int = 0) -> int:
            return -1

    monkeypatch.setitem(sys.modules, "xbmcvfs", types.SimpleNamespace(File=UnseekableVfsFile))
    unseekable = tags.open_xbmcvfs_file("/music/stream.mp3")
    assert unseekable.seek(4) is False
    unseekable.close()


def test_load_excludefromscan_patterns(tmp_path):
    assert tags.load_excludefromscan_patterns(str(tmp_path / "missing.xml")) == []

    malformed = tmp_path / "malformed.xml"
    malformed.write_text("<advancedsettings><audio>", encoding="utf-8")
    assert tags.load_excludefromscan_patterns(str(malformed)) == []

    settings = tmp_path / "advancedsettings.xml"
    settings.write_text(
        """<advancedsettings>
  <audio>
    <excludefromscan>
      <regexp>/samples/</regexp>
      <regexp>   </regexp>
      <regexp></regexp>
      <regexp>[invalid(regex</regexp>
      <regexp>\\.bak$</regexp>
    </excludefromscan>
  </audio>
</advancedsettings>""",
        encoding="utf-8",
    )
    patterns = tags.load_excludefromscan_patterns(str(settings))
    assert len(patterns) == 2
    assert patterns[0].search("/music/SAMPLES/loop.mp3") is not None
    assert patterns[1].search("/music/track.BAK") is not None
    assert patterns[0].search("/music/album/track.mp3") is None


def test_nomedia_in_ancestors_walks_caches_and_stops_safely():
    calls: list[str] = []

    def make_exists(markers: set[str], failing: set[str] = set()):
        def exists(path: str) -> bool:
            calls.append(path)
            if path in failing:
                raise OSError("network unreachable")
            return path in markers

        return exists

    # Same directory
    cache: dict[str, bool] = {}
    calls.clear()
    exists = make_exists({"/music/excluded/.nomedia"})
    assert tags.nomedia_in_ancestors("/music/excluded/a.mp3", exists, cache) is True
    assert calls == ["/music/excluded/.nomedia"]

    # Second file in same directory hits cache
    assert tags.nomedia_in_ancestors("/music/excluded/b.mp3", exists, cache) is True
    assert calls == ["/music/excluded/.nomedia"]

    # Parent directory hit and memoization across siblings
    cache = {}
    calls.clear()
    exists = make_exists({"/music/.nomedia"})
    assert tags.nomedia_in_ancestors("/music/sub/a.mp3", exists, cache) is True
    assert calls == ["/music/sub/.nomedia", "/music/.nomedia"]
    assert tags.nomedia_in_ancestors("/music/sub/b.mp3", exists, cache) is True
    assert calls == ["/music/sub/.nomedia", "/music/.nomedia"]

    # Stops before bare URI scheme (never checks "smb://.nomedia")
    cache = {}
    calls.clear()
    exists = make_exists(set())
    assert tags.nomedia_in_ancestors("smb://nas/share/track.mp3", exists, cache) is False
    assert calls == ["smb://nas/share/.nomedia", "smb://nas/.nomedia"]

    # Skips archive entry URIs without calling exists
    cache = {}
    calls.clear()
    for scheme in ("zip", "rar", "tar", "gz", "bz2", "7z"):
        uri = f"{scheme}://http%3a%2f%2fserver%2fost.zip/Disc/track.mp3"
        assert tags.nomedia_in_ancestors(uri, make_exists({"zip://.nomedia"}), cache) is False
    assert calls == []

    # OSError from exists is treated as False and cached
    cache = {}
    calls.clear()
    exists = make_exists({"/music/.nomedia"}, failing={"/music/bad/.nomedia"})
    assert tags.nomedia_in_ancestors("/music/bad/track.mp3", exists, cache) is True
    assert calls == ["/music/bad/.nomedia", "/music/.nomedia"]
    assert cache["/music/bad/"] is False

    # Windows paths
    cache = {}
    calls.clear()
    exists = make_exists({"C:\\Music\\.nomedia"})
    assert tags.nomedia_in_ancestors("C:\\Music\\Sub\\track.mp3", exists, cache) is True
    assert calls == ["C:\\Music\\Sub\\.nomedia", "C:\\Music\\.nomedia"]


def test_inspect_file_prepends_exclusions_and_preserves_tags():
    import re

    full_mp3 = (
        build_id3v2(
            3,
            id3v23_text("TIT2", "Hidden Track")
            + id3v23_text("TPE1", "Quiet Band")
            + id3v23_text("TALB", "Secret Album"),
        )
        + mp3_sync()
    )
    missing_title_mp3 = build_id3v2(3, id3v23_text("TPE1", "Artist") + id3v23_text("TALB", "Album")) + mp3_sync()
    patterns = [re.compile(r"/excluded/", re.IGNORECASE)]

    # Excluded by regex takes precedence over .nomedia
    checked: list[str] = []

    def exists_nomedia(p: str) -> bool:
        checked.append(p)
        return p == "/music/excluded/.nomedia"

    report_excluded = tags.inspect_file(
        "/music/excluded/Hidden.mp3",
        open_map({"/music/excluded/Hidden.mp3": full_mp3}),
        exclude_patterns=patterns,
        exists=exists_nomedia,
    )
    assert report_excluded["status"] == "ok"
    assert report_excluded["issues"] == ["excluded_from_scan"]
    assert report_excluded["tags"]["title"] == "Hidden Track"
    assert report_excluded["tags"]["artist"] == "Quiet Band"
    assert report_excluded["tags"]["album"] == "Secret Album"
    assert checked == []

    # Excluded by .nomedia keeps full tags and issues list
    report_nomedia = tags.inspect_file(
        "/music/nomedia/Hidden.mp3",
        open_map({"/music/nomedia/Hidden.mp3": full_mp3}),
        exists=lambda p: p == "/music/nomedia/.nomedia",
    )
    assert report_nomedia["status"] == "ok"
    assert report_nomedia["issues"] == ["nomedia"]
    assert report_nomedia["tags"]["title"] == "Hidden Track"

    # Prepends exclusion before tag-level issues
    report_both = tags.inspect_file(
        "/music/nomedia/Partial.mp3",
        open_map({"/music/nomedia/Partial.mp3": missing_title_mp3}),
        exists=lambda p: p == "/music/nomedia/.nomedia",
    )
    assert report_both["issues"] == ["nomedia", "missing_title"]


def test_inspect_tags_shares_nomedia_cache():
    mp3 = build_id3v2(3, id3v23_text("TIT2", "Song")) + mp3_sync()
    files = ["/music/dir/1.mp3", "/music/dir/2.mp3", "/music/dir/3.mp3"]
    checked: list[str] = []

    def exists(p: str) -> bool:
        checked.append(p)
        return p == "/music/dir/.nomedia"

    results = tags.inspect_tags(files, open_map({f: mp3 for f in files}), lambda _b: None, exists=exists)
    assert all(r["issues"][0] == "nomedia" for r in results)
    assert checked == ["/music/dir/.nomedia"]


def test_playlists_handle_loads_advancedsettings_and_forwards_exists(tmp_path):
    import playlists

    settings = tmp_path / "advancedsettings.xml"
    settings.write_text(
        "<advancedsettings><audio><excludefromscan><regexp>/skip/</regexp></excludefromscan></audio></advancedsettings>",
        encoding="utf-8",
    )
    mp3 = (
        build_id3v2(
            3,
            id3v23_text("TIT2", "Song") + id3v23_text("TPE1", "Artist") + id3v23_text("TALB", "Album"),
        )
        + mp3_sync()
    )
    replies = []
    playlists.handle(
        ["inspect_tags", "req-ex", "/music/skip/a.mp3", "/music/nm/b.mp3"],
        str(tmp_path),
        lambda _m, _p: (_ for _ in ()).throw(AssertionError("unexpected rpc")),
        lambda _r: None,
        notify_tags=replies.append,
        open_file=open_map({"/music/skip/a.mp3": mp3, "/music/nm/b.mp3": mp3}),
        advancedsettings_path=str(settings),
        exists=lambda p: p == "/music/nm/.nomedia",
    )
    final = replies[-1]
    assert final["ok"] is True
    assert final["results"][0]["issues"] == ["excluded_from_scan"]
    assert final["results"][1]["issues"] == ["nomedia"]


def test_empty_read_reports_unreadable():
    report = tags.inspect_file("/empty.mp3", open_map({"/empty.mp3": b""}))
    assert report["status"] == "unreadable"
    assert report["container"] == "unknown"
    assert report["issues"] == ["unreadable"]


def test_close_error_does_not_abort_batch():
    class FailingCloseReader:
        def __init__(self, data: bytes):
            self._data = data
            self._offset = 0

        def read(self, size: int) -> bytes:
            chunk = self._data[self._offset : self._offset + size]
            self._offset += len(chunk)
            return chunk

        def seek(self, offset: int, whence: int = 0) -> int:
            if whence == 2:
                self._offset = len(self._data) + offset
            elif whence == 1:
                self._offset += offset
            else:
                self._offset = offset
            return self._offset

        def size(self) -> int:
            return len(self._data)

        def close(self) -> None:
            raise OSError("close failed")

    files = ["/a.mp3", "/b.mp3"]
    data = mp3_sync()
    batches = []
    results = tags.inspect_tags(files, lambda _p: FailingCloseReader(data), batches.append)

    assert len(results) == 2
    assert all(r["status"] == "ok" for r in results)
    assert len(batches) == 1


def _write_music_db(path, paths: list[str]) -> None:
    import sqlite3

    conn = sqlite3.connect(str(path))
    try:
        conn.execute("CREATE TABLE path (idPath INTEGER PRIMARY KEY, strPath TEXT)")
        conn.executemany("INSERT INTO path (strPath) VALUES (?)", [(p,) for p in paths])
        conn.commit()
    finally:
        conn.close()


def test_load_scanned_paths_picks_highest_numeric_db_and_degrades_gracefully(tmp_path):
    assert tags.load_scanned_paths(str(tmp_path)) is None

    _write_music_db(tmp_path / "MyMusic83.db", ["http://old/music/"])
    _write_music_db(tmp_path / "MyMusic100.db", ["http://192.168.100.113/music/", "/"])
    loaded = tags.load_scanned_paths(str(tmp_path))
    assert loaded == frozenset({"http://192.168.100.113/music", "/"})

    empty_dir = tmp_path / "empty"
    empty_dir.mkdir()
    _write_music_db(empty_dir / "MyMusic83.db", [])
    assert tags.load_scanned_paths(str(empty_dir)) == frozenset()

    corrupt_dir = tmp_path / "corrupt"
    corrupt_dir.mkdir()
    (corrupt_dir / "MyMusic83.db").write_bytes(b"not sqlite")
    assert tags.load_scanned_paths(str(corrupt_dir)) is None


def test_is_in_scanned_paths_matches_dir_ancestor_and_archive_container():
    scanned = frozenset({"http://192.168.100.113/music", "http://192.168.100.113/media/Soundtracks"})
    assert tags.is_in_scanned_paths("/any/file.mp3", None) is None
    assert tags.is_in_scanned_paths("http://192.168.100.113/music/New%20Album/01.mp3", scanned) is True
    assert (
        tags.is_in_scanned_paths(
            "zip://http%3a%2f%2f192.168.100.113%2fmusic%2fAlbum%2520A.zip/01.mp3",
            scanned,
        )
        is True
    )
    assert (
        tags.is_in_scanned_paths(
            "dav://100.75.177.31/Audio/weeding/Myst%205%20End%20of%20Ages/01%20Descent.mp3",
            scanned,
        )
        is False
    )
    assert tags.is_in_scanned_paths("http://192.168.100.113/media/Other/01.mp3", scanned) is False


def test_inspect_file_marks_not_in_library_path_and_keeps_tags():
    data = mp3_sync() + build_id3v1(title="Descent", artist="Tim Larkin", album="Myst 5")
    path = "dav://100.75.177.31/Audio/weeding/Myst%205%20End%20of%20Ages/01%20Descent.mp3"
    scanned = frozenset({"http://192.168.100.113/music"})

    report = tags.inspect_file(path, open_map({path: data}), scanned_paths=scanned)
    assert report["status"] == "ok"
    assert report["tags"]["title"] == "Descent"
    assert report["tags"]["artist"] == "Tim Larkin"
    assert report["issues"] == ["not_in_library_path"]

    # Explicit .nomedia exclusion takes precedence over not_in_library_path.
    nomedia_report = tags.inspect_file(
        path,
        open_map({path: data}),
        exists=lambda p: p.endswith("Myst%205%20End%20of%20Ages/.nomedia"),
        scanned_paths=scanned,
    )
    assert nomedia_report["issues"] == ["nomedia"]


def test_check_folder_reports_exclusion_nomedia_or_not_in_library_path():
    scanned = frozenset({"http://192.168.100.113/music"})
    patterns = [tags.re.compile(r"/weeding/", tags.re.IGNORECASE)]
    dav_dir = "dav://100.75.177.31/Audio/weeding/0%20A.D/"

    assert tags.check_folder(dav_dir, exclude_patterns=patterns, scanned_paths=scanned) == "excluded_from_scan"
    assert (
        tags.check_folder(
            "/music/Excluded",
            exists=lambda p: p == "/music/Excluded/.nomedia",
            scanned_paths=frozenset({"/music"}),
        )
        == "nomedia"
    )
    assert tags.check_folder(dav_dir, scanned_paths=scanned) == "not_in_library_path"
    assert tags.check_folder("http://192.168.100.113/music/New%20Album/", scanned_paths=scanned) is None

    replies = []
    tags.handle_check_folder(
        ["c1", "dav://100.75.177.31/Audio/weeding/0%2520A.D/"],
        replies.append,
        scanned_paths=scanned,
    )
    assert replies == [
        {
            "request": "c1",
            "ok": True,
            "folder": dav_dir,
            "reason": "not_in_library_path",
        }
    ]

