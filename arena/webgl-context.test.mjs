import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebGL2Context, createRenderer } from './webgl-context.mjs'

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
