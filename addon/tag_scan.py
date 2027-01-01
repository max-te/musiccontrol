"""Kodi scan-exclusion rules, .nomedia checks, and MyMusic path-table lookups."""

import os
import re
import sqlite3
import xml.etree.ElementTree as ET
from collections.abc import Callable, Sequence
from pathlib import Path
from urllib.parse import unquote

_ARCHIVE_SCHEME_RE = re.compile(r"^(?:zip|rar|tar|gz|bz2|7z)://", re.IGNORECASE)
_MUSIC_DB_RE = re.compile(r"^MyMusic(\d+)\.db$")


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
