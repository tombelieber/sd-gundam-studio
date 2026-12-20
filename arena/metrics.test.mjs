import assert from 'node:assert/strict'
import { test } from 'node:test'
import { metrics, networkReadout, readings } from './instruments.mjs'

test('ACK, shot and edge use distinct proof and clear independently', () => {
  const s={ rtt: 36.8, edgeColo: 'HKG', shotMs: null }
  assert.equal(readings(s,{online:true},false).ping,'37 ms')
  assert.deepEqual(networkReadout(s,true),{edge:'HKG',shot:'—'})
  s.shotMs=85.6
  assert.deepEqual(networkReadout(s,true),{edge:'HKG',shot:'86 ms'})
  assert.deepEqual(networkReadout(s,false),{edge:'—',shot:'—'})
  assert.equal(readings(s,{online:false},false).online,false)
  s.shotMs=null
  assert.equal(networkReadout(s,true).shot,'—')
  assert.equal(readings({rtt:0},{online:true},true).ping,'—')
})

test('invalid edge IDs and unverified samples never appear on the panel', () => {
  for(const edgeColo of ['hkg',' HKG','HKG ','HK','NRT0','東京','HKG\n',null,{},['HKG']]){
    assert.equal(networkReadout({edgeColo},true).edge,'—')
  }
  for(const shotMs of [undefined,null,NaN,Infinity,-1,'24',false]){
    assert.equal(networkReadout({shotMs,rtt:66},true).shot,'—')
  }
  assert.equal(networkReadout({shotMs:.3},true).shot,'<1 ms')
})

test('network details appear only for online diagnostic mode in both languages', () => {
  const state={rtt:18,edgeColo:'HKG',shotMs:129}
  function render(online,diagnostics,zh) {
    const labels=[]
    const g={beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){},
      fillText(label){ labels.push(String(label)) }}
    metrics(g,0,0,state,{online,diagnostics,quality:2,fps:57,p95:17},zh)
    return labels
  }
  for(const zh of [true,false]){
    const active=render(true,true,zh)
    assert.ok(active.includes(zh?'輸入確認':'INPUT ACK'))
    assert.ok(active.includes(zh?'開火確認':'SHOT ACK'))
    assert.ok(active.includes(zh?'接入':'EDGE'))
    for(const tag of ['P95','FPS','HKG','18 ms','129 ms',zh?'高':'HIGH'])assert.ok(active.includes(tag))
    const local=render(false,true,zh)
    assert.ok(local.includes(zh?'本機':'LOCAL') && !local.includes('18 ms') && !local.includes('HKG'))
    const simple=render(true,false,zh)
    assert.ok(simple.includes('18 ms') && !simple.includes('129 ms') && !simple.includes('HKG'))
  }
})

test('top-left HUD pill displays localized RECONNECTING instead of LOCAL across all 7 locales', () => {
  const expected={
    en:'RECONNECTING',
    'zh-HK':'重新連線中',
    'zh-TW':'重新連線中',
    'zh-CN':'重新联机中',
    ja:'再接続中',
    ko:'재연결 중',
    th:'กำลังเชื่อมต่อ'
  }
  const state={rtt:18,edgeColo:'HKG',shotMs:129}
  for(const [lang,text] of Object.entries(expected)){
    const zh=lang==='zh-HK'||lang==='zh-TW'||lang==='zh-CN'
    for(const online of [false,true]){
      for(const diagnostics of [false,true]){
        const labels=[]
        const g={beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){},
          fillText(label){ labels.push(String(label)) }}
        metrics(g,0,0,state,{online,reconnecting:true,diagnostics,quality:2,fps:60,p95:16.7},zh,lang)
        assert.ok(labels.includes(text),`Expected ${text} for ${lang} (online=${online}, diag=${diagnostics}), got ${labels.join(', ')}`)
        assert.ok(!labels.includes('LOCAL') && !labels.includes('本機'),`LOCAL leaked during reconnect for ${lang}`)
        assert.ok(!labels.includes('HKG'),`Stale edge leaked during reconnect for ${lang}`)
        if(diagnostics)assert.ok(labels.includes('P95'),`Missing P95 diagnostic row during reconnect for ${lang}`)
      }
    }
  }
})
