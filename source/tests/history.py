"""Run after build.ps1. Uses only synthetic projects and the QA port."""
import json
import os
import shutil
import sqlite3
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

exe = Path(__file__).resolve().parents[2] / "Yunframe.exe"
key = "bCBLdvLw7zI"
url = "http://127.0.0.1:18763/api/v1/projects/" + key + "/"


def call(op, body=None, status=200):
    token = (home / "agent.token").read_text().strip()
    request = Request(url + op, None if body is None else json.dumps(body).encode(),
                      {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=5) as response:
            assert response.status == status
            return json.load(response)
    except HTTPError as error:
        if error.code != status:
            raise AssertionError(error.read()) from error


def tip():
    result = call("history")
    return {k: result[k] for k in ("head", "rev")}


def exercise():
    assert call("history")["entries"][-1]["kind"] == "legacy"
    mark = call("history/snapshot", dict(**tip(), name="Baseline"))
    call("cues", {"rev": 1, "changes": [{"id": 1, "zh": "new", "ms": [100, 950]}]})
    call("cues", {"rev": 1, "changes": []}, 409)
    call("motion", {"rev": 2, "layers": [], "code": "example"})
    call("publication", {"rev": 0, "description": "draft"})
    template.write_text(original.replace("Old", "Updated"), encoding="utf8")
    updated = tip()
    call("history/restore", dict(**mark, id=mark["head"]), 409)
    result = call("history/diff", {"id": mark["head"], "to": updated["head"]})
    assert len(result["changes"]) == 6, result
    call("history/restore", dict(**updated, id=mark["head"]))
    assert call("cues")["cues"][0] == [0, 1, "source", "translation"]
    assert call("publication")["description"] == ""
    assert call("cards")["creditInfo"]["photo"][1] == "Old"
    assert "keep-this" in template.read_text()
    return updated["head"]


with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    home = root / "YunframeStudio2/qa"
    home.mkdir(parents=True)
    project = root / key
    (project / "字幕").mkdir(parents=True)
    (project / "字幕" / (key + ".zh-ja.srt")).write_text(
        "1\n00:00:00,000 --> 00:00:01,000\ntranslation\nsource\n", encoding="utf8")
    template = project / "index.html"
    original = ('// keep-this\nconst creditSlots=[[1,1,"photo"]]\n'
                'const creditInfo={"photo":["photo","Old",""]}\n'
                'const creditImages={"photo":"shared-image"}\n')
    template.write_text(original, encoding="utf8")
    for revision, ext in enumerate([".bak", ".json"]):
        (home / (key + ext)).write_text(json.dumps(dict(
            rev=revision, edit={}, code="", layers=[], cut=None)))
    app = root / "app"
    app.mkdir()
    local = shutil.copy(exe, app)
    for run in range(2):
        proc = subprocess.Popen([local, "--test"], env={**os.environ, "LOCALAPPDATA": folder},
                                creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            for attempt in range(120):
                assert proc.poll() is None, "QA server failed to start"
                try:
                    if (home / "session").exists() and tip():
                        break
                except URLError:
                    pass
                time.sleep(.1)
            else:
                raise RuntimeError("QA server timeout")
            if run == 0:
                prior = exercise()
            else:
                assert call("history")["entries"][0]["kind"] == "restore"
                call("history/restore", dict(**tip(), id=prior))
                assert call("cues")["cues"][0][3] == "new"
                assert call("publication")["description"] == "draft"
                assert call("motion")["code"] == "example"
                assert call("cards")["creditInfo"]["photo"][1] == "Updated"
        finally:
            proc.terminate()
            proc.wait()
    db = sqlite3.connect(home / (key + ".history.sqlite3"))
    assert db.execute("SELECT count(*) FROM objects WHERE data=?", (b'"shared-image"',)).fetchone()[0] == 1
    db.close()
    print("History regression passed")
