"""Exercise the dashboard against private copies of the staged anniversary projects."""
from pathlib import Path
import os,shutil,tempfile,subprocess,time,json,sqlite3
from playwright.sync_api import sync_playwright
target=Path(__file__).resolve().parents[1]/'src-tauri/target'
source=Path((target.parents[2]/'projects.local').read_text('utf8').strip())
k='bCBLdvLw7zI'
with tempfile.TemporaryDirectory(dir=target) as tmp:
 root=Path(tmp)
 for key in [k,'JP2sMx_T1dY','HW49GpWirHc']:
  src=source/key
  for name in ['Assets/Images','Data','Timelines']:
   shutil.copytree(src/name,root/key/name)
  for name in ['Assets/cover.jpg','Cache/audio.wave','.cloudframe/layout.html']:
   dst=root/key/name;dst.parent.mkdir(exist_ok=True);shutil.copy(src/name,dst)
  name='.cloudframe/history.sqlite3'
  old=sqlite3.connect((src/name).as_uri()+'?mode=ro',uri=True)
  new=sqlite3.connect(root/key/name);old.backup(new);new.close();old.close()
  m=next(x for x in src.glob('*.cloudframe') if x.is_file())
  data=json.loads(m.read_text('utf8'));data['video']=str(src/data['video'])
  (root/key/m.name).write_text(json.dumps(data),'utf8')
 app=root/'app';app.mkdir()
 exe=app/'Cloudframe.exe'
 shutil.copy(target/'release/Cloudframe.exe',exe)
 url='http://127.0.0.1:18763'
 proc=subprocess.Popen([exe,'--test'],env={**os.environ,'LOCALAPPDATA':str(root)},creationflags=0x08000000)
 try:
  with sync_playwright() as pw:
   b=pw.chromium.launch(channel='msedge',headless=True)
   c=b.new_context(viewport=dict(width=1440,height=900))
   home=root/'Cloudframe/qa'
   (home/'last').write_text(k)
   c.add_cookies([dict(name='yf2',value=(home/'session').read_text(),url=url)])
   p=c.new_page();p.set_default_timeout(8000)
   errors=[]
   p.on('pageerror',lambda e:errors.append(str(e)[:200]))
   p.on('response',lambda r:print(r.status,r.url[:90]) if r.status>=400 else None)
   p.add_init_script("localStorage.setItem('yunframe.bCBLdvLw7zI.1.pos','1788.49')")
   p.goto(url)
   p.wait_for_selector('#resume')
   p.wait_for_function('document.querySelectorAll(".frame img").length===4 && [...document.querySelectorAll(".frame img")].every(i=>i.naturalWidth>0)')
   p.screenshot(path=str(target/'dash.png'))
   assert p.locator('.frame img').count()==4
   assert p.locator('.card').count()==3
   p.set_viewport_size(dict(width=1024,height=720))
   p.screenshot(path=str(target/'small.png'))
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
   p.click('.collapse')
   p.locator('.favorite').first.click()
   p.wait_for_selector('.favorite[aria-pressed=true]')
   p.click('nav a[href="#star"]')
   p.wait_for_selector('.card')
   assert p.locator('.card').count()==1
   p.click('.state');p.click('button:text-is("校对中")');p.click('dialog .primary')
   p.wait_for_selector('.state:text-is("校对中")')
   p.reload();p.wait_for_selector('.state:text-is("校对中")')
   p.click('.more');p.click('button:text-is("重命名")');p.fill('dialog input','测试工程');p.click('dialog .primary')
   p.wait_for_selector('.meta a:text-is("测试工程")')
   p.click('nav a[href="#folder"]')
   p.fill('#search','测试工程')
   p.click('button[title="列表"]')
   p.wait_for_selector('.rows .card')
   assert p.locator('.card').count()==1
   p.click('.more');p.click('button:text-is("从列表移除")');p.click('dialog button.danger')
   p.click('button:text-is("恢复")')
   p.wait_for_selector('.card')
   p.click('nav a[href="#bot"]')
   p.wait_for_selector('code')
   p.click('nav a[href="#disk"]')
   p.wait_for_selector('.details')
   p.click('nav a[href="#home"]')
   link=p.locator('.events a').first
   record=link.get_attribute('href').split('=')[-1]
   link.click()
   p.wait_for_selector('#historyPanel [aria-pressed=true]')
   assert '#'+record+' ·' in p.locator('#historyPanel [aria-pressed=true]').inner_text()
   p.keyboard.press('Escape')
   p.click('header button.brand')
   p.wait_for_selector('#resume')
   p.click('#resume')
   p.wait_for_selector('#tracks')
   assert not errors,errors
   b.close()
   print('Dashboard UI OK')
 finally:
  proc.terminate();proc.wait()

