"""Validate staged projects without modifying the source workspace or running editor."""
from pathlib import Path
import shutil,subprocess,os,requests,time,json,sqlite3,tempfile
from playwright.sync_api import sync_playwright
target=Path(__file__).resolve().parents[1]/'src-tauri/target'
stage=target/'anniversary-v1'
root=Path(tempfile.mkdtemp(dir=target)).resolve()
app=root/'app';app.mkdir()
home=root/'Cloudframe/qa';home.mkdir(parents=True)
exe=app/'Cloudframe.exe'
shutil.copy(target/'release/Cloudframe.exe',exe)
keys=['bCBLdvLw7zI','JP2sMx_T1dY','HW49GpWirHc']
heads={}
for k in keys:
 dst=root/k
 shutil.copytree(stage/k,dst)
 with sqlite3.connect(dst/'.cloudframe/history.sqlite3') as db:
  heads[k]=db.execute('select max(id) from versions').fetchone()[0]
 subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=s=320x180:r=1:d=6745','-c:v','libx264','-preset','ultrafast',str(dst/(k+'.mp4'))],check=True)
url='http://127.0.0.1:18763'
proc=subprocess.Popen([exe,'--test',root/keys[0]],env={**os.environ,'LOCALAPPDATA':str(root)},creationflags=0x08000000)
try:
 for _ in range(100):
  if proc.poll()!=None:raise RuntimeError((home.parent/'start-error.log').read_text('utf8'))
  if (home/'session').exists():break
  time.sleep(.1)
 h={'Authorization':'Bearer '+(home/'agent.token').read_text()}
 def req(op,data=None):
  r=requests.request('POST' if data!=None else 'GET',url+'/api/v1/projects/'+k+'/'+op,json=data,headers=h,timeout=15)
  assert r.ok,(k,op,r.status_code,r.text[:150])
  return r.json()
 with sync_playwright() as pw:
  b=pw.chromium.launch(channel='msedge',headless=True)
  c=b.new_context(viewport=dict(width=1280,height=800))
  c.add_cookies([dict(name='yf2',value=(home/'session').read_text(),url=url)])
  p=c.new_page();p.set_default_timeout(13000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)[:130]))
  for k in keys:
   dst=root/k
   def load(f):return json.loads((dst/f).read_text('utf8'))
   head=req('history')['head']
   cues=req('cues')['cues']
   cards=req('cards')
   print(k,len(cues),len(cards['creditSlots']),head,heads[k],flush=True)
   assert head==heads[k]
   assert req('state')==load('Timelines/main.json')
   assert req('publication')==load('Data/publication.json')
   assert cards['creditSlots']==load('Data/cards.json')['creditSlots']
   assert len(cues)==len(load('Data/subtitles.json'))
   r=p.goto(url+'/edit/'+k,wait_until='domcontentloaded')
   assert r.ok,p.locator('body').inner_text()[:100]
   p.wait_for_selector('#openHistory')
   p.wait_for_timeout(600)
   assert not errors,errors
   with sqlite3.connect(dst/'.cloudframe/history.sqlite3') as db:
    assert db.execute('pragma integrity_check').fetchone()==('ok',)
    assert db.execute("select count(*) from objects where instr(data,'data:image/')").fetchone()==(0,)
   refs=req('card-images')
   assert refs['images']==load('Data/cards.json')['creditImages']
   if k==keys[0]:
    p.click('#sideNav [data-pane=cards]')
    p.locator('#points img[data-card-image]').first.click(button='right')
    p.wait_for_selector('#assetChoice[open]')
    p.keyboard.press('Escape')
    key=next(iter(refs['images']))
    external=root/'测试图片.svg'
    external.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>')
    def change(mode):
     return req('card-image',dict(key=key,path=str(external),mode=mode,version=req('card-images')['version']))
    linked=change('link')
    assert linked['path']==str(external)
    assert req('cards')['creditImages'][key].startswith('data:image/svg+xml;base64,')
    external.unlink()
    assert '图片离线' in req('cards')['creditImages'][key]
    external.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>')
    copied=change('copy')
    assert copied['path'].startswith('Assets/Images/') and (dst/copied['path']).read_bytes()==external.read_bytes()
    external.unlink()
    assert req('cards')['creditImages'][key].startswith('data:image/svg+xml;base64,')
    for target,expected in [(head+1,str(external)),(head,refs['images'][key])]:
     tip=req('history')
     req('history/restore',dict(id=target,head=tip['head'],rev=tip['rev']))
     assert req('card-images')['images'][key]==expected
    with sqlite3.connect(dst/'.cloudframe/history.sqlite3') as db:
     assert db.execute("select count(*) from objects where instr(data,'data:image/')").fetchone()==(0,)
   assert not (home/(k+'.history.sqlite3')).exists()
  b.close()
 pub=req('publication')
 req('publication',dict(rev=pub['rev'],description='test'))
 assert load('Data/publication.json')['description']=='test'
 assert req('history')['head']==head+1
 print('OK')
finally:
 proc.terminate();proc.wait()
