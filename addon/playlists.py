"""Saved-playlist helper: runs via Addons.ExecuteAddon, replies via NotifyAll."""

import json
import os
import sys
import tempfile
import traceback
from collections.abc import Callable
from typing import Any
from urllib.parse import unquote

SENDER = "webinterface.musiccontrol"
SONG_PROPERTIES = ["title", "displayartist", "albumid", "album", "track", "disc", "duration", "thumbnail"]
# Entries looked up between two progress messages of a read.
PROGRESS_BATCH = 25


class RpcError(Exception):
    """Raised by the injected rpc function on a JSON-RPC error."""


class PlaylistError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def check_name(raw: str) -> str:
    name = raw.strip()
    if not name or "/" in name or "\\" in name or name.startswith("."):
        raise PlaylistError("invalid_name")
    return name


def path_of(folder: str, name: str) -> bytes:
    # bytes, because Kodi's Python has an ASCII filesystem encoding
    return os.path.join(folder.encode("utf-8"), (name + ".m3u").encode("utf-8"))


def read_paths(path: bytes) -> list[str]:
    try:
        with open(path, encoding="utf-8") as handle:
            lines = [line.strip() for line in handle]
    except FileNotFoundError:
        raise PlaylistError("not_found") from None
    return [line for line in lines if line and not line.startswith("#")]


def look_up_entry(file: str, rpc: Callable[[str, dict], dict]) -> dict:
    try:
        details = rpc("Files.GetFileDetails", {"file": file, "media": "music", "properties": SONG_PROPERTIES})
    except RpcError:
        return {"file": file, "song": None}
    song = dict(details["filedetails"])
    if song.get("type") != "song" or "id" not in song:
        return {"file": file, "song": None}
    song["songid"] = song.pop("id")
    return {"file": file, "song": song}


def look_up_entries(files: list[str], rpc: Callable[[str, dict], dict], progress: Callable[[dict], None]) -> list[dict]:
    """Looks up every file, reporting each batch of looked-up entries."""
    entries: list[dict] = []
    for start in range(0, len(files), PROGRESS_BATCH):
        batch = [look_up_entry(file, rpc) for file in files[start : start + PROGRESS_BATCH]]
        progress({"offset": start, "entries": batch})
        entries.extend(batch)
    return entries


def read_entries(path: bytes, rpc: Callable[[str, dict], dict], progress: Callable[[dict], None]) -> list[dict]:
    """Looks up every entry, reporting the paths first and then each batch of looked-up entries."""
    files = read_paths(path)
    progress({"files": files})
    return look_up_entries(files, rpc, progress)


def resolve_entry(entry: str, rpc: Callable[[str, dict], dict]) -> str:
    kind, _, value = entry.partition(":")
    if kind == "file" and value:
        return value
    if kind == "song" and value.isdecimal():
        try:
            details = rpc("AudioLibrary.GetSongDetails", {"songid": int(value), "properties": ["file"]})
        except RpcError:
            raise PlaylistError("unknown_song") from None
        return details["songdetails"]["file"]
    raise ValueError(f"bad entry: {entry}")


def write_playlist(path: bytes, files: list[str]) -> None:
    content = "#EXTM3U\n" + "".join(f"{file}\n" for file in files)
    temporary = tempfile.NamedTemporaryFile(dir=os.path.dirname(path), suffix=b".tmp", delete=False, mode="w", encoding="utf-8")
    try:
        with temporary:
            temporary.write(content)
        os.replace(temporary.name, path)
    except BaseException:
        if os.path.exists(temporary.name):
            os.remove(temporary.name)
        raise


def create(folder: str, name: str, entries: list[str], rpc: Callable[[str, dict], dict]) -> dict:
    path = path_of(folder, name)
    if os.path.exists(path):
        raise PlaylistError("exists")
    files = [resolve_entry(entry, rpc) for entry in entries]
    write_playlist(path, files)
    return {"changed": [name]}


def append(folder: str, name: str, entries: list[str], rpc: Callable[[str, dict], dict]) -> dict:
    path = path_of(folder, name)
    files = read_paths(path)
    known = set(files)
    added: list[str] = []
    for entry in entries:
        file = resolve_entry(entry, rpc)
        if file not in known:
            known.add(file)
            added.append(file)
    if added:
        write_playlist(path, files + added)
    return {"changed": [name] if added else [], "added": len(added)}


def position_in(files: list[str], raw: str) -> int:
    if not raw.isdecimal():
        raise ValueError(f"bad position: {raw}")
    position = int(raw)
    # The other device may have shortened the playlist since this device read it.
    if position >= len(files):
        raise PlaylistError("bad_position")
    return position


def remove(folder: str, name: str, raw_position: str) -> dict:
    path = path_of(folder, name)
    files = read_paths(path)
    del files[position_in(files, raw_position)]
    write_playlist(path, files)
    return {"changed": [name]}


def move(folder: str, name: str, raw_from: str, raw_to: str) -> dict:
    path = path_of(folder, name)
    files = read_paths(path)
    source, target = position_in(files, raw_from), position_in(files, raw_to)
    files.insert(target, files.pop(source))
    write_playlist(path, files)
    return {"changed": [name]}


def rename(folder: str, old: str, new: str) -> dict:
    old_path = path_of(folder, old)
    new_path = path_of(folder, new)
    if not os.path.exists(old_path):
        raise PlaylistError("not_found")
    if os.path.exists(new_path):
        raise PlaylistError("exists")
    os.rename(old_path, new_path)
    return {"changed": [old, new]}


def delete(folder: str, name: str) -> dict:
    try:
        os.remove(path_of(folder, name))
    except FileNotFoundError:
        pass
    return {"changed": [name]}


def run_command(
    command: str,
    args: list[str],
    folder: str,
    rpc: Callable[[str, dict], dict],
    progress: Callable[[dict], None],
) -> dict:
    if command == "read" and len(args) == 1:
        return {"changed": [], "entries": read_entries(path_of(folder, check_name(args[0])), rpc, progress)}
    if command == "paths" and len(args) == 1:
        return {"changed": [], "files": read_paths(path_of(folder, check_name(args[0])))}
    if command == "look_up":
        return {"changed": [], "entries": look_up_entries(args, rpc, progress)}
    if command == "create" and len(args) >= 1:
        return create(folder, check_name(args[0]), args[1:], rpc)
    if command == "append" and len(args) >= 1:
        return append(folder, check_name(args[0]), args[1:], rpc)
    if command == "rename" and len(args) == 2:
        old, new = check_name(args[0]), check_name(args[1])
        return rename(folder, old, new)
    if command == "delete" and len(args) == 1:
        return delete(folder, check_name(args[0]))
    if command == "remove" and len(args) == 2:
        return remove(folder, check_name(args[0]), args[1])
    if command == "move" and len(args) == 3:
        return move(folder, check_name(args[0]), args[1], args[2])
    raise ValueError(f"bad command: {command} with {len(args)} arguments")


def handle(
    argv: list[str],
    folder: str,
    rpc: Callable[[str, dict], dict],
    notify: Callable[[dict], None],
    log: Callable[[str], None] = lambda _message: None,
    *,
    notify_tags: Callable[[dict], None] | None = None,
    open_file: Callable[[str], Any] | None = None,
    advancedsettings_path: str | None = None,
    exists: Callable[[str], bool] | None = None,
    database_dir: str | None = None,
) -> None:
    if argv and argv[0] in ("inspect_tags", "check_folder"):
        import tags

        exclude_patterns = (
            tags.load_excludefromscan_patterns(advancedsettings_path) if advancedsettings_path else ()
        )
        scanned_paths = tags.load_scanned_paths(database_dir) if database_dir else None
        if argv[0] == "check_folder":
            tags.handle_check_folder(
                argv[1:],
                notify_tags or notify,
                log,
                exclude_patterns=exclude_patterns,
                exists=exists,
                scanned_paths=scanned_paths,
            )
            return
        tags.handle_inspect(
            argv[1:],
            open_file or tags.open_xbmcvfs_file,
            notify_tags or notify,
            log,
            exclude_patterns=exclude_patterns,
            exists=exists,
            scanned_paths=scanned_paths,
        )
        return
    request = argv[1] if len(argv) > 1 else ""
    try:
        if len(argv) < 2:
            raise ValueError("missing command or request id")
        # Arguments arrive percent-encoded, because Kodi splits ExecuteAddon arguments at commas.
        args = [unquote(arg) for arg in argv[2:]]
        def progress(body: dict) -> None:
            notify({"request": request, "ok": True, "partial": True, "changed": [], **body})

        result = run_command(argv[0], args, folder, rpc, progress)
        reply = {"request": request, "ok": True, **result}
    except PlaylistError as error:
        reply = {"request": request, "ok": False, "error": error.code}
    except Exception:
        log(traceback.format_exc())
        reply = {"request": request, "ok": False, "error": "failed"}
    notify(reply)


def main() -> None:
    import xbmc
    import xbmcvfs

    folder = xbmcvfs.translatePath("special://profile/playlists/music/")
    os.makedirs(folder.encode("utf-8"), exist_ok=True)

    def rpc(method: str, params: dict) -> dict:
        response = json.loads(xbmc.executeJSONRPC(json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})))
        if "error" in response:
            raise RpcError(str(response["error"]))
        return response["result"]

    def notify(reply: dict) -> None:
        rpc("JSONRPC.NotifyAll", {"sender": SENDER, "message": "playlists", "data": reply})

    def notify_tags(reply: dict) -> None:
        rpc("JSONRPC.NotifyAll", {"sender": SENDER, "message": "tags", "data": reply})

    def log(message: str) -> None:
        xbmc.log(f"[{SENDER}] {message}", xbmc.LOGERROR)

    is_tags = sys.argv[1:2] in (["inspect_tags"], ["check_folder"])
    advancedsettings_path = (
        xbmcvfs.translatePath("special://userdata/advancedsettings.xml") if is_tags else None
    )
    database_dir = xbmcvfs.translatePath("special://database/") if is_tags else None

    handle(
        sys.argv[1:],
        folder,
        rpc,
        notify,
        log,
        notify_tags=notify_tags,
        advancedsettings_path=advancedsettings_path,
        exists=xbmcvfs.exists,
        database_dir=database_dir,
    )


if __name__ == "__main__":
    main()
