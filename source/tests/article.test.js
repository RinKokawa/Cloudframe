import test from 'node:test'
import assert from 'node:assert/strict'
import {layoutArticle,wrapLines} from '../src/article.js'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const measure = s=>[...s].length*10
const ctx={measureText:s=>({width:measure(s)})}

test('English words, Chinese punctuation and overlong tokens wrap without losing offsets',()=>{
  for(const s of ['The same test without images','这个句子，不能丢。','abcdefghijk 处理器','Hi 中文 test！']){
    const rows=wrapLines(s,50,measure)
    assert.equal(rows.map(r=>r.text).join('').replaceAll(' ',''),s.replaceAll(' ',''))
    for(const r of rows){
      assert.equal(s.slice(r.start,r.end),r.text)
      assert.ok(measure(r.text)<=50)
      assert.doesNotMatch(r.text,/^[，。！]/)
    }
  }
  assert.equal(wrapLines('one cat',50,measure)[1].text,'cat')
})

test('reflow and inserted text automatically move camera and all keyword spans',()=>{
  const highlight='一个完整的跨行例子无需手工设置任何高亮坐标'
  const p={width:160,size:14,title:'Title',highlight,text:'段首'+highlight+'，段尾。'}
  const first=layoutArticle(ctx,p)
  const second=layoutArticle(ctx,{...p,text:'New paragraph.\n这是补充的说明文字。'+p.text})
  const wide=layoutArticle(ctx,{...p,width:480})
  assert.ok(second.center>first.center)
  assert.ok(first.lines.filter(l=>l.mark).length>1)
  assert.equal(wide.lines.filter(l=>l.mark).length,1)
  for(const result of [first,second,wide]){
    assert.equal(result.total,measure(highlight))
    assert.equal(result.lines.filter(l=>l.mark).map(l=>l.text.slice(l.mark.x/10,(l.mark.x+l.mark.width)/10)).join(''),highlight)
  }
  assert.equal(layoutArticle(ctx,{...p,text:'无匹配'}).total,0)
})

test('Motion worker compiles article to text without a media asset',()=>{
  let output
  const self={}
  runInNewContext(readFileSync(new URL('../src/worker.js',import.meta.url),'utf8'),{self,postMessage:v=>{output=v}})
  self.onmessage({data:{time:0,cues:[],code:`article({paragraphs:['one','two'],reveal:0},to(.5,{reveal:1}))`}})
  const [layer]=output.layers
  assert.equal(layer.type,'text');assert.equal(layer.style.article,true)
  assert.equal(layer.style.text,'one\ntwo');assert.equal(layer.style.asset,undefined)
  assert.equal(layer.frames[0].to.reveal,1)
})
