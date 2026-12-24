import * as T from 'three'

export const webgl2UnavailableMessage='瀏覽器未能啟用 WebGL 2。請喺瀏覽器設定開啟「圖像加速」，再重新啟動瀏覽器。'

const MOBILE_UA_RE=/\b(?:Android|iPhone|iPad|iPod|Mobile|CriOS|EdgiOS|FxiOS)\b/i
const CHROMIUM_UA_RE=/\b(?:HeadlessChrome|Chrome|Chromium|Edg)\/\d/

export function isDesynchronizedEligible({coarseMobile=false,lowGpu=false,userAgent}={}){
  if(coarseMobile||lowGpu)return false
  const ua=typeof userAgent==='string'?userAgent:(globalThis.navigator?.userAgent||'')
  if(!ua||MOBILE_UA_RE.test(ua))return false
  return CHROMIUM_UA_RE.test(ua)
}

export function resolveRendererOptions({coarseMobile=false,lowGpu=false,userAgent}={}){
  if(coarseMobile||lowGpu){
    return {antialias:false,powerPreference:'default',desynchronized:false}
  }
  return {
    antialias:true,
    powerPreference:'high-performance',
    desynchronized:isDesynchronizedEligible({coarseMobile,lowGpu,userAgent})
  }
}

function contextOptions({
  antialias=true,
  alpha=false,
  preserveDrawingBuffer=false,
  powerPreference='high-performance',
  desynchronized=true
}){
  const capture=preserveDrawingBuffer?{preserveDrawingBuffer:true}:{}
  const wantDesync=desynchronized!==false&&!alpha&&!preserveDrawingBuffer
  const options=[]
  if(wantDesync){
    options.push({antialias,alpha,powerPreference,...capture,desynchronized:true})
  }
  if(powerPreference==='default'){
    options.push(
      {antialias,alpha,powerPreference:'default',...capture},
      {antialias:false,alpha,powerPreference:'default',...capture}
    )
  }else{
    options.push(
      {antialias,alpha,powerPreference:'high-performance',...capture},
      {antialias:false,alpha,powerPreference:'high-performance',...capture},
      {antialias:false,alpha,powerPreference:'default',...capture}
    )
  }
  // Keep the original four attempts for the default opaque, antialiased viewer.
  if(!antialias||alpha||preserveDrawingBuffer)options.push({antialias:false,alpha,...capture})
  options.push({antialias:false,alpha:true})
  const unique=new Map(options.map(attrs=>[JSON.stringify(attrs),attrs]))
  return [...unique.values()]
}

export function createWebGL2Context(canvas,preferred={}){
  const primaryAntialias=preferred.antialias!==undefined?!!preferred.antialias:true
  const primaryAlpha=!!preferred.alpha
  const primaryPreserve=!!preferred.preserveDrawingBuffer
  const primaryPower=preferred.powerPreference==='default'?'default':'high-performance'
  const options=contextOptions(preferred)
  let reason=''
  let blocked=false
  let hadLostContext=false
  function capture(event){
    reason=event.statusMessage?.trim().slice(0,160)||reason
    if(/blocked|context\s*loss|disabled/i.test(reason))blocked=true
  }
  canvas.addEventListener?.('webglcontextcreationerror',capture)
  try{
    for(const attrs of options){
      let context
      try{context=canvas.getContext('webgl2',attrs)}catch{continue}
      if(context){
        if(typeof context.isContextLost==='function'&&context.isContextLost()){
          hadLostContext=true
          continue
        }
        const actual=typeof context.getContextAttributes==='function'?context.getContextAttributes():null
        const desynchronized=!!attrs.desynchronized&&(actual?actual.desynchronized===true:true)
        const degraded=
          !!attrs.antialias!==primaryAntialias||
          (primaryPower!=='default'&&attrs.powerPreference!=='high-performance')||
          !!attrs.alpha!==primaryAlpha||
          (primaryPreserve&&!attrs.preserveDrawingBuffer)
        return {
          context,antialias:!!attrs.antialias,alpha:!!attrs.alpha,
          ...(attrs.preserveDrawingBuffer?{preserveDrawingBuffer:true}:{}),
          ...(desynchronized?{desynchronized:true}:{}),
          degraded
        }
      }
      if(blocked)break
    }
  }finally{
    canvas.removeEventListener?.('webglcontextcreationerror',capture)
  }
  if(blocked){
    throw Object.assign(new Error('WebGL 2 is unavailable'),{code:'WEBGL2_UNAVAILABLE',reason,webgl1:false,blocked:true})
  }
  if(hadLostContext){
    throw Object.assign(new Error('WebGL context lost during renderer creation'),{code:'CONTEXT_LOST',reason})
  }
  let webgl1=false
  try{webgl1=!!canvas.getContext('webgl')}catch{}
  throw Object.assign(new Error('WebGL 2 is unavailable'),{code:'WEBGL2_UNAVAILABLE',reason,webgl1})
}

export function createRenderer(canvas,optionsOrRenderer=T.WebGLRenderer,maybeRenderer=T.WebGLRenderer){
  const legacy=typeof optionsOrRenderer==='function'
  const preferred=legacy?{}:optionsOrRenderer||{}
  const Renderer=legacy?optionsOrRenderer:maybeRenderer
  const {degraded,...options}=createWebGL2Context(canvas,preferred)
  let renderer
  try{
    renderer=new Renderer({canvas,...options})
  }catch(error){
    if(options.context?.isContextLost?.()){
      throw Object.assign(new Error('WebGL context lost during renderer creation',{cause:error}),{code:'CONTEXT_LOST'})
    }
    throw error
  }
  const actual=typeof renderer.getContextAttributes==='function'
    ?renderer.getContextAttributes()
    :(typeof options.context?.getContextAttributes==='function'?options.context.getContextAttributes():null)
  const desynchronized=options.desynchronized===true&&(actual?actual.desynchronized===true:true)
  if(!renderer.userData||typeof renderer.userData!=='object')renderer.userData={}
  renderer.userData.desynchronized=desynchronized
  return {renderer,degraded,desynchronized}
}

export {
  detectEnginePreference,
  isWebGPURenderer,
  isActiveWebGPU,
  createArenaRenderer
} from './renderer-backend.mjs'
