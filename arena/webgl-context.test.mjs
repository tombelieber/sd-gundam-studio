import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebGL2Context, createRenderer, isDesynchronizedEligible, resolveRendererOptions } from './webgl-context.mjs'
import { createFrameProfiler } from './frame-profiler.mjs'

test('WebGL 2 relaxes desynchronized then antialiasing before GPU preference and stops on success',()=>{
  const context={},calls=[]
  const canvas={
    getContext(type,attrs){
      assert.equal(type,'webgl2')
      calls.push(attrs)
      return attrs.antialias||attrs.powerPreference==='high-performance'?null:context
    }
  }
  assert.deepEqual(createWebGL2Context(canvas),{context,antialias:false,alpha:false,degraded:true})
  assert.deepEqual(calls,[
    {antialias:true,alpha:false,powerPreference:'high-performance',desynchronized:true},
    {antialias:true,alpha:false,powerPreference:'high-performance'},
    {antialias:false,alpha:false,powerPreference:'high-performance'},
    {antialias:false,alpha:false,powerPreference:'default'}
  ])
})

test('desynchronized fallback preserves full quality without marking GPU degraded',()=>{
  const context={},calls=[]
  const canvas={
    getContext(type,attrs){
      calls.push(attrs)
      if(attrs.desynchronized)throw new Error('desynchronized unsupported')
      return context
    }
  }
  assert.deepEqual(createWebGL2Context(canvas),{context,antialias:true,alpha:false,degraded:false})
  assert.deepEqual(calls,[
    {antialias:true,alpha:false,powerPreference:'high-performance',desynchronized:true},
    {antialias:true,alpha:false,powerPreference:'high-performance'}
  ])

  const silentCtx={getContextAttributes:()=>({desynchronized:false})}
  assert.deepEqual(createWebGL2Context({getContext:()=>silentCtx}),
    {context:silentCtx,antialias:true,alpha:false,degraded:false})

  const explicitOffCalls=[]
  assert.deepEqual(createWebGL2Context({getContext:(t,a)=>{explicitOffCalls.push(a);return context}},{desynchronized:false}),
    {context,antialias:true,alpha:false,degraded:false})
  assert.deepEqual(explicitOffCalls,[{antialias:true,alpha:false,powerPreference:'high-performance'}])
})

test('renderer receives the recovered alpha context after driver exceptions',()=>{
  const context={}
  const canvas={getContext(type,attrs){
    if(attrs.powerPreference)throw new Error('Unsupported preference')
    return context
  }}
  class Renderer{constructor(options){this.options=options}}
  const {renderer,degraded}=createRenderer(canvas,Renderer)
  assert.equal(degraded,true)
  assert.deepEqual(renderer.options,{canvas,context,antialias:false,alpha:true})
  assert.equal(renderer.options.context,context)
})

test('preferred context keeps antialiasing, enables desynchronized, and removes the temporary listener',()=>{
  const context={},canvas=new EventTarget()
  canvas.getContext=()=>context
  let reads=0
  assert.deepEqual(createWebGL2Context(canvas),{context,antialias:true,alpha:false,desynchronized:true,degraded:false})
  const event=new Event('webglcontextcreationerror')
  Object.defineProperty(event,'statusMessage',{get(){reads++;return 'late'}})
  canvas.dispatchEvent(event)
  assert.equal(reads,0)
})

test('context failure preserves bounded WebGL 2 diagnostics and probes WebGL 1 last',()=>{
  const calls=[],canvas=new EventTarget()
  canvas.getContext=(type,attrs)=>{
    calls.push([type,attrs])
    const statusMessage=type==='webgl'?'legacy':'  '+'x'.repeat(180)+'  '
    canvas.dispatchEvent(Object.assign(new Event('webglcontextcreationerror'),{statusMessage}))
    return type==='webgl'?{}:null
  }
  assert.throws(()=>createWebGL2Context(canvas),{
    code:'WEBGL2_UNAVAILABLE',reason:'x'.repeat(160),webgl1:true
  })
  assert.equal(calls.length,6)
  assert.deepEqual(calls.slice(-2),[['webgl2',{antialias:false,alpha:true}],['webgl',undefined]])
  assert.throws(()=>createWebGL2Context({getContext(){throw Error()}}),{
    code:'WEBGL2_UNAVAILABLE',reason:'',webgl1:false
  })
})

test('transparent capture drops buffer preservation only as a last resort',()=>{
  const context={},calls=[]
  const canvas={getContext(type,attrs){
    calls.push(attrs)
    return attrs.preserveDrawingBuffer?null:context
  }}
  assert.deepEqual(createWebGL2Context(canvas,{alpha:true,preserveDrawingBuffer:true}),
    {context,antialias:false,alpha:true,degraded:true})
  assert.deepEqual(calls,[
    {antialias:true,alpha:true,powerPreference:'high-performance',preserveDrawingBuffer:true},
    {antialias:false,alpha:true,powerPreference:'high-performance',preserveDrawingBuffer:true},
    {antialias:false,alpha:true,powerPreference:'default',preserveDrawingBuffer:true},
    {antialias:false,alpha:true,preserveDrawingBuffer:true},
    {antialias:false,alpha:true}
  ])
})

test('renderer with explicit options skips duplicate attempts and keeps recovered capture settings',()=>{
  const context={},calls=[]
  const canvas={getContext(type,attrs){
    calls.push(attrs)
    return attrs.powerPreference==='default'?context:null
  }}
  class Renderer{constructor(options){this.options=options}}
  const preferred={antialias:false,alpha:true,preserveDrawingBuffer:true}
  const {renderer,degraded}=createRenderer(canvas,preferred,Renderer)
  assert.equal(degraded,true)
  assert.deepEqual(calls,[
    {...preferred,powerPreference:'high-performance'},
    {...preferred,powerPreference:'default'}
  ])
  assert.deepEqual(renderer.options,{canvas,context,...preferred})
  assert.equal(renderer.options.context,context)
})

test('transparent viewer without capture tries the plain alpha context only once',()=>{
  const calls=[]
  const canvas={getContext(type,attrs){
    if(type==='webgl2')calls.push(attrs)
    return null
  }}
  assert.throws(()=>createWebGL2Context(canvas,{antialias:false,alpha:true}),{code:'WEBGL2_UNAVAILABLE'})
  assert.deepEqual(calls,[
    {antialias:false,alpha:true,powerPreference:'high-performance'},
    {antialias:false,alpha:true,powerPreference:'default'},
    {antialias:false,alpha:true}
  ])
})

test('default powerPreference skips high-performance attempts for mobile and low-GPU recovery',()=>{
  const context={},calls=[]
  const canvas={getContext(type,attrs){
    calls.push(attrs)
    return attrs.antialias?null:context
  }}
  assert.deepEqual(createWebGL2Context(canvas,{powerPreference:'default'}),
    {context,antialias:false,alpha:false,degraded:true})
  assert.deepEqual(calls,[
    {antialias:true,alpha:false,powerPreference:'default',desynchronized:true},
    {antialias:true,alpha:false,powerPreference:'default'},
    {antialias:false,alpha:false,powerPreference:'default'}
  ])

  const calls2=[]
  const canvas2={getContext(type,attrs){
    calls2.push(attrs)
    return context
  }}
  assert.deepEqual(createWebGL2Context(canvas2,{antialias:false,powerPreference:'default'}),
    {context,antialias:false,alpha:false,desynchronized:true,degraded:false})
  assert.deepEqual(calls2,[
    {antialias:false,alpha:false,powerPreference:'default',desynchronized:true}
  ])
})

test('createWebGL2Context short-circuits immediately when context loss is blocked',()=>{
  const calls=[],canvas=new EventTarget()
  canvas.getContext=(type,attrs)=>{
    calls.push([type,attrs])
    canvas.dispatchEvent(Object.assign(new Event('webglcontextcreationerror'),{
      statusMessage:'Web page caused context loss and was blocked'
    }))
    return null
  }
  assert.throws(()=>createWebGL2Context(canvas,{antialias:false,powerPreference:'default',desynchronized:false}),error=>{
    assert.equal(error.code,'WEBGL2_UNAVAILABLE')
    assert.equal(error.blocked,true)
    assert.equal(error.webgl1,false)
    assert.equal(error.reason,'Web page caused context loss and was blocked')
    return true
  })
  assert.equal(calls.length,1)
  assert.equal(calls[0][0],'webgl2')
})

test('resolveRendererOptions gates desynchronized:true strictly to desktop Chromium/Edge-class browsers',()=>{
  const chromeMac='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  const headlessChrome='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36'
  const edgeWin='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
  const safariMac='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
  const firefoxDesktop='Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0'
  const iosSafari='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const iosChrome='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1'
  const iosEdge='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/131.0.0.0 Mobile/15E148 Safari/604.1'
  const androidChrome='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

  for(const ua of [chromeMac,headlessChrome,edgeWin]){
    assert.equal(isDesynchronizedEligible({userAgent:ua}),true,ua)
    assert.deepEqual(resolveRendererOptions({userAgent:ua}),{
      antialias:true,powerPreference:'high-performance',desynchronized:true
    },ua)
  }
  for(const ua of [safariMac,firefoxDesktop,iosSafari,iosChrome,iosEdge,androidChrome,'']){
    assert.equal(isDesynchronizedEligible({userAgent:ua}),false,ua||'empty')
    assert.deepEqual(resolveRendererOptions({userAgent:ua}),{
      antialias:true,powerPreference:'high-performance',desynchronized:false
    },ua||'empty')
  }
  assert.deepEqual(resolveRendererOptions({coarseMobile:true,userAgent:chromeMac}),{
    antialias:false,powerPreference:'default',desynchronized:false
  })
  assert.deepEqual(resolveRendererOptions({lowGpu:true,userAgent:chromeMac}),{
    antialias:false,powerPreference:'default',desynchronized:false
  })
})

test('createRenderer exposes actual getContextAttributes().desynchronized on userData and handles driver rejection',()=>{
  class FakeRenderer{
    constructor(options){this.options=options}
    getContextAttributes(){return this.options.context?.getContextAttributes?.()??null}
  }
  const acceptedCtx={getContextAttributes:()=>({desynchronized:true})}
  const accepted=createRenderer({getContext:()=>acceptedCtx},{desynchronized:true},FakeRenderer)
  assert.equal(accepted.desynchronized,true)
  assert.equal(accepted.renderer.userData.desynchronized,true)

  const rejectedCtx={getContextAttributes:()=>({desynchronized:false})}
  const rejected=createRenderer({getContext:()=>rejectedCtx},{desynchronized:true},FakeRenderer)
  assert.equal(rejected.desynchronized,false)
  assert.equal(rejected.renderer.userData.desynchronized,false)
  assert.equal(rejected.degraded,false)

  const thrownFallbackCtx={getContextAttributes:()=>({desynchronized:false})}
  const thrown=createRenderer({
    getContext(_type,attrs){
      if(attrs.desynchronized)throw new Error('driver rejected desynchronized')
      return thrownFallbackCtx
    }
  },{desynchronized:true},FakeRenderer)
  assert.equal(thrown.desynchronized,false)
  assert.equal(thrown.renderer.userData.desynchronized,false)
  assert.equal(thrown.degraded,false)

  const profiler=createFrameProfiler({storage:{getItem:()=>null,setItem(){}},host:{performance:{now:()=>0}}})
  assert.equal(profiler.report().desynchronized,false)
  profiler.setDesynchronized(true)
  assert.equal(profiler.report().desynchronized,true)
  profiler.setDesynchronized(false)
  assert.equal(profiler.report().desynchronized,false)
  profiler.dispose()
})

test('createWebGL2Context skips already-lost contexts and createRenderer maps mid-constructor loss to CONTEXT_LOST',()=>{
  const lostCtx={isContextLost:()=>true}
  assert.throws(()=>createWebGL2Context({getContext:()=>lostCtx},{antialias:false,powerPreference:'default',desynchronized:false}),{
    code:'CONTEXT_LOST'
  })

  let attempt=0
  const healthyCtx={isContextLost:()=>false}
  const recovered=createWebGL2Context({
    getContext(){return ++attempt===1?lostCtx:healthyCtx}
  },{antialias:true,powerPreference:'default',desynchronized:false})
  assert.equal(recovered.context,healthyCtx)
  assert.equal(recovered.degraded,true)

  let lostDuringInit=false
  const flakyCtx={isContextLost:()=>lostDuringInit}
  class FlakyRenderer{
    constructor(){
      lostDuringInit=true
      throw new TypeError("null is not an object (evaluating 'gl.getParameter')")
    }
  }
  assert.throws(()=>createRenderer({getContext:()=>flakyCtx},{desynchronized:false},FlakyRenderer),{
    code:'CONTEXT_LOST'
  })
})
