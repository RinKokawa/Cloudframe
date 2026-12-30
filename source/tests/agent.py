"""Exercise the API against an isolated synthetic project."""

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import jsonschema
import requests
from playwright.sync_api import sync_playwright

target = Path(__file__).resolve().parents[1] / "src-tauri/target"
k = "qa"
with tempfile.TemporaryDirectory(dir=target) as tmp:
    root = Path(tmp)
    project = root / k
    for name in ["Assets/Images", "Timelines", "Cache", "Data", "Motion"]:
        (project / name).mkdir(parents=True)

    def save(path, data):
        (project / path).write_text(json.dumps(data), encoding="utf8")

    manifest = {
        key: value["const"]
        for key, value in json.loads(
            (target.parents[1] / "schemas/project/v1.json").read_text("utf8")
        )["properties"].items()
        if "const" in value and key != "layout"
    }
    save(
        "qa.cloudframe",
        dict(
            **manifest,
            id=k,
            name="QA",
            createdAt="2026-01-01",
            duration=2,
            video="video.mp4",
            settings=dict(
                width=320,
                height=180,
                fps=dict(numerator=25, denominator=1),
                sampleRate=48000,
            ),
        ),
    )
    save("Data/subtitles.json", [[0, 1, "source", "translation"]])
    save(
        "Data/cards.json",
        dict(
            creditSlots=[],
            creditInfo={},
            creditImages={},
            placements=[],
            lifeCards={},
            chapterData=[[0, "Start"]],
        ),
    )
    save("Data/chat.json", {})
    save("Timelines/main.json", dict(rev=0, edit={}, code="", layers=[], cut=None))
    (project / "Cache/audio.wave").touch()
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=s=320x180:r=25:d=2",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=2",
            str(project / "video.mp4"),
        ],
        check=True,
    )
    app = root / "app"
    app.mkdir()
    exe = app / "Cloudframe.exe"
    shutil.copy(target / "release/Cloudframe.exe", exe)
    url = "http://127.0.0.1:18763"
    proc = subprocess.Popen(
        [exe, "--test"],
        env={**os.environ, "LOCALAPPDATA": str(root)},
        creationflags=0x08000000,
    )
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(channel="msedge", headless=True)
            c = b.new_context(viewport=dict(width=1440, height=900))
            home = root / "Cloudframe/qa"
            (home / "last").write_text(k)
            c.add_cookies(
                [dict(name="yf2", value=(home / "session").read_text(), url=url)]
            )
            p = c.new_page()
            p.set_default_timeout(8000)
            errors = []
            p.on("pageerror", lambda e: errors.append(str(e)[:200]))
            token = (home / "agent.token").read_text().strip()
            client = requests.Session()
            client.trust_env = False
            spec = client.get(url + "/openapi.json").json()
            assert spec["openapi"].startswith("3.1") and token not in str(spec)
            ops = {
                v["operationId"]: (m, path, v)
                for path, methods in spec["paths"].items()
                for m, v in methods.items()
            }
            assert len(ops) == sum(map(len, spec["paths"].values()))
            print(len(ops), "operations")
            projects = url + "/api/v1/projects"
            assert client.get(projects).status_code == 401
            client.headers.update(Authorization="Bearer " + token)
            assert client.get(url + "/agent-settings").status_code == 403
            assert (
                client.get(
                    projects, headers={"Origin": "https://example.org"}
                ).status_code
                == 403
            )

            job = "missing"

            def call(name, body=None, status=200):
                method, path, op = ops[name]
                r = client.request(
                    method,
                    url + path.replace("{id}", k).replace("{jobId}", job),
                    json=body,
                    timeout=45,
                )
                assert r.status_code == status, (name, r.status_code, r.text[:120])
                if (
                    status != 200
                    or "application/json" not in op["responses"]["200"]["content"]
                ):
                    return
                schema = op["responses"]["200"]["content"]["application/json"]["schema"]
                validator = jsonschema.Draft202012Validator(
                    {"components": spec["components"], **schema}
                )
                issue = next(validator.iter_errors(r.json()), None)
                if issue:
                    errors.append((name, issue.json_path, issue.message[:120]))
                return r.json()

            for name, (method, path, op) in ops.items():
                assert "x-agent" in op
                if name == "getJob":
                    continue
                if method == "get":
                    call(name)
                else:
                    media = op["requestBody"]["content"]["application/json"]
                    jsonschema.Draft202012Validator(
                        {"components": spec["components"], **media["schema"]}
                    ).validate(media["example"])

            def example(name):
                return ops[name][2]["requestBody"]["content"]["application/json"][
                    "example"
                ]

            call("organizeProject", example("organizeProject"))
            call("controlPlayback", dict(action="pause"))
            tip = call("getHistory")
            call("createSnapshot", dict(head=tip["head"], rev=tip["rev"], name="Test"))
            call(
                "updateSubtitles",
                dict(rev=call("getSubtitles")["rev"], changes=[dict(id=1, zh="edit")]),
            )
            call(
                "replaceMotion",
                {**example("replaceMotion"), "rev": call("getMotion")["rev"]},
            )
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-i",
                    str(project / "video.mp4"),
                    "-frames:v",
                    "1",
                    str(root / "cover.jpg"),
                ],
                check=True,
            )
            call(
                "setCardImage",
                dict(
                    version=call("getCardImages")["version"],
                    path=str(root / "cover.jpg"),
                    mode="copy",
                    key="test",
                ),
            )
            assert not errors, errors
            old = call("getHistory")["head"]
            draft = call("getPublication")
            change = dict(rev=draft["rev"], description="QA_ONLY")
            call("updatePublication", change)
            call("updatePublication", change, 409)
            call("updatePublication", {}, 400)
            assert call("getPublication")["description"] == "QA_ONLY"
            hist = call("getHistory")
            call("compareHistory", {"id": old})
            call("restoreHistory", dict(id=old, head=hist["head"], rev=hist["rev"]))
            assert call("getPublication")["description"] == draft["description"]
            baseline = k
            srt = root / "测试.srt"
            srt.write_text(
                "1\n00:00:00,000 --> 00:00:01,000\n你好\nHello\n", encoding="utf8"
            )
            create = dict(
                name="视频 测试",
                directory=str(root),
                video=str(project / "video.mp4"),
                srt=str(srt),
            )
            created = call("createProject", create)
            call("createProject", create, 409)
            call("createProject", {**create, "name": "../escape"}, 400)
            assert call("openProject", dict(path=created["manifest"])) == created
            k = created["id"]
            assert call("getSubtitles")["cues"][0][3] == "你好"
            asset = dict(path=str(root / "cover.jpg"))
            assert Path(call("importAsset", asset)["path"]).is_file()
            call("importAsset", asset, 409)
            call("exportVideo", dict(rev=1), 409)

            def complete(task):
                global job
                job = task["jobId"]
                for _ in range(160):
                    result = call("getJob")
                    if result["status"] not in ("preparing", "encoding"):
                        break
                    p.wait_for_timeout(200)
                assert result["status"] == "completed", result
                output = Path(result["output"])
                assert output.is_file()
                return output

            movie = complete(call("exportVideo", dict(rev=0, end=1.5)))
            info = json.loads(
                subprocess.check_output(
                    [
                        "ffprobe",
                        "-v",
                        "error",
                        "-show_streams",
                        "-of",
                        "json",
                        str(movie),
                    ]
                )
            )
            video, audio = info["streams"]
            assert video["codec_name"] == "h264" and audio["codec_name"] == "aac"
            assert (video["width"], video["height"]) == (320, 180)
            assert abs(float(video["duration"]) - 1.5) < 0.1
            white = root / "white.mp4"
            subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=white:s=320x180:r=30:d=1",str(white)],check=True)
            rel=call("importAsset",dict(path=str(white)))["relative"]
            clips=[dict(asset="@source",start=.2,end=1.4),dict(asset=rel,start=0,end=.8)]
            call("setSequence",dict(rev=0,clips=clips))
            assert call("getSequence")["clips"]==clips
            call("setSequence",dict(rev=0,clips=None),409)
            p.goto(url+"/edit/"+k)
            # Menu, palette, and workspace changes should not edit the project.
            p.wait_for_selector("#canvasTools [data-tool=pointer]")
            p.wait_for_selector("#filmFrames",state="attached")
            p.click('.menuBar button:text-is("视图")')
            p.keyboard.press("ArrowDown")
            assert p.locator(".desktopMenu button:focus").inner_text()=="场景编辑"
            p.keyboard.press("Escape")
            p.keyboard.press("Control+Shift+P")
            p.fill("#palette input","切换右侧面板")
            p.keyboard.press("Enter")
            assert not p.locator("#rail").is_visible()
            p.click("#rightPanel")
            p.click('.workspaceModes button:text-is("字幕")')
            assert p.locator("#looks").is_visible() and p.locator("#list").is_visible()
            p.click('.workspaceModes button:text-is("剪辑")')
            p.click(".listView")
            assert p.locator(".binGrid.asList").is_visible()
            p.click(".gridView")
            p.click("#filmstrip")
            assert not p.locator("#filmFrames").is_visible()
            p.click("#filmstrip")
            p.wait_for_selector("#filmFrames")
            p.keyboard.press("h")
            assert p.locator('#viewport').get_attribute("data-tool")=="hand"
            p.keyboard.press("Escape")
            assert p.locator('#viewport').get_attribute("data-tool")=="pointer"
            assert call("getSequence")["clips"]==clips
            p.click("#addFilm",timeout=6000)
            p.wait_for_selector("#arr-end1",timeout=4000)
            p.click("#arrClose")
            p.click('[data-tab="subs"]')
            p.locator(".cue").first.click(button="right",timeout=3000)
            p.get_by_text("单句样式",exact=True).click(timeout=3000)
            assert p.locator('#looks .captionScope [aria-pressed=true]').inner_text() == '第 1 句'
            assert p.locator('#looks .captionSection[open]').count() == 3
            p.locator("#posX").press("ArrowRight",timeout=3000)
            assert p.locator('#looks [aria-label="水平位置数值"]').input_value() == "51"
            p.wait_for_timeout(850)
            assert call("getState")["edit"]["fx"]["0"]["x"]==51
            p.click("#addCard")
            p.select_option("#arrAsset",rel)
            p.fill("#arr-start","0")
            p.fill("#arr-duration","0.8")
            p.click("#arrApply")
            p.wait_for_timeout(900)
            card=call("getMotion")["layers"][0]
            assert card["style"]["asset"]==rel
            card["style"].update(x=960,y=540)
            revision=call("replaceMotion",dict(rev=call("getMotion")["rev"],layers=[card],code=""))["rev"]
            p.goto(url+"/#bot")
            pip_movie=complete(call("exportVideo",dict(rev=revision)))
            voice=root/"voice.wav"
            subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","sine=frequency=880:duration=1",str(voice)],check=True)
            wav=call("importAsset",dict(path=str(voice)))["relative"]
            cfg=dict(width=3840,height=2160,fps=dict(numerator=60,denominator=1))
            tracks=[dict(id="v",type="video",clips=[dict(id="v1",start=0,duration=.5,asset=rel),dict(id="img1",start=.5,duration=.5,asset="Assets/Images/cover.jpg",width=120,height=120)]),
                    dict(id="a",type="audio",clips=[dict(id="a1",start=.1,duration=.9,asset=wav,volume=.7)]),
                    dict(id="t",type="subtitle",clips=[dict(id="t1",start=0,duration=.5,text="test")]),
                    dict(id="m",type="motion",clips=[dict(id="m1",start=.3,duration=.2,text="title")])]
            batch=dict(rev=revision,settings=cfg,tracks=tracks,muteSource=True,chapters=[dict(time=0,title="序章"),dict(time=.5,title="第二章")])
            call("editTimeline",dict(batch,tracks=tracks+tracks),400)
            assert call("getTimeline")["rev"]==revision
            previous=call("getHistory")["head"]
            saved=call("editTimeline",batch)
            call("editTimeline",batch,409)
            assert saved["tracks"]==tracks and saved["settings"]["width"]==3840
            assert json.loads(Path(created["manifest"]).read_text("utf8"))["settings"]["width"]==3840
            result4k=complete(call("exportVideo",dict(rev=saved["rev"],end=1)))
            probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-show_chapters","-of","json",str(result4k)]))
            vs=probe["streams"][0]
            assert (vs["width"],vs["height"],vs["r_frame_rate"])==(3840,2160,"60/1"),vs
            assert [c["tags"]["title"] for c in probe["chapters"]]==["序章","第二章"],probe["chapters"]
            assert not errors,errors
            raw=subprocess.check_output(["ffmpeg","-v","error","-i",str(result4k),"-map","0:a:0","-ar","8000","-ac","1","-f","s16le","-"])
            import array
            samples=array.array("h",raw)
            assert max(samples[:400])<100 and max(samples[1600:3600])>1200
            p.goto(url+"/edit/"+k)
            p.wait_for_selector("#trackLabels [data-group]")
            p.wait_for_selector(".chapterStrip svg.cfIcon")
            assert p.locator(".chapterStrip svg.cfIcon").count()==len(saved["chapters"])
            assert p.locator("#undoBtn svg.cfIcon").count()==1
            assert p.locator(".chapterStrip").evaluate("""el => {
                const badges = [...el.children].sort((a,b)=>a.offsetLeft-b.offsetLeft)
                return badges.every((n,i)=>!i || n.offsetLeft >= badges[i-1].offsetLeft+badges[i-1].offsetWidth)
            }""")
            groups=p.locator("#trackLabels [data-group]")
            assert groups.count()==4 and p.locator("#trackLabels [data-track]").count()==0
            dock=p.locator('#dock').bounding_box()
            p.click('#trackLabels [data-group="motion"]')
            bubble=p.locator('#compositionBubble')
            assert bubble.bounding_box()['y'] < dock['y']
            assert p.locator('#dock').bounding_box()==dock
            assert p.locator('#trackLabels [data-track]').count()==0
            assert bubble.locator('.timeBlock').count()>=3
            assert bubble.get_by_text('cover.jpg',exact=True).count()==1
            p.click('[data-tab="hierarchy"]')
            bubble.get_by_text('title',exact=True).click()
            p.wait_for_selector('.selectionBox.locked')
            assert p.locator('.objectTag').inner_text()=='title'
            assert p.locator('#hierarchy .objectName[aria-pressed=true]').inner_text()=='title'
            assert p.locator('#inspector .objectTiming').inner_text()=='00:00:00.300 – 00:00:00.500'
            assert p.locator('#focusRange').is_visible()
            assert p.locator('#trackLabels .focused').get_attribute('data-group')=='motion'
            assert bubble.locator('[aria-pressed=true]').inner_text()=='title'
            p.click('#trackLabels [data-group="audio"]')
            assert p.locator('#dock').bounding_box()==dock
            assert bubble.locator('.timeBlock').count()==1
            bubble.locator('.timeBlock').click()
            assert p.locator('#objectSelection').inner_text()=='voice.wav'
            assert p.locator('#trackLabels .focused').get_attribute('data-group')=='audio'
            assert not p.locator('.objectTag').is_visible()
            bubble.locator('.timeBlock').dblclick()
            p.wait_for_selector("#mixBody section")
            assert "voice.wav" in p.locator("#mixBody section").first.inner_text()
            p.click("#mixClose")
            p.keyboard.press('Escape')
            assert not bubble.is_visible()
            cue_pos={"x":120,"y":int(p.locator('[data-group="subtitle"]').evaluate("n=>n.offsetTop+14"))}
            p.locator("#tracks").click(position=cue_pos)
            assert p.locator('#objectSelection').inner_text()=='第 1 句'
            p.locator("#tracks").click(position=cue_pos,button="right")
            p.wait_for_selector("#commands")
            p.keyboard.press("Escape")
            assert p.locator('#dock').bounding_box()==dock
            assert call("getTimeline")["rev"]==saved["rev"]
            print("Fixed dock, floating Motion and audio objects, subtitle menu and revision OK")
            p.click("#mixOpen")
            p.wait_for_selector("#mixBody section")
            p.click("#mixClose")
            p.click("#mixCfg")
            assert p.locator("#mixBody [data-field=width]").input_value()=="3840"
            p.click("#mixClose")
            p.keyboard.press("m")
            p.wait_for_selector("#mixBody [data-field=title]")
            assert p.locator("#mixBody [data-field=title]").count()==3
            p.click("#mixClose")
            p.goto(url+"/#bot")
            hist=call("getHistory")
            assert hist["head"]==previous+1
            call("restoreHistory",dict(id=previous,head=hist["head"],rev=hist["rev"]))
            assert call("getTimeline")["tracks"]==[]
            cut=complete(call("exportVideo",dict(rev=call("getTimeline")["rev"],start=1.4,end=1.9,motion=False,settings=dict(width=640,height=360))))
            rgb=subprocess.check_output(["ffmpeg","-v","error","-i",str(cut),"-vf","scale=1:1,format=gray","-frames:v","1","-f","rawvideo","-"])
            assert rgb[0]>220
            assert call("getSettings")["settings"]["width"]==320
            assert json.loads(Path(created["manifest"]).read_text("utf8"))["settings"]["width"]==320
            print("4K60, sound, tracks, chapters, manifest, UI, undo OK")
            p.goto(url + "/edit/" + k)
            p.locator('.binItem:has-text("cover.jpg")').first.click()
            with p.expect_response("**/transfer-media") as transfer:
                p.click('#inspector button:text-is("存入用户库")')
            assert transfer.value.ok
            p.click('[data-scope="user"]')
            p.locator('.binItem:has-text("cover.jpg")').first.click()
            p.click('#inspector button:text-is("插入 Motion")')
            p.wait_for_selector('.selectionBox')
            p.click('#hierarchy button:text-is("文字")')
            box = p.locator('.selectionBox').bounding_box()
            x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
            p.mouse.move(x, y)
            p.mouse.down()
            p.mouse.move(x + 80, y - 30, steps=6)
            p.mouse.up()
            p.wait_for_function("document.querySelector('#saved').textContent.includes('已保存')")
            moved=call("getState")["layers"][-1]
            assert moved["style"]["x"] > 1000
            assert p.locator('.objectTag').inner_text()=='新文字'
            assert p.locator('#hierarchy .objectRow.selected .objectName').inner_text()=='新文字'
            p.keyboard.press("Control+z")
            p.keyboard.press("Control+y")
            p.click('#trackLabels [data-group="motion"]')
            selected=p.locator('.timeBlock[aria-pressed=true]')
            assert selected.inner_text()=='新文字'
            p.wait_for_function("document.querySelector('#compositionBubble').getAnimations().length===0")
            block=selected.bounding_box()
            x,y=block["x"]+block["width"]-3,block["y"]+12
            p.mouse.move(x,y)
            p.mouse.down()
            p.mouse.move(x-45,y,steps=4)
            assert abs(p.locator('#focusRange').bounding_box()['width']-block['width']+45)<2
            timing=p.locator('.objectTiming').inner_text()
            p.mouse.up()
            p.wait_for_function("document.querySelector('#saved').textContent.includes('已保存')")
            trimmed=call('getState')['layers'][-1]
            assert moved['uid']==trimmed['uid'] and moved['start']==trimmed['start'] and trimmed['end']<moved['end']
            assert p.locator('.objectTiming').inner_text()==timing
            p.keyboard.press('Escape')
            p.click('.sceneTools button:text-is("成片")')
            assert not p.locator('.selectionBox').is_visible()
            p.click('.sceneTools button:text-is("场景")')
            p.wait_for_selector('.selectionBox')
            p.reload()
            p.click('[data-tab="hierarchy"]')
            p.wait_for_selector('.objectRow:has-text("新文字")')
            assert not p.locator('#focusRange').is_visible()
            p.locator('.objectName:has-text("新文字")').click()
            assert p.locator('.objectTiming').inner_text()==timing
            assert not errors, errors
            print("Library transfer, scene editing, preview and persistence OK")
            p.goto(url + "/#bot")
            for mode in ["blank", "motion"]:
                k = call(
                    "createProject",
                    dict(name=mode, directory=str(root), mode=mode, duration=2),
                )["id"]
                if mode=="blank":
                    call("setSequence",dict(rev=0,clips=[dict(asset="@source",start=.25,end=1)]))
                    assert call("getSubtitles")["cues"][0][1]==.75
                    call("updateSubtitles",dict(rev=1,changes=[dict(id=1,style=dict(size=115,color="#ffffff",x=45))]))
                    assert call("getState")["edit"]["fx"]["0"]["size"]==115
            layers = [
                dict(
                    type="rect",
                    start=0,
                    end=1.5,
                    style=dict(color="#ffffff", width=400, height=400),
                    frames=[],
                )
            ]
            rev = call("replaceMotion", dict(rev=0, layers=layers, code=""))["rev"]
            job = call("exportVideo", dict(rev=rev))["jobId"]
            assert call("cancelJob", {})["status"] == "cancelled"
            p.goto(url + "/#bot")
            output = complete(call("exportVideo", dict(rev=rev)))

            def pixel(time):
                return subprocess.check_output(
                    [
                        "ffmpeg",
                        "-v",
                        "error",
                        "-ss",
                        str(time),
                        "-i",
                        str(output),
                        "-vf",
                        "crop=2:2:(iw-2)/2:(ih-2)/2,format=gray",
                        "-frames:v",
                        "1",
                        "-f",
                        "rawvideo",
                        "-",
                    ]
                )[0]

            assert pixel(0.5) > 220 and pixel(1.8) < 20
            output=pip_movie
            print("PiP sample",pixel(.4),pixel(1),pixel(1.7))
            assert pixel(.4)>220 and pixel(1)<20 and pixel(1.7)>220
            print("Sequence, subtitle styling, PiP and rendered frames verified")
            call("activateProject", {})
            p.wait_for_selector("#tracks")
            assert k in p.url
            print(
                "Video + SRT, assets, blank and Motion exports, cancellation, activation verified"
            )
            shutil.copy(home / "agent.token", home.parent / "agent.token")
            sdk = (target.parents[2] / "cloudframe.mjs").as_uri()
            script = """
import {createProject, openProject, project, capabilities, waitForJob} from 'SDK'
const directory=process.env.LOCALAPPDATA
const c = await capabilities()
if(c.access!=='edit')throw Error(c.access)
const {manifest}=await createProject({name:'SDK-test',directory,mode:'motion',duration:1,settings:{width:1280,height:720}})
const {id}=await openProject(manifest)
const timeline=await project(id)
if((await timeline.getTimeline()).settings.width!==1280) throw Error("settings")
await timeline.batch({chapters:[{time:0,title:"test"}],tracks:[{type:"audio",id:"voice",clips:[]}]})
const edit=await project(id)
await edit.scene(({text})=>{text({text:'Test',duration:1})})
const {jobId}=await (await project(id)).exportVideo()
const result=await waitForJob(jobId,{timeout:30000,interval:200})
if(result.status!=='completed')throw Error(JSON.stringify(result))
console.log('Node SDK passed')
""".replace("from 'SDK'", f"from '{sdk}'")
            subprocess.run(
                ["node", "--input-type=module", "-e", script],
                env={
                    **os.environ,
                    "LOCALAPPDATA": str(root),
                    "CLOUDFRAME_PORT": "18763",
                },
                check=True,
                timeout=40,
            )
            k = baseline
            p.goto(url + "/#bot")
            p.wait_for_selector(".agentLog time")
            for title, status in [("只读", 200), ("关闭", 403), ("读写", 200)]:
                p.get_by_role("button", name=title, exact=True).click()
                p.wait_for_selector(
                    '.permissions [aria-pressed=true]:text-is("' + title + '")'
                )
                assert client.get(projects).status_code == status
                if title == "只读":
                    call("compareHistory", {"id": old})
                    call("updatePublication", change, 403)
                    call("createProject", create, 403)
                    call("exportVideo", dict(rev=0), 403)
                    call("cancelJob", {}, 403)
            assert token not in p.content() and "QA_ONLY" not in p.content()
            p.screenshot(path=str(target / "agentpreview.png"))
            p.click('a[href="/docs?studio"]')
            p.wait_for_selector(".opblock")
            print("Swagger", p.locator(".opblock").count(), errors)
            p.screenshot(path=str(target / "swaggerpreview.png"))
            assert p.locator(".opblock").count() == len(ops)
            block = p.locator("#operations-Projects-listProjects")
            block.locator(".opblock-summary").click()
            block.locator(".try-out__btn").click()

            def execute(expected):
                with p.expect_response(projects) as pending:
                    block.locator(".execute").first.click()
                assert pending.value.status == expected, pending.value.status

            execute(401)
            p.click(".auth-wrapper .authorize")
            p.locator(".dialog-ux input").first.fill(token)
            p.click(".auth-btn-wrapper .authorize")
            p.click(".dialog-ux .btn-done")
            execute(200)
            p.click("#back")
            p.wait_for_selector(".agentLog time")
            assert not errors, errors
            print("Agent discovery, permissions, history, Swagger OK")
            b.close()
    finally:
        proc.terminate()
        proc.wait()
