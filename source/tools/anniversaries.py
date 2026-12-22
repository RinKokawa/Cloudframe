"""Stage the trusted anniversary projects, verify their source files and publish manifests last."""
import base64, datetime, hashlib, json, os, re, shutil, sqlite3, subprocess, sys
from pathlib import Path

repo=Path(__file__).resolve().parents[2]
root=Path((repo/'projects.local').read_text('utf-8-sig').strip())
home=Path(os.environ['LOCALAPPDATA'])/'Cloudframe'
stage=repo/'source/src-tauri/target/anniversary-v1'
projects={'bCBLdvLw7zI':'二','JP2sMx_T1dY':'三','HW49GpWirHc':'四'}
def write(f,v):
    f.parent.mkdir(parents=True,exist_ok=True)
    f.write_text(json.dumps(v,ensure_ascii=False,indent=2),'utf8')
def digest(f):
    return hashlib.sha256(f.read_bytes()).hexdigest() if f.exists() else None
def rows(f):
    def sec(t):
        h,m,s=re.split(':',t)
        return round(int(h)*3600+int(m)*60+float(s.replace(',','.')),3)
    result=[]
    for block in f.read_text('utf-8-sig').strip().split('\n\n'):
        _,ts,first,*rest=block.strip().splitlines()
        result.append([*map(sec,ts.split(' --> ')),'\n'.join(rest) or first,first if rest else ''])
    return result
def source(k):
    files=[root/k/'index.html',root/k/'字幕'/(k+'.zh-ja.srt')]
    files.extend(home/(k+'.'+ext) for ext in ['json','bak','publication.json','history.sqlite3','history.sqlite3-wal','publication.bak'])
    return {str(f):digest(f) for f in files}
def prepare(k,number):
    folder=root/k
    dst=stage/k
    src=source(k)
    if dst.exists():raise RuntimeError('Staging directory already exists')
    video=folder/(k+'.mp4')
    meta=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=width,height,avg_frame_rate,sample_rate:format=duration','-of','json',str(video)]))
    vs=next(s for s in meta['streams'] if 'width' in s)
    n,d=map(int,vs['avg_frame_rate'].split('/'))
    title=f'z² {number}周年直播'
    for path in ['Assets/Images','Assets/Fonts','Assets/Audio','Assets/Videos','Assets/Subtitles','.cloudframe','Data','Cache','Exports','Timelines','Motion']:
        (dst/path).mkdir(parents=True,exist_ok=True)
    manifest={'$schema':'https://cloudframe.tissue.studio/schemas/project/v1.json','format':'cloudframe-project','schemaVersion':1,'id':k,'name':title,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'settings':{'width':vs['width'],'height':vs['height'],'fps':{'numerator':n,'denominator':d},'sampleRate':int(next(s['sample_rate'] for s in meta['streams'] if 'sample_rate' in s))},'duration':float(meta['format']['duration']),'video':video.name,'activeTimeline':'main','timelines':[{'id':'main','path':'Timelines/main.json'}],'assets':'Assets','motion':'Motion','data':'Data','layout':'anniversary'}
    srt=folder/'字幕'/(k+'.zh-ja.srt')
    subs=rows(srt)
    write(dst/'Data/subtitles.json',subs)
    legacy=(folder/'index.html').read_text('utf8')
    cards={};chat={}
    def picture(uri):
        tag,raw=uri.split(',',1)
        blob=base64.b64decode(raw,validate=True)
        ext={'data:image/png;base64':'png','data:image/jpeg;base64':'jpg','data:image/svg+xml;base64':'svg'}[tag]
        name='Assets/Images/'+hashlib.sha256(blob).hexdigest()+'.'+ext
        (dst/name).write_bytes(blob)
        return name
    def extract(m):
        key,v=m.groups()
        obj=json.loads(v)
        if key in ['creditImages','chatIcons']:obj={a:picture(b) for a,b in obj.items()}
        if key in ['chatIcons','replayData']:chat[key]=obj
        elif key in ['previousTimes','cn']:
            expect=[r[3] if key=='cn' else [round(t*1000) for t in r[:2]] for r in subs]
            if obj!=expect:print('legacy overrides',key,sum(a!=b for a,b in zip(obj,expect)));chat[key]=obj
        else:cards[key]=obj
        return 'const '+key+'=null'
    layout=re.sub(r'^const (creditSlots|creditImages|creditInfo|lifeCards|chapterData|placements|chatIcons|replayData|previousTimes|cn)=(.*)$',extract,legacy,flags=re.M)
    wave=re.search(r"const peaks=Uint8Array.from\(atob\('([^']*)'",layout)[1]
    (dst/'Cache/audio.wave').write_text(wave,'ascii')
    layout=layout.replace(wave,'WAVEFORM')
    def extra(m):
        chat.setdefault('decorations',[]).append(picture(m[0]))
        return 'CF_DECORATION_'+str(len(chat['decorations'])-1)+'_END'
    layout=re.sub('data:image/jpeg;base64,[a-zA-Z0-9+/=]+',extra,layout)
    shell=dst/'.cloudframe/layout.html'
    shell.write_bytes(layout.encode())
    write(dst/'Data/cards.json',cards);write(dst/'Data/chat.json',chat)
    for ext,target,default in [('json','Timelines/main.json',dict(rev=0,edit={},code='',layers=[],cut=None)),('bak','Timelines/main.bak',None),('publication.json','Data/publication.json',dict(rev=0,description='',pinned='')),('publication.bak','Data/publication.bak',None)]:
        f=home/(k+'.'+ext)
        if f.exists():shutil.copyfile(f,dst/target)
        elif default is not None:write(dst/target,default)
    db=home/(k+'.history.sqlite3')
    if db.exists():
        a=sqlite3.connect(db.as_uri()+'?mode=ro',uri=True)
        b=sqlite3.connect(dst/'.cloudframe/history.sqlite3')
        a.backup(b)
        assert b.execute('pragma integrity_check').fetchone()==('ok',)
        assert not b.execute('select count(*) from pending').fetchone()[0]
        b.close();a.close()
    assert source(k)==src
    write(stage/(k+'.inputs'),src)
    write(dst/(title+'.cloudframe'),manifest)
    print(k,len(subs),len(cards['creditSlots']),len(chat.get('replayData',[])),digest(shell))
def publish():
    backup=repo/'.local-backups'/('originals-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
    for k in projects:
        src=json.loads((stage/(k+'.inputs')).read_text('utf8'))
        if source(k)!=src:raise RuntimeError('Source changed '+k)
        for f in (stage/k).iterdir():
            if (root/k/f.name).exists():raise FileExistsError(f.name)
        for name,h in src.items():
            if h:
                target=backup/k/Path(name).name
                target.parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(name,target)
                assert digest(target)==h
    print('Backup',backup)
    for k in projects:
        for f in (stage/k).iterdir():
            if f.is_dir():shutil.copytree(f,root/k/f.name)
        m=next(f for f in (stage/k).glob('*.cloudframe') if f.is_file())
        shutil.copyfile(m,root/k/m.name)
        print(root/k/m.name)
if __name__=='__main__':
    if sys.argv[1:]==['stage']:
        for k,n in projects.items():prepare(k,n)
    elif sys.argv[1:]==['publish']:publish()
    else:raise SystemExit('stage or publish')
