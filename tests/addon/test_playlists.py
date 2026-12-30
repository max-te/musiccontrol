import os
import subprocess
import sys

import pytest

import playlists

SONGS = {
    1: {"id": 1, "type": "song", "label": "Daddy Cool", "title": "Daddy Cool", "file": "/music/a/01.mp3"},
    3: {"id": 3, "type": "song", "label": "Come Together", "title": "Come Together", "file": "/music/b/01 Come Together.mp3"},
}

NAME = "Sonntagsfrühstück"
COME_TOGETHER = {
    "file": "/music/b/01 Come Together.mp3",
    "song": {
        "songid": 3,
        "type": "song",
        "label": "Come Together",
        "title": "Come Together",
        "file": "/music/b/01 Come Together.mp3",
    },
}


def fake_rpc(method, params):
    if method == "AudioLibrary.GetSongDetails":
        song = SONGS.get(params["songid"])
        if not song:
            raise playlists.RpcError("no such song")
        return {"songdetails": {"songid": song["id"], "file": song["file"]}}
    if method == "Files.GetFileDetails":
        song = next((s for s in SONGS.values() if s["file"] == params["file"]), None)
        if not song:
            raise playlists.RpcError("Invalid params.")
        return {"filedetails": dict(song)}
    raise AssertionError(method)


def run_all(folder, *argv, rpc=fake_rpc):
    replies = []
    playlists.handle(list(argv), str(folder), rpc, replies.append)
    return replies


def run(folder, *argv, rpc=fake_rpc):
    """The final reply; every message before it must be progress."""
    *progress, final = run_all(folder, *argv, rpc=rpc)
    assert all(message.get("partial") is True for message in progress)
    return final


def paths(count):
    return "".join(f"/x/{i}.mp3\n" for i in range(count))


def test_read_sends_paths_then_batches_then_final(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n" + paths(26))
    replies = run_all(tmp_path, "read", "r1", "X")
    progress = {"request": "r1", "ok": True, "partial": True, "changed": []}
    assert replies[0] == {**progress, "files": [f"/x/{i}.mp3" for i in range(26)]}
    assert replies[1] == {**progress, "offset": 0, "entries": [{"file": f"/x/{i}.mp3", "song": None} for i in range(25)]}
    assert replies[2] == {**progress, "offset": 25, "entries": [{"file": "/x/25.mp3", "song": None}]}
    assert replies[3] == {"request": "r1", "ok": True, "changed": [], "entries": replies[1]["entries"] + replies[2]["entries"]}
    assert len(replies) == 4


def test_read_of_empty_playlist_sends_paths_then_final(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n")
    assert run_all(tmp_path, "read", "r1", "X") == [
        {"request": "r1", "ok": True, "partial": True, "changed": [], "files": []},
        {"request": "r1", "ok": True, "changed": [], "entries": []},
    ]


def test_read_failure_after_progress_ends_with_failed(tmp_path):
    write(tmp_path, "X", "/x/0.mp3\n")

    def broken_rpc(method, params):
        raise RuntimeError("boom")

    replies = []
    playlists.handle(["read", "r1", "X"], str(tmp_path), broken_rpc, replies.append)
    assert replies == [
        {"request": "r1", "ok": True, "partial": True, "changed": [], "files": ["/x/0.mp3"]},
        {"request": "r1", "ok": False, "error": "failed"},
    ]


def test_paths_replies_with_the_paths_without_lookups(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n/x/0.mp3\n\n#comment\n/x/1.mp3\n")

    def rpc(method, params):
        raise AssertionError(method)

    assert run_all(tmp_path, "paths", "r1", "X", rpc=rpc) == [
        {"request": "r1", "ok": True, "changed": [], "files": ["/x/0.mp3", "/x/1.mp3"]},
    ]


def test_paths_of_missing_playlist_replies_not_found(tmp_path):
    assert run(tmp_path, "paths", "r1", "X") == {"request": "r1", "ok": False, "error": "not_found"}


def test_look_up_sends_batches_then_final(tmp_path):
    files = [f"/x/{i}.mp3" for i in range(25)] + ["/music/a/01.mp3"]
    replies = run_all(tmp_path, "look_up", "r1", *files)
    progress = {"request": "r1", "ok": True, "partial": True, "changed": []}
    assert replies[0] == {**progress, "offset": 0, "entries": [{"file": file, "song": None} for file in files[:25]]}
    assert replies[1]["offset"] == 25
    assert replies[1]["entries"][0]["song"]["songid"] == 1
    assert replies[2] == {"request": "r1", "ok": True, "changed": [], "entries": replies[0]["entries"] + replies[1]["entries"]}
    assert len(replies) == 3


def test_look_up_decodes_its_files(tmp_path):
    reply = run(tmp_path, "look_up", "r1", "/music/b/01%20Come%20Together.mp3")
    assert reply["entries"] == [COME_TOGETHER]


@pytest.mark.parametrize(
    "argv",
    [["create", "r1", "Y", "song:3"], ["append", "r1", "X", "song:3"], ["rename", "r1", "X", "Z"], ["delete", "r1", "X"]],
)
def test_other_commands_send_one_reply(tmp_path, argv):
    write(tmp_path, "X", "#EXTM3U\n/x/0.mp3\n")
    assert len(run_all(tmp_path, *argv)) == 1


def write(folder, name, content):
    (folder / f"{name}.m3u").write_text(content, encoding="utf-8")


def read(folder, name):
    return (folder / f"{name}.m3u").read_text(encoding="utf-8")


def test_create_writes_m3u_without_reading_it_back(tmp_path):
    methods = []

    def rpc(method, params):
        methods.append(method)
        return fake_rpc(method, params)

    reply = run(tmp_path, "create", "r1", NAME, "song:3", "file:/x/weg.mp3", rpc=rpc)
    assert read(tmp_path, NAME) == "#EXTM3U\n/music/b/01 Come Together.mp3\n/x/weg.mp3\n"
    assert reply == {"request": "r1", "ok": True, "changed": [NAME]}
    assert methods == ["AudioLibrary.GetSongDetails"]


def test_append_resolves_songs_and_writes_once(tmp_path, monkeypatch):
    write(tmp_path, "X", "#EXTM3U\n/x/0.mp3\n")
    writes = []
    original = playlists.write_playlist
    monkeypatch.setattr(playlists, "write_playlist", lambda path, files: (writes.append(files), original(path, files)))
    reply = run(tmp_path, "append", "r1", "X", "song:3", "song:1")
    assert reply == {"request": "r1", "ok": True, "changed": ["X"], "added": 2}
    assert read(tmp_path, "X") == "#EXTM3U\n/x/0.mp3\n/music/b/01 Come Together.mp3\n/music/a/01.mp3\n"
    assert len(writes) == 1


def test_append_without_new_files_does_not_write(tmp_path, monkeypatch):
    write(tmp_path, "X", "#EXTM3U\n/music/b/01 Come Together.mp3\n")

    def no_write(*_args):
        raise AssertionError("wrote the playlist")

    monkeypatch.setattr(playlists, "write_playlist", no_write)
    reply = run(tmp_path, "append", "r1", "X", "song:3", "file:/music/b/01 Come Together.mp3")
    assert reply == {"request": "r1", "ok": True, "changed": [], "added": 0}


def test_append_with_unknown_song_writes_nothing(tmp_path):
    write(tmp_path, "X", "old\n")
    reply = run(tmp_path, "append", "r1", "X", "song:3", "song:99")
    assert reply == {"request": "r1", "ok": False, "error": "unknown_song"}
    assert read(tmp_path, "X") == "old\n"


def test_append_to_missing_playlist_replies_not_found(tmp_path):
    assert run(tmp_path, "append", "r1", "Nope", "song:3") == {"request": "r1", "ok": False, "error": "not_found"}


def test_read_single_song_playlist(tmp_path):
    run(tmp_path, "create", "r1", "One", "song:3")
    reply = run(tmp_path, "read", "r2", "One")
    assert reply == {"request": "r2", "ok": True, "changed": [], "entries": [COME_TOGETHER]}


def test_read_skips_comment_lines(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n#EXTINF:60,X\n/music/a/01.mp3\n\n")
    reply = run(tmp_path, "read", "r1", "X")
    assert [e["file"] for e in reply["entries"]] == ["/music/a/01.mp3"]


def test_read_missing_replies_not_found(tmp_path):
    assert run(tmp_path, "read", "r1", "Nope") == {"request": "r1", "ok": False, "error": "not_found"}


def test_append_replaces_atomically(tmp_path, monkeypatch):
    write(tmp_path, "X", "old")

    def broken_replace(*_args):
        raise OSError("disk full")

    monkeypatch.setattr(os, "replace", broken_replace)
    reply = run(tmp_path, "append", "r1", "X", "song:3")
    assert reply == {"request": "r1", "ok": False, "error": "failed"}
    assert read(tmp_path, "X") == "old"
    assert list(tmp_path.glob("*.tmp")) == []


def test_create_refuses_existing(tmp_path):
    write(tmp_path, "X", "old")
    reply = run(tmp_path, "create", "r1", "X", "song:3")
    assert reply == {"request": "r1", "ok": False, "error": "exists"}
    assert read(tmp_path, "X") == "old"


def test_create_writes_new_file(tmp_path):
    reply = run(tmp_path, "create", "r1", "X", "song:3")
    assert reply["ok"] is True
    assert reply["changed"] == ["X"]
    assert read(tmp_path, "X") == "#EXTM3U\n/music/b/01 Come Together.mp3\n"


def test_rename(tmp_path):
    write(tmp_path, "A", "content")
    reply = run(tmp_path, "rename", "r1", "A", "B")
    assert reply == {"request": "r1", "ok": True, "changed": ["A", "B"]}
    assert not (tmp_path / "A.m3u").exists()
    assert read(tmp_path, "B") == "content"

    write(tmp_path, "A", "again")
    assert run(tmp_path, "rename", "r2", "A", "B") == {"request": "r2", "ok": False, "error": "exists"}
    assert read(tmp_path, "A") == "again"
    assert read(tmp_path, "B") == "content"

    assert run(tmp_path, "rename", "r3", "Missing", "C") == {"request": "r3", "ok": False, "error": "not_found"}


def test_delete_removes_file(tmp_path):
    write(tmp_path, "X", "content")
    assert run(tmp_path, "delete", "r1", "X") == {"request": "r1", "ok": True, "changed": ["X"]}
    assert not (tmp_path / "X.m3u").exists()


def test_delete_missing_succeeds(tmp_path):
    assert run(tmp_path, "delete", "r1", "X") == {"request": "r1", "ok": True, "changed": ["X"]}


def no_rpc(method, _params):
    raise AssertionError(f"unexpected call to {method}")


def test_move_reorders_paths_without_lookups(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n/m/a.mp3\n/m/b.mp3\n/m/c.mp3\n")
    reply = run(tmp_path, "move", "r1", "X", "0", "2", rpc=no_rpc)
    assert reply == {"request": "r1", "ok": True, "changed": ["X"]}
    assert read(tmp_path, "X") == "#EXTM3U\n/m/b.mp3\n/m/c.mp3\n/m/a.mp3\n"


def test_move_counts_positions_without_comment_lines(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n#EXTINF:60,A\n/m/a.mp3\n\n#EXTINF:60,B\n/m/b.mp3\n")
    run(tmp_path, "move", "r1", "X", "1", "0", rpc=no_rpc)
    assert read(tmp_path, "X") == "#EXTM3U\n/m/b.mp3\n/m/a.mp3\n"


def test_remove_drops_one_path_without_lookups(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n/m/a.mp3\n/m/b.mp3\n/m/a.mp3\n")
    reply = run(tmp_path, "remove", "r1", "X", "2", rpc=no_rpc)
    assert reply == {"request": "r1", "ok": True, "changed": ["X"]}
    assert read(tmp_path, "X") == "#EXTM3U\n/m/a.mp3\n/m/b.mp3\n"


@pytest.mark.parametrize("args", [["remove", "2"], ["move", "2", "0"], ["move", "0", "2"]])
def test_position_beyond_playlist_replies_bad_position(tmp_path, args):
    write(tmp_path, "X", "#EXTM3U\n/m/a.mp3\n/m/b.mp3\n")
    command, *positions = args
    reply = run(tmp_path, command, "r1", "X", *positions, rpc=no_rpc)
    assert reply == {"request": "r1", "ok": False, "error": "bad_position"}
    assert read(tmp_path, "X") == "#EXTM3U\n/m/a.mp3\n/m/b.mp3\n"


@pytest.mark.parametrize("position", ["-1", "1.5", "x", ""])
def test_malformed_position_replies_failed(tmp_path, position):
    write(tmp_path, "X", "#EXTM3U\n/m/a.mp3\n/m/b.mp3\n")
    reply = run(tmp_path, "remove", "r1", "X", position, rpc=no_rpc)
    assert reply == {"request": "r1", "ok": False, "error": "failed"}


@pytest.mark.parametrize("args", [["remove", "0"], ["move", "0", "1"]])
def test_edit_of_missing_playlist_replies_not_found(tmp_path, args):
    command, *positions = args
    reply = run(tmp_path, command, "r1", "Nope", *positions, rpc=no_rpc)
    assert reply == {"request": "r1", "ok": False, "error": "not_found"}


@pytest.mark.parametrize("name", ["", "  ", "a/b", "a\\b", ".hidden"])
@pytest.mark.parametrize("command", ["read", "create", "append", "rename", "delete", "remove", "move"])
def test_invalid_names(tmp_path, command, name):
    positions = {"rename": ["B"], "remove": ["0"], "move": ["0", "1"]}
    args = [name, *positions.get(command, [])]
    reply = run(tmp_path, command, "r1", *args)
    assert reply == {"request": "r1", "ok": False, "error": "invalid_name"}


def test_rename_to_invalid_name(tmp_path):
    write(tmp_path, "A", "content")
    reply = run(tmp_path, "rename", "r1", "A", "a/b")
    assert reply == {"request": "r1", "ok": False, "error": "invalid_name"}


def test_lookup_failure_replies_failed(tmp_path):
    write(tmp_path, "X", "/music/a/01.mp3\n")

    def broken_rpc(method, params):
        raise RuntimeError("boom")

    logged = []
    replies = []
    playlists.handle(["read", "r1", "X"], str(tmp_path), broken_rpc, replies.append, logged.append)
    assert replies[-1] == {"request": "r1", "ok": False, "error": "failed"}
    assert "boom" in logged[0]


def test_unknown_command_replies_failed(tmp_path):
    assert run(tmp_path, "explode", "r1") == {"request": "r1", "ok": False, "error": "failed"}


def test_missing_arguments_reply_failed(tmp_path):
    assert run(tmp_path, "read", "r1") == {"request": "r1", "ok": False, "error": "failed"}


@pytest.mark.parametrize("details", [{"type": "unknown", "label": "x.mp3"}, {"id": 5, "type": "unknown", "label": "x.mp3"}])
def test_file_outside_library_gives_no_song(tmp_path, details):
    write(tmp_path, "X", "/music/a/01.mp3\n/x/new.mp3\n")

    def rpc(method, params):
        if params["file"] == "/x/new.mp3":
            return {"filedetails": details}
        return fake_rpc(method, params)

    reply = run(tmp_path, "read", "r1", "X", rpc=rpc)
    assert reply["ok"] is True
    assert reply["entries"][0]["song"]["songid"] == 1
    assert reply["entries"][1] == {"file": "/x/new.mp3", "song": None}


SUBPROCESS_SCRIPT = """
import sys
import playlists

assert sys.getfilesystemencoding().lower() in ("ascii", "ansi_x3.4-1968"), sys.getfilesystemencoding()
folder = sys.argv[1]
name = "Sonntagsfr\\u00fchst\\u00fcck"
renamed = "Fr\\u00fchst\\u00fcck & Co"


def rpc(method, params):
    if method == "AudioLibrary.GetSongDetails":
        return {"songdetails": {"songid": 1, "file": "/music/a/01.mp3"}}
    raise playlists.RpcError("not in library")


def call(*argv):
    replies = []
    playlists.handle(list(argv), folder, rpc, replies.append, print)
    return replies[-1]


assert call("create", "r1", name, "song:1", "file:/x/b.mp3")["ok"] is True
assert call("move", "r1", name, "0", "1")["ok"] is True
assert call("remove", "r1", name, "0")["ok"] is True
assert call("read", "r2", name)["entries"][0]["file"] == "/music/a/01.mp3"
assert call("rename", "r3", name, renamed)["changed"] == [name, renamed]
assert call("delete", "r4", renamed)["ok"] is True
print("done")
"""


def test_non_ascii_names_work_under_ascii_filesystem_encoding(tmp_path):
    env = {"PATH": os.environ.get("PATH", ""), "LC_ALL": "C", "PYTHONUTF8": "0", "PYTHONCOERCECLOCALE": "0"}
    addon = os.path.dirname(playlists.__file__)
    result = subprocess.run(
        [sys.executable, "-c", SUBPROCESS_SCRIPT, str(tmp_path)],
        env={**env, "PYTHONPATH": addon},
        capture_output=True,
        text=True,
    )
    assert result.stdout.strip().endswith("done"), result.stdout + result.stderr
    assert list(tmp_path.iterdir()) == []


def test_handle_routes_inspect_tags_to_notify_tags(tmp_path):
    import io

    class DummyReader:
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

    opened = []
    playlist_replies = []
    tag_replies = []

    def open_file(path: str):
        opened.append(path)
        return DummyReader(b"\xff\xfb\x90\x00" + b"\x00" * 32)

    playlists.handle(
        ["inspect_tags", "t1", "http://server/Unsorted/Track%25201.mp3"],
        str(tmp_path),
        no_rpc,
        playlist_replies.append,
        notify_tags=tag_replies.append,
        open_file=open_file,
    )

    assert playlist_replies == []
    assert opened == ["http://server/Unsorted/Track%201.mp3"]
    assert len(tag_replies) == 2
    assert tag_replies[0]["partial"] is True
    assert tag_replies[0]["offset"] == 0
    assert tag_replies[1]["ok"] is True
    assert tag_replies[1]["request"] == "t1"
    assert tag_replies[1]["results"][0]["file"] == "http://server/Unsorted/Track%201.mp3"


def test_handle_routes_check_folder_to_notify_tags(tmp_path):
    import sqlite3

    db_path = tmp_path / "MyMusic83.db"
    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute("CREATE TABLE path (idPath INTEGER PRIMARY KEY, strPath TEXT)")
        conn.execute("INSERT INTO path (strPath) VALUES (?)", ("http://server/music/",))
        conn.commit()
    finally:
        conn.close()

    playlist_replies = []
    tag_replies = []
    playlists.handle(
        ["check_folder", "cf1", "dav://host/Audio/0%2520A.D/"],
        str(tmp_path),
        no_rpc,
        playlist_replies.append,
        notify_tags=tag_replies.append,
        database_dir=str(tmp_path),
    )

    assert playlist_replies == []
    assert tag_replies == [
        {
            "request": "cf1",
            "ok": True,
            "folder": "dav://host/Audio/0%20A.D/",
            "reason": "not_in_library_path",
        }
    ]

