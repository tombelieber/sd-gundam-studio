import test from 'node:test'
import assert from 'node:assert/strict'
import { retryLoad } from './boot-assets.mjs'
import { describeBootError, classifyBootReason, createBootErrorGate, extractBootDetail, isContextLossBlocked, isLowGpuSession, LOW_GPU_KEY, LOW_GPU_TTL_MS, markLowGpuSession, shouldAutoReloadContext, shouldAutoReloadOnRestore } from './boot-error.mjs'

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

const SAFE_STR_RE=/^[A-Za-z0-9._:-]{0,80}$/

test('retryLoad uses bounded exponential backoff with optional jitter',async()=>{
  let calls=0
  const delays=[]
  const result=await retryLoad(async()=>{
    if(++calls<5)throw new TypeError('Failed to fetch')
    return 'ok'
  },{attempts:5,delayMs:250,maxDelayMs:800,sleep:ms=>delays.push(ms)})
  assert.equal(result,'ok')
  assert.deepEqual(delays,[250,500,800,800])

  calls=0
  const jitterDelays=[]
  await retryLoad(async()=>{
    if(++calls<3)throw new Error('temporary 503')
    return 'ok'
  },{attempts:3,delayMs:100,jitterRatio:.2,random:()=>1,sleep:ms=>jitterDelays.push(ms)})
  assert.deepEqual(jitterDelays,[120,240])
})

test('retryLoad times out hung attempts and retries with ASSET_FETCH_TIMEOUT cause',async()=>{
  let calls=0
  const aborted=[]
  await assert.rejects(retryLoad(signal=>{
    calls++
    return new Promise((_,reject)=>{
      signal?.addEventListener('abort',()=>{aborted.push(calls);reject(signal.reason)},{once:true})
    })
  },{attempts:2,delayMs:1,timeoutMs:15,sleep:()=>Promise.resolve()}),error=>{
    assert.equal(error.code,'ASSET_LOAD_FAILED')
    assert.equal(error.cause?.code,'ASSET_FETCH_TIMEOUT')
    return true
  })
  assert.equal(calls,2)
  assert.deepEqual(aborted,[1,2])
})

test('retryLoad bypasses non-retryable 404 errors and preserves HTTP status',async()=>{
  let calls=0
  const notFound=Object.assign(new Error('Model unavailable (HTTP 404)'),{status:404})
  await assert.rejects(retryLoad(()=>{calls++;throw notFound},{sleep:assert.fail}),e=>e===notFound)
  assert.equal(calls,1)
})

test('retryLoad exhausts retryable 503 errors while preserving HTTP status',async()=>{
  let calls=0
  const busy=Object.assign(new Error('Model unavailable (HTTP 503)'),{status:503})
  await assert.rejects(retryLoad(()=>{calls++;throw busy},{attempts:2,delayMs:1,sleep:()=>Promise.resolve()}),error=>{
    assert.equal(error.code,'ASSET_LOAD_FAILED')
    assert.equal(error.status,503)
    assert.equal(error.cause,busy)
    return true
  })
  assert.equal(calls,2)
})

test('classifyBootReason produces specific SAFE_STR_RE reasons for boot failures',()=>{
  const matrix=[
    [Object.assign(new Error('WebGL 2 is unavailable'),{code:'WEBGL2_UNAVAILABLE'}),{},'webgl_unavailable'],
    [Object.assign(new Error('WebGL context lost during boot'),{code:'CONTEXT_LOST'}),{},'context_lost'],
    [new Error('Shader compile failed'),{},'shader_compile'],
    [Object.assign(new Error('Out of memory'),{name:'RangeError'}),{},'out_of_memory'],
    [Object.assign(new Error('Asset fetch timed out'),{name:'TimeoutError',code:'ASSET_FETCH_TIMEOUT'}),{},'asset_fetch_timeout'],
    [Object.assign(new Error('Asset load failed',{cause:Object.assign(new Error('Asset fetch timed out'),{name:'TimeoutError',code:'ASSET_FETCH_TIMEOUT'})}),{code:'ASSET_LOAD_FAILED'}),{},'asset_fetch_timeout'],
    [Object.assign(new Error('Model unavailable (HTTP 404)'),{status:404}),{},'asset_fetch_404'],
    [Object.assign(new Error('Asset load failed',{cause:Object.assign(new Error('Model unavailable (HTTP 503)'),{status:503})}),{code:'ASSET_LOAD_FAILED',status:503}),{},'asset_fetch_503'],
    [new TypeError('Failed to fetch'),{online:false},'network_offline'],
    [new Error('Incomplete model'),{},'asset_decompress'],
    [new TypeError('Load failed'),{},'asset_load_failed'],
    [new DOMException('Stopped','AbortError'),{},'init_aborted'],
    [new Error('Unexpected state'),{},'init_failed'],
    [Object.assign(new Error('boom'),{code:'WEIRD code/with spaces & unicode 壞掉!'+'x'.repeat(100)}),{},null],
    [undefined,{},'init_failed']
  ]
  for(const [error,opts,expected] of matrix){
    const reason=classifyBootReason(error,opts)
    assert.match(reason,SAFE_STR_RE)
    assert.ok(reason.length>0)
    if(expected!==null)assert.equal(reason,expected)
  }
})

test('describeBootError handles new explicit recovery codes in EN and zh-HK',()=>{
  for(const code of ['CONTEXT_LOST','SHADER_COMPILE_FAILED','NETWORK_OFFLINE','ASSET_FETCH_TIMEOUT']){
    const en=describeBootError({code},a=>a)
    const zh=describeBootError({code},(_,b)=>b)
    assert.equal(en.code,code)
    assert.equal(zh.code,code)
    assert.ok(en.title&&en.detail)
    assert.ok(zh.title&&zh.detail)
  }
})

test('createBootErrorGate deduplicates boot context_lost and blocks delayed context_lost after webgl_unavailable',()=>{
  // 1. Visible webglcontextlost during init followed by init().catch(CONTEXT_LOST)
  const g1=createBootErrorGate()
  assert.deepEqual(g1.onContextLost({hidden:false,hasGame:false}),{ignore:false,track:true})
  assert.deepEqual(g1.onInitError('context_lost',{hidden:false}),{track:false,showUi:false})

  // 2. Hidden webglcontextlost during init followed by init().catch(CONTEXT_LOST)
  const g2=createBootErrorGate()
  assert.deepEqual(g2.onContextLost({hidden:true,hasGame:false}),{ignore:false,track:false})
  assert.deepEqual(g2.onInitError('context_lost',{hidden:false}),{track:false,showUi:false})

  // 3. webgl_unavailable in init().catch followed by delayed webglcontextlost on failed canvas
  const g3=createBootErrorGate()
  assert.deepEqual(g3.onInitError('webgl_unavailable',{hidden:false}),{track:true,showUi:true})
  assert.deepEqual(g3.onContextLost({hidden:false,hasGame:false}),{ignore:true,track:false})

  // 4. Runtime webglcontextlost deduplicates before restore and resets after restore
  const g4=createBootErrorGate()
  assert.deepEqual(g4.onContextLost({hidden:false,hasGame:true}),{ignore:false,track:true})
  assert.deepEqual(g4.onContextLost({hidden:false,hasGame:true}),{ignore:false,track:false})
  g4.onContextRestored()
  assert.equal(g4.isContextLost(),false)
  assert.deepEqual(g4.onContextLost({hidden:false,hasGame:true}),{ignore:false,track:true})

  // 5. Direct CONTEXT_LOST thrown in init without prior event tracks once when visible, skips when hidden
  const g5=createBootErrorGate()
  assert.deepEqual(g5.onInitError('context_lost',{hidden:false}),{track:true,showUi:true})
  const g6=createBootErrorGate()
  assert.deepEqual(g6.onInitError('context_lost',{hidden:true}),{track:false,showUi:true})

  // 6. Background resume grace window marks context_lost as resumeFromHidden instead of immediately tracking
  const g7=createBootErrorGate({hiddenGraceMs:2500})
  g7.onVisibilityChange(true,1000)
  g7.onVisibilityChange(false,5000)
  assert.deepEqual(g7.onContextLost({hidden:false,hasGame:true,now:5400}),{ignore:false,track:false,resumeFromHidden:true})
  g7.onContextRestored()
  assert.deepEqual(g7.onContextLost({hidden:false,hasGame:true,now:8000}),{ignore:false,track:true})
})

test('classifyBootReason walks multi-level cause.cause chains and extractBootDetail stays zero-PII',()=>{
  const deepTimeout=new Error('Boot failed',{
    cause:new Error('Asset pipeline failed',{
      cause:Object.assign(new Error('Asset fetch timed out after 15000ms'),{name:'TimeoutError',code:'ASSET_FETCH_TIMEOUT',asset:'rig0'})
    })
  })
  assert.equal(classifyBootReason(deepTimeout), 'asset_fetch_timeout')
  const detailRig=extractBootDetail(deepTimeout)
  assert.match(detailRig,SAFE_STR_RE)
  assert.match(detailRig,/^rig0:/)

  const deep503=new Error('Boot failed',{
    cause:new Error('Load wrapper',{cause:Object.assign(new Error('HTTP 503'),{status:503})})
  })
  assert.equal(classifyBootReason(deep503),'asset_fetch_503')

  const webglErr=Object.assign(new Error('WebGL 2 is unavailable'),{
    code:'WEBGL2_UNAVAILABLE',
    webgl1:true,
    reason:'Could not create context at https://evil.example/secret user@example.com /home/pilot/dev'
  })
  const detailGl=extractBootDetail(webglErr)
  assert.match(detailGl,SAFE_STR_RE)
  assert.match(detailGl,/^webgl1_only/)
  assert.doesNotMatch(detailGl,/evil\.example|user@|home|pilot/i)
})

test('markLowGpuSession and isLowGpuSession enforce TTL and survive missing/corrupt storage',()=>{
  const map=new Map()
  const storage={
    getItem:k=>map.has(k)?map.get(k):null,
    setItem:(k,v)=>map.set(k,String(v)),
    removeItem:k=>map.delete(k)
  }
  assert.equal(isLowGpuSession(storage,10_000),false)
  markLowGpuSession(storage,10_000)
  assert.equal(map.get(LOW_GPU_KEY),'10000')
  assert.equal(isLowGpuSession(storage,10_000+LOW_GPU_TTL_MS-1),true)
  assert.equal(isLowGpuSession(storage,10_000+LOW_GPU_TTL_MS),false)
  assert.equal(map.has(LOW_GPU_KEY),false)

  // Future timestamp (clock skew) or corrupt value clears latch safely.
  map.set(LOW_GPU_KEY,'not-a-number')
  assert.equal(isLowGpuSession(storage,10_000),false)
  assert.equal(map.has(LOW_GPU_KEY),false)
  map.set(LOW_GPU_KEY,'999999')
  assert.equal(isLowGpuSession(storage,10_000),false)
  assert.equal(map.has(LOW_GPU_KEY),false)

  // Null or throwing storage never throws.
  assert.doesNotThrow(()=>markLowGpuSession(null,10_000))
  assert.equal(isLowGpuSession(null,10_000),false)
  const broken={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}}
  assert.doesNotThrow(()=>markLowGpuSession(broken,10_000))
  assert.equal(isLowGpuSession(broken,10_000),false)
})

test('retryLoad escalates attempt timeout with timeoutScale and tags asset name on exhaustion',async()=>{
  const seenAborts=[]
  let calls=0
  await assert.rejects(retryLoad(signal=>{
    calls++
    const started=Date.now()
    return new Promise((_,reject)=>{
      signal?.addEventListener('abort',()=>{
        seenAborts.push(Date.now()-started)
        reject(signal.reason)
      },{once:true})
    })
  },{attempts:2,delayMs:1,timeoutMs:15,timeoutScale:2,maxTimeoutMs:60,tag:'rig0',sleep:()=>Promise.resolve()}),error=>{
    assert.equal(error.code,'ASSET_LOAD_FAILED')
    assert.equal(error.asset,'rig0')
    assert.equal(error.cause?.code,'ASSET_FETCH_TIMEOUT')
    return true
  })
  assert.equal(calls,2)
  assert.equal(seenAborts.length,2)
  assert.ok(seenAborts[1]>=seenAborts[0]-5,'second attempt timeout should not shrink')
})

test('classifyBootReason detects iOS null-shader TypeError and contextLost flag as context_lost',()=>{
  const nullShaderErr=new TypeError("Argument 1 ('shader') to WebGL2RenderingContext.attachShader must be an instance of WebGLShader")
  assert.equal(classifyBootReason(nullShaderErr), 'context_lost')
  assert.equal(classifyBootReason(new Error('WebGL 2 is unavailable'),{contextLost:true}), 'context_lost')
})

test('isContextLossBlocked and describeBootError give close-and-reopen-tab recovery copy',()=>{
  const blockedErr=Object.assign(new Error('WebGL 2 is unavailable'),{
    code:'WEBGL2_UNAVAILABLE',
    blocked:true,
    reason:'Web page caused context loss and was blocked'
  })
  assert.equal(isContextLossBlocked(blockedErr),true)
  assert.equal(isContextLossBlocked(new Error('Plain network timeout')),false)
  const en=describeBootError(blockedErr,a=>a)
  const zh=describeBootError(blockedErr,(_,b)=>b)
  assert.equal(en.code,'WEBGL2_UNAVAILABLE')
  assert.match(en.detail,/Close and reopen/i)
  assert.match(zh.detail,/關閉並重新開啟/)
})

test('classifyBootReason catches Chromium shaderSource/WebGL null-handle TypeErrors as context_lost',()=>{
  const chromeShader=new TypeError("Failed to execute 'shaderSource' on 'WebGL2RenderingContext': parameter 1 is not of type 'WebGLShader'.")
  assert.equal(classifyBootReason(chromeShader),'context_lost')
  const chromeAttach=new TypeError("Failed to execute 'attachShader' on 'WebGL2RenderingContext': parameter 1 is not of type 'WebGLProgram'.")
  assert.equal(classifyBootReason(chromeAttach),'context_lost')
})

test('extractBootDetail preserves Safari/V8 null-deref targets and bare Error hints without PII',()=>{
  const safariNull=new TypeError("null is not an object (evaluating 'gl.getParameter')")
  const d1=extractBootDetail(safariNull)
  assert.match(d1,SAFE_STR_RE)
  assert.equal(d1,'TypeError:null_eval_gl.getParameter')

  const safariUndef=new TypeError("undefined is not an object (evaluating 'program.getUniforms')")
  const d2=extractBootDetail(safariUndef)
  assert.match(d2,SAFE_STR_RE)
  assert.equal(d2,'TypeError:undef_eval_program.getUniforms')

  const v8Read=new TypeError("Cannot read properties of null (reading 'alpha')")
  const d3=extractBootDetail(v8Read)
  assert.match(d3,SAFE_STR_RE)
  assert.equal(d3,'TypeError:null_read_alpha')

  const bareErr=new Error('')
  bareErr.stack='Error\n    at bootAirspace (https://example.com/app.js:12:34)'
  const d4=extractBootDetail(bareErr)
  assert.match(d4,SAFE_STR_RE)
  assert.equal(d4,'at_bootAirspace')
  assert.doesNotMatch(d4,/example\.com|https/i)
})

test('describeBootError gives actionable IAB recovery copy on iOS and Android without breaking non-IAB copy',()=>{
  const unavail=Object.assign(new Error('WebGL 2 is unavailable'),{code:'WEBGL2_UNAVAILABLE'})
  const iosIab=describeBootError(unavail,a=>a,{inApp:true,platform:'ios'})
  assert.equal(iosIab.code,'WEBGL2_UNAVAILABLE')
  assert.match(iosIab.detail,/Open in Safari/i)
  const androidIab=describeBootError(unavail,a=>a,{inApp:true,platform:'android'})
  assert.match(androidIab.detail,/Open in Chrome/i)

  const blockedErr=Object.assign(new Error('WebGL 2 is unavailable'),{code:'WEBGL2_UNAVAILABLE',blocked:true,reason:'Web page caused context loss and was blocked'})
  const androidBlocked=describeBootError(blockedErr,a=>a,{inApp:true,platform:'android'})
  assert.match(androidBlocked.detail,/Open in Chrome/i)

  const persistentLost=describeBootError({code:'CONTEXT_LOST'},a=>a,{inApp:true,platform:'ios',persistent:true})
  assert.equal(persistentLost.code,'CONTEXT_LOST')
  assert.match(persistentLost.detail,/Open in Safari/i)
})

test('shouldAutoReloadContext and shouldAutoReloadOnRestore prevent blocked-tab reload loops',()=>{
  assert.equal(shouldAutoReloadContext({hasGame:false,blocked:false,startedLowGpu:false,hidden:false,canAutoReload:true}),true)
  assert.equal(shouldAutoReloadContext({hasGame:false,blocked:false,startedLowGpu:true,hidden:false,canAutoReload:true}),false)
  assert.equal(shouldAutoReloadContext({hasGame:false,blocked:true,startedLowGpu:false,hidden:false,canAutoReload:true}),false)
  assert.equal(shouldAutoReloadContext({hasGame:false,blocked:false,startedLowGpu:false,hidden:true,canAutoReload:true}),false)
  assert.equal(shouldAutoReloadContext({hasGame:true,blocked:false,startedLowGpu:false,hidden:false,canAutoReload:true}),false)

  assert.equal(shouldAutoReloadOnRestore({blocked:false,startedLowGpu:false,hidden:false,canAutoReload:true}),true)
  assert.equal(shouldAutoReloadOnRestore({blocked:false,startedLowGpu:true,hidden:false,canAutoReload:true}),false)
  assert.equal(shouldAutoReloadOnRestore({blocked:true,startedLowGpu:false,hidden:false,canAutoReload:true}),false)
  assert.equal(shouldAutoReloadOnRestore({blocked:false,startedLowGpu:false,hidden:true,canAutoReload:true}),false)
})

test('retryLoad keeps actively streaming downloads alive via touchProgress up to hardTimeoutMs',async()=>{
  let calls=0
  let ticks=0
  const result=await retryLoad((signal,touchProgress)=>{
    calls++
    return new Promise((resolve,reject)=>{
      signal?.addEventListener('abort',()=>reject(signal.reason),{once:true})
      const iv=setInterval(()=>{
        ticks++
        touchProgress()
        if(ticks>=4){
          clearInterval(iv)
          resolve('streamed-ok')
        }
      },12)
    })
  },{attempts:1,timeoutMs:25,hardTimeoutMs:200,tag:'rig0',sleep:()=>Promise.resolve()})
  assert.equal(result,'streamed-ok')
  assert.equal(calls,1)
  assert.ok(ticks>=4)

  // Still aborts promptly when progress stops (stalled stream)
  let stallCalls=0
  await assert.rejects(retryLoad((signal,touchProgress)=>{
    stallCalls++
    touchProgress()
    return new Promise((_,reject)=>{
      signal?.addEventListener('abort',()=>reject(signal.reason),{once:true})
    })
  },{attempts:2,delayMs:1,timeoutMs:18,hardTimeoutMs:200,tag:'rig0',sleep:()=>Promise.resolve()}),error=>{
    assert.equal(error.code,'ASSET_LOAD_FAILED')
    assert.equal(error.asset,'rig0')
    assert.equal(error.cause?.code,'ASSET_FETCH_TIMEOUT')
    return true
  })
  assert.equal(stallCalls,2)

  // Still enforces hardTimeoutMs ceiling even if progress ticks forever
  let trickleTimer=null
  try{
    await assert.rejects(retryLoad((signal,touchProgress)=>{
      return new Promise((_,reject)=>{
        signal?.addEventListener('abort',()=>{
          if(trickleTimer)clearInterval(trickleTimer)
          reject(signal.reason)
        },{once:true})
        trickleTimer=setInterval(()=>touchProgress(),10)
      })
    },{attempts:1,timeoutMs:25,hardTimeoutMs:55,tag:'rig0',sleep:()=>Promise.resolve()}),error=>{
      assert.equal(error.code,'ASSET_LOAD_FAILED')
      assert.equal(error.cause?.code,'ASSET_FETCH_TIMEOUT')
      assert.match(error.cause?.message||'',/55ms/)
      return true
    })
  }finally{
    if(trickleTimer)clearInterval(trickleTimer)
  }
})

test('readRig fires onProgress as gzip chunks stream in and clamps out-of-range bone indices',async()=>{
  const { gzipSync } = await import('node:zlib')
  const { readRig } = await import('./model.mjs')
  const head={
    version:3,
    top:3.22,
    bottom:0,
    links:[['ZGMF-X20A',-1],['Torso',0]],
    poses:{rest:[[0,0,0,0,0,0,1,1,1,1],[0,1,0,0,0,0,1,1,1,1]]},
    motion:null,
    counts:[9,9,18,3,3,3,3,3,3]
  }
  const headerRaw=Buffer.from(JSON.stringify(head))
  const pad=(4-(headerRaw.length%4))%4
  const headerBuf=Buffer.concat([headerRaw,Buffer.alloc(pad,0x20)])
  const lenBuf=Buffer.alloc(4)
  lenBuf.writeUInt32LE(headerBuf.length,0)
  const pos=new Int16Array([0,0,0, 1024,0,0, 0,1024,0])
  const norm=new Int8Array([0,127,0, 0,127,0, 0,127,0])
  const paint=new Uint8Array(18).fill(200)
  const rig=new Uint8Array([0,1,250]) // 250 exceeds links.length (2) -> must clamp to 0
  const tri=new Uint32Array([0,1,2])
  const cav=new Uint8Array([255,255,255])
  const raw=Buffer.concat([
    lenBuf,headerBuf,
    Buffer.from(pos.buffer),Buffer.from(norm.buffer),Buffer.from(paint.buffer),Buffer.from(rig.buffer),
    Buffer.from(tri.buffer),Buffer.from(tri.buffer),Buffer.from(tri.buffer),Buffer.from(tri.buffer),
    Buffer.from(cav.buffer)
  ])
  const gz=gzipSync(raw)
  const mid=Math.floor(gz.length/2)
  const origFetch=globalThis.fetch
  let progressTicks=0
  globalThis.fetch=async()=>new Response(new ReadableStream({
    start(controller){
      controller.enqueue(gz.subarray(0,mid))
      controller.enqueue(gz.subarray(mid))
      controller.close()
    }
  }),{status:200})
  try{
    const asset=await readRig('/sortie/fake.bin',undefined,()=>{progressTicks++})
    assert.ok(progressTicks>=2,'readRig must invoke onProgress for streaming body chunks')
    const skinIdx=asset.lod[0].getAttribute('skinIndex').array
    assert.equal(skinIdx[0],0)
    assert.equal(skinIdx[4],1)
    assert.equal(skinIdx[8],0,'out-of-range rig bone index must clamp safely to 0')
  }finally{
    globalThis.fetch=origFetch
  }
})
