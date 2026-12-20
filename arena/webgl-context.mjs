import * as T from 'three'

export const webgl2UnavailableMessage='瀏覽器未能啟用 WebGL 2。請喺瀏覽器設定開啟「圖像加速」，再重新啟動瀏覽器。'

function contextOptions({antialias=true,alpha=false,preserveDrawingBuffer=false,powerPreference='high-performance'}){
  const capture=preserveDrawingBuffer?{preserveDrawingBuffer:true}:{}
  const options=powerPreference==='default'?[
    {antialias,alpha,powerPreference:'default',...capture},
    {antialias:false,alpha,powerPreference:'default',...capture}
  ]:[
    {antialias,alpha,powerPreference:'high-performance',...capture},
    {antialias:false,alpha,powerPreference:'high-performance',...capture},
    {antialias:false,alpha,powerPreference:'default',...capture}
  ]
  // Keep the original four attempts for the default opaque, antialiased viewer.
  if(!antialias||alpha||preserveDrawingBuffer)options.push({antialias:false,alpha,...capture})
  options.push({antialias:false,alpha:true})
  const unique=new Map(options.map(attrs=>[JSON.stringify(attrs),attrs]))
  return [...unique.values()]
}

export function createWebGL2Context(canvas,preferred={}){
  const options=contextOptions(preferred)
  let reason=''
  function capture(event){
    reason=event.statusMessage?.trim().slice(0,160)||reason
  }
  canvas.addEventListener?.('webglcontextcreationerror',capture)
  try{
    for(const [index,attrs] of options.entries()){
      let context
      try{context=canvas.getContext('webgl2',attrs)}catch{continue}
      if(context)return {
        context,antialias:!!attrs.antialias,alpha:!!attrs.alpha,
        ...(attrs.preserveDrawingBuffer?{preserveDrawingBuffer:true}:{}),degraded:index>0
      }
    }
  }finally{
    canvas.removeEventListener?.('webglcontextcreationerror',capture)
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
  return {renderer:new Renderer({canvas,...options}),degraded}
}
