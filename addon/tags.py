"""Pure-stdlib audio tag inspector run through Kodi's xbmcvfs."""

import re
import traceback
from collections.abc import Callable, Sequence
from urllib.parse import unquote

from tag_parsers import (
    MAX_FIELD_LENGTH,
    MAX_HEADER_BYTES,
    MAX_PRESENT_KEYS,
    MAX_TAG_SKIP_BYTES,
    FileReader,
    ParseState,
    empty_fields,
    parse_flac,
    parse_id3v1,
    parse_id3v2,
    parse_mp4,
    parse_ogg,
    read_exact,
    seek_succeeded,
)
from tag_scan import (
    check_folder,
    exclusion_reason,
    is_in_scanned_paths,
    load_excludefromscan_patterns,
    load_scanned_paths,
    nomedia_in_ancestors,
)

__all__ = [
    "MAX_FIELD_LENGTH",
    "MAX_HEADER_BYTES",
    "MAX_PRESENT_KEYS",
    "MAX_TAG_SKIP_BYTES",
    "PROGRESS_BATCH",
    "FileReader",
    "XbmcVfsReader",
    "check_folder",
    "derive_issues",
    "empty_fields",
    "exclusion_reason",
    "handle_check_folder",
    "handle_inspect",
    "inspect_file",
    "inspect_tags",
    "is_in_scanned_paths",
    "load_excludefromscan_patterns",
    "load_scanned_paths",
    "nomedia_in_ancestors",
    "open_xbmcvfs_file",
    "re",
]

PROGRESS_BATCH = 10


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
        return result if seek_succeeded(result) else False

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
        if seek_succeeded(result):
            self._offset = len(self._prefix)
        return result

    def size(self) -> int:
        return self._reader.size()

    def close(self) -> None:
        self._reader.close()


def _report_from_state(file_path: str, state: ParseState, exclusion: str | None) -> dict:
    return _build_report(
        file_path,
        "ok",
        state.container,
        state.tag_formats,
        state.tags,
        state.present_keys,
        state.truncated,
        state.has_artwork,
        exclusion=exclusion,
    )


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
        head = read_exact(reader, 16)
        if not head:
            return _build_report(path, "unreadable", "unknown", exclusion=exclusion)
        if head.startswith(b"ID3"):
            source: FileReader = _PrefixedReader(head[10:], reader) if len(head) > 10 else reader
            state = ParseState(source, "mp3")
            state.bytes_read = min(len(head), 10)
            parse_id3v2(state, head[:10])
            parse_id3v1(state)
            return _report_from_state(path, state, exclusion)

        if head.startswith(b"fLaC"):
            source = _PrefixedReader(head[4:], reader) if len(head) > 4 else reader
            state = ParseState(source, "flac")
            state.bytes_read = 4
            parse_flac(state)
            return _report_from_state(path, state, exclusion)

        if len(head) >= 8 and head[4:8] == b"ftyp":
            state = ParseState(reader, "m4a")
            state.bytes_read = len(head)
            parse_mp4(state)
            return _report_from_state(path, state, exclusion)

        if head.startswith(b"OggS"):
            state = ParseState(_PrefixedReader(head, reader), "ogg")
            state.bytes_read = 0
            parse_ogg(state)
            return _report_from_state(path, state, exclusion)

        if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WAVE":
            return _build_report(path, "unsupported", "wav", exclusion=exclusion)

        is_mp3_sync = len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0
        if is_mp3_sync or path.lower().endswith(".mp3"):
            state = ParseState(reader, "mp3")
            found_v1 = parse_id3v1(state)
            if is_mp3_sync or found_v1:
                return _report_from_state(path, state, exclusion)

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


def _run_tag_handler(
    argv: list[str],
    notify: Callable[[dict], None],
    log: Callable[[str], None],
    run: Callable[[str], dict | None],
) -> None:
    request = argv[0] if argv else ""
    try:
        payload = run(request)
        if payload is None:
            reply = {"request": request, "ok": False, "error": "invalid_request"}
        else:
            reply = {"request": request, "ok": True, **payload}
    except Exception:
        log(traceback.format_exc())
        reply = {"request": request, "ok": False, "error": "failed"}
    notify(reply)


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
    def run(request: str) -> dict | None:
        if len(argv) != 2 or not request or not argv[1]:
            return None
        folder = unquote(argv[1])
        reason = check_folder(
            folder,
            exclude_patterns=exclude_patterns,
            exists=exists,
            scanned_paths=scanned_paths,
        )
        return {"folder": folder, "reason": reason}

    _run_tag_handler(argv, notify, log, run)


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
    def run(request: str) -> dict | None:
        if not argv or not request:
            return None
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
        return {"results": results}

    _run_tag_handler(argv, notify, log, run)
