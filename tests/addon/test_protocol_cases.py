import json
from pathlib import Path

import pytest

import playlists

FILE = json.loads((Path(__file__).resolve().parents[1] / "fixtures" / "helper-protocol.json").read_text(encoding="utf-8"))
CASES = FILE["cases"]


def rpc_for(library):
    def rpc(method, params):
        if method == "AudioLibrary.GetSongDetails":
            song = next((s for s in library if s["id"] == params["songid"]), None)
            if not song:
                raise playlists.RpcError("no such song")
            return {"songdetails": {"songid": song["id"], "file": song["file"]}}
        if method == "Files.GetFileDetails":
            song = next((s for s in library if s["file"] == params["file"]), None)
            if not song:
                raise playlists.RpcError("Invalid params.")
            return {"filedetails": dict(song)}
        raise AssertionError(method)

    return rpc


def stored_playlists(folder):
    result = {}
    for path in folder.glob("*.m3u"):
        lines = path.read_text(encoding="utf-8").splitlines()
        result[path.stem] = [line for line in lines if line and not line.startswith("#")]
    return result


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_protocol_case(tmp_path, case):
    for name, files in case["playlists"].items():
        (tmp_path / f"{name}.m3u").write_text("#EXTM3U\n" + "".join(f"{file}\n" for file in files), encoding="utf-8")
    messages = []
    playlists.handle(case["request"], str(tmp_path), rpc_for(case.get("library", FILE["library"])), messages.append)
    assert messages == case["messages"]
    assert stored_playlists(tmp_path) == case["after"]
    assert list(tmp_path.glob("*.tmp")) == []
