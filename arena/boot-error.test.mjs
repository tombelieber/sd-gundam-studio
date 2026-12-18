import test from 'node:test'
import assert from 'node:assert/strict'
import { retryLoad } from './boot-assets.mjs'
import { describeBootError } from './boot-error.mjs'

test('transient asset failures retry with increasing delays',async()=>{
  let calls=0
  const delays=[]
  const result=await retryLoad(async()=>{
    if(++calls<3)throw new TypeError('Failed to fetch')
    return 'loaded'
  },{sleep:ms=>delays.push(ms)})
  assert.equal(result,'loaded')
  assert.deepEqual(delays,[250,500])
})

test('aborts and unavailable WebGL 2 bypass retries',async()=>{
  for(const error of [new DOMException('Stopped','AbortError'),Object.assign(Error(),{code:'WEBGL2_UNAVAILABLE'})]){
    let calls=0
    await assert.rejects(retryLoad(()=>{calls++;throw error},{sleep:assert.fail}),e=>e===error)
    assert.equal(calls,1)
  }
})

test('exhausted retries tag the last error and retain its cause',async()=>{
  const cause=new Error('Model unavailable'),delays=[]
  let calls=0
  await assert.rejects(retryLoad(()=>{
    if(++calls===1)throw Error('first')
    throw cause
  },{attempts:2,delayMs:10,sleep:ms=>delays.push(ms)}),error=>{
    assert.equal(error.code,'ASSET_LOAD_FAILED')
    assert.equal(error.message,cause.message)
    assert.equal(error.cause,cause)
    return true
  })
  assert.equal(calls,2)
  assert.deepEqual(delays,[10])
})

const cases=[
  ['WEBGL2_UNAVAILABLE',[{code:'WEBGL2_UNAVAILABLE'},Error('Context unavailable'),Error('WebGL failed')],
    ['WebGL 2 is unavailable in this browser.','Enable Graphics Acceleration in browser settings, then relaunch your browser.'],
    ['瀏覽器未能啟用 WebGL 2。','請喺瀏覽器設定開啟「圖像加速」，再重新啟動瀏覽器。']],
  ['ASSET_LOAD_FAILED',[{code:'ASSET_LOAD_FAILED'},new TypeError('Failed to fetch'),new TypeError('Load failed'),
    Error('Network failure'),Error('Model unavailable'),Error('Incomplete data')],
    ['Could not download game assets.','Check your connection and tap Reload.'],
    ['未能下載遊戲檔案。','請檢查網絡連線，再按重新載入。']],
  ['INIT_FAILED',[Error('Unexpected state'),undefined],
    ['Could not start 3D graphics.','Reload the page or update your browser.'],
    ['未能啟動 3D 畫面。','請重新載入頁面或更新瀏覽器。']]
]
for(const [code,errors,en,zh] of cases){
  test(code+' gives actionable English and zh-HK diagnostics',()=>{
    for(const error of errors){
      assert.deepEqual(describeBootError(error,a=>a),{code,title:en[0],detail:en[1]})
      assert.deepEqual(describeBootError(error,(_,b)=>b),{code,title:zh[0],detail:zh[1]})
    }
  })
}
