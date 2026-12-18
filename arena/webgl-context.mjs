import * as T from 'three'

const options=[
  {antialias:true,alpha:false,powerPreference:'high-performance'},
  {antialias:false,alpha:false,powerPreference:'high-performance'},
  {antialias:false,alpha:false,powerPreference:'default'},
  {antialias:false,alpha:true}
]

export function createWebGL2Context(canvas){
  let reason=''
  function capture(event){
    reason=event.statusMessage?.trim().slice(0,160)||reason
  }
  canvas.addEventListener?.('webglcontextcreationerror',capture)
  try{
    for(const [index,attrs] of options.entries()){
      let context
      try{context=canvas.getContext('webgl2',attrs)}catch{continue}
      if(context)return {context,antialias:!!attrs.antialias,alpha:!!attrs.alpha,degraded:index>0}
    }
  }finally{
    canvas.removeEventListener?.('webglcontextcreationerror',capture)
  }
  let webgl1=false
  try{webgl1=!!canvas.getContext('webgl')}catch{}
  throw Object.assign(new Error('WebGL 2 is unavailable'),{code:'WEBGL2_UNAVAILABLE',reason,webgl1})
}

export function createRenderer(canvas,Renderer=T.WebGLRenderer){
  const {context,antialias,alpha,degraded}=createWebGL2Context(canvas)
  return {renderer:new Renderer({canvas,context,antialias,alpha}),degraded}
}
