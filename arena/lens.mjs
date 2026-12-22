import * as T from 'three'
import {horizon} from './lens-horizon.mjs'
import {velocityBlur} from './lens-velocity.mjs'
import {contactShade} from './lens-contact.mjs'
import {isWebGPURenderer} from './renderer-backend.mjs'
import {lensTSL} from './lens-tsl.mjs'

// Keep the city, lamps and thruster cores in linear light until the last pass.
// The HUD uses a separate canvas and stays crisp at every render resolution.
const vertexShader=`
  varying vec2 uvScreen;
  void main(){
    uvScreen=position.xy*.5+.5;
    gl_Position=vec4(position.xy,0.,1.);
  }
`
const shade=`
  varying vec2 uvScreen;
  uniform vec2 tanHalfFov;
  ${horizon}
  ${contactShade}
  void main(){
    float visibility=contactShade(depthMap,uvScreen,pixel,clipZ,tanHalfFov);
    gl_FragColor=vec4(sunlightAt(uvScreen),visibility);
  }
`
const bright=`
  varying vec2 uvScreen;
  uniform sampler2D world;
  uniform vec2 pixel,uvScale,uvMax;
  vec3 highlight(vec2 delta){
    vec2 p=clamp(uvScreen*uvScale+pixel*delta,vec2(0.),uvMax);
    vec3 c=clamp(texture2D(world,p).rgb,0.,18.);
    float top=max(c.r,max(c.g,c.b));
    float knee=smoothstep(.69,1.89,top);
    return c*knee*max(.0,1.-.68/max(.001,top));
  }
  void main(){
    gl_FragColor=.25*vec4(highlight(vec2(-1.,-1.))+highlight(vec2(1.,-1.))
      +highlight(vec2(-1.,1.))+highlight(vec2(1.,1.)),4.);
  }
`
const soft=`
  uniform sampler2D inputImage;
  uniform vec2 stride;
  varying vec2 uvScreen;
  void main(){
    vec3 c=texture2D(inputImage,uvScreen).rgb*.227027;
    vec2 a=stride*1.384615,b=stride*3.230769;
    c+=.316216*(texture2D(inputImage,uvScreen-a).rgb+texture2D(inputImage,uvScreen+a).rgb);
    c+=.070270*(texture2D(inputImage,uvScreen-b).rgb+texture2D(inputImage,uvScreen+b).rgb);
    gl_FragColor=vec4(c,1.);
  }
`
const finish=`
  varying vec2 uvScreen;
  uniform sampler2D world,nearGlow,farGlow,depthMap,shadeMap;
  uniform bool withShade,withBloom,distantAA;
  uniform vec3 momentum;
  ${velocityBlur}
  uniform vec2 pixel,uvScale,uvMax,shadeUvScale,shadeUvMax;
  uniform float focus,night;
  uniform vec2 clipZ;
  float eyeDepth(vec2 p){
    return clipZ.x*clipZ.y/(clipZ.y-texture2D(depthMap,clamp(p,vec2(0.),uvMax)).r*(clipZ.y-clipZ.x));
  }
  // MSAA resolves polygon outlines. Procedural windows and reflections
  // are shaded only once per pixel, so soften their subpixel glints before
  // the motion pass. Luminance weights limit spill from very bright panes.
  vec3 distantGlass(vec2 p,vec3 c) {
    float amount=smoothstep(18.,30.,eyeDepth(p));
    if(amount==0.)return c;
    vec2 dx=vec2(pixel.x,0.),dy=vec2(0.,pixel.y);
    vec3 w=texture2D(world,clamp(p-dx,vec2(0.),uvMax)).rgb,e=texture2D(world,clamp(p+dx,vec2(0.),uvMax)).rgb;
    vec3 n=texture2D(world,clamp(p-dy,vec2(0.),uvMax)).rgb,s=texture2D(world,clamp(p+dy,vec2(0.),uvMax)).rgb;
    const vec3 Y=vec3(.2126,.7152,.0722);
    float y=max(0.,dot(c,Y));
    vec4 l=max(vec4(0.),vec4(dot(w,Y),dot(e,Y),dot(n,Y),dot(s,Y)));
    vec4 gain=(.055+y)/(.055+.46*y+.54*l);
    return c+.074*amount*((w-c)*gain.x+(e-c)*gain.y+(n-c)*gain.z+(s-c)*gain.w);
  }
  vec3 portrait(vec3 color,vec2 p){
    float spread=smoothstep(focus+4.,focus+48.,eyeDepth(p));
    if(spread<.01)return color;
    vec3 total=color;
    float sum=1.;
    vec2 d=vec2(0.,1.);
    for(int i=0;i<16;i++){
      d=mat2(-.7374,.67549,-.67549,-.7374)*d;
      vec2 offset=d*(.00148*sqrt(float(i)+.5));
      offset.x*=pixel.x/pixel.y;
      vec2 at=clamp(p+spread*offset*uvScale,vec2(0.),uvMax);
      // Reject foreground silhouettes. Otherwise fine antennae would double.
      float pass=step(focus+4.,eyeDepth(at));
      total+=texture2D(world,at).rgb*pass;
      sum+=pass;
    }
    return mix(color,total/sum,spread);
  }
  void main(){
    vec2 p=clamp(uvScreen*uvScale,vec2(0.),uvMax);
    vec3 c=texture2D(world,p).rgb;
    if(focus>0.)c=portrait(c,p);
    else if(distantAA)c=distantGlass(p,c);
    if(momentum.z>.001)c=refineVelocity(world,p,vec2(pixel.y/pixel.x,1.),momentum.xy*uvScale,momentum.z,c);
    if(withShade){
      vec4 indirect=texture2D(shadeMap,clamp(uvScreen*shadeUvScale,vec2(0.),shadeUvMax));
      float visibility=mix(1.,indirect.a,.86);
      c=c*visibility+indirect.rgb;
    }
    if(withBloom){
      vec3 bloom=texture2D(nearGlow,uvScreen).rgb*.166+texture2D(farGlow,uvScreen).rgb*.216;
      c+=bloom*(1.+.26*night);
    }
    float l=dot(c,vec3(.2126,.7152,.0722));
    vec2 radius=p-.5;
    c=mix(vec3(l),c,1.065);
    c*=mix(vec3(.945,1.,1.051),vec3(1.027,1.012,.982),smoothstep(.04,.88,l));
    c*=1.028-.255*smoothstep(.045,.49,dot(radius,radius));
    gl_FragColor=vec4(max(vec3(0.),c),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Keep the dark sky gradient continuous on 8-bit displays.
    gl_FragColor.rgb+=(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5)/255.;
  }
`

export function lens(renderer,options=null){
  if(isWebGPURenderer(renderer))return lensTSL(renderer,options)
  const keepHdrOnDrop=!!options?.keepHdrOnDrop
  const coarseMobile=!!options?.coarseMobile
  if(!renderer.extensions.has('EXT_color_buffer_float'))return {
    resize(){},render(scene,camera,focus,weather,foreground){renderer.render(scene,camera);foreground?.(renderer,camera)}
  }
  const triangle=new T.BufferGeometry()
  triangle.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3))
  const quad=new T.Mesh(triangle,null)
  quad.frustumCulled=false
  const ortho=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const pixel=new T.Vector2(),stride=new T.Vector2()
  const uvScale=new T.Vector2(1,1),uvMax=new T.Vector2(1,1)
  const shadeUvScale=new T.Vector2(1,1),shadeUvMax=new T.Vector2(1,1)
  const maps={pixel,stride,uvScale,uvMax,shadeUvScale,shadeUvMax,inputImage:null,world:null,nearGlow:null,farGlow:null,depthMap:null,
    focus:0,night:0,clipZ:new T.Vector2(),tanHalfFov:new T.Vector2(),
    momentum:new T.Vector3(),withShade:false,withBloom:true,distantAA:false,shadeMap:null,sunUv:new T.Vector2(),sunlight:0,tint:new T.Color()}
  const uniforms=Object.fromEntries(Object.entries(maps).map(([k,value])=>[k,{value}]))
  function material(fragmentShader){
    return new T.ShaderMaterial({uniforms,depthWrite:false,depthTest:false,vertexShader,fragmentShader})
  }
  const threshold=material(bright),scatter=material(soft),compose=material(finish)
  const shadowing=material(shade),sunScreen=new T.Vector3()
  const amber=new T.Color(1,.464,.181)
  let level=-1,hdrActive=false,renderScale=1,full,light,pass,wide,widePass,shadeTarget
  function applyScale(){
    if(!full)return
    const sw=Math.max(1,Math.round(full.width*renderScale))
    const sh=Math.max(1,Math.round(full.height*renderScale))
    const scaled=sw<full.width||sh<full.height
    full.viewport?.set?.(0,0,sw,sh)
    full.scissor?.set?.(0,0,sw,sh)
    if('scissorTest' in full)full.scissorTest=scaled
    uvScale.set(sw/full.width,sh/full.height)
    uvMax.set(scaled?(sw-.5)/full.width:1,scaled?(sh-.5)/full.height:1)
    if(shadeTarget){
      const shw=Math.max(1,Math.ceil(sw/2))
      const shh=Math.max(1,Math.ceil(sh/2))
      const shScaled=shw<shadeTarget.width||shh<shadeTarget.height
      shadeTarget.viewport?.set?.(0,0,shw,shh)
      shadeTarget.scissor?.set?.(0,0,shw,shh)
      if('scissorTest' in shadeTarget)shadeTarget.scissorTest=shScaled
      shadeUvScale.set(shw/shadeTarget.width,shh/shadeTarget.height)
      shadeUvMax.set(shScaled?(shw-.5)/shadeTarget.width:1,shScaled?(shh-.5)/shadeTarget.height:1)
    }else{
      shadeUvScale.set(1,1)
      shadeUvMax.set(1,1)
    }
  }
  function setRenderScale(nextScale){
    const clamped=Math.max(.65,Math.min(1,Number.isFinite(nextScale)?nextScale:1))
    if(Math.abs(clamped-renderScale)<.005)return
    renderScale=clamped
    applyScale()
  }
  function resize(q){
    const w=renderer.domElement.width,h=renderer.domElement.height
    const useHdr=q>0||(keepHdrOnDrop&&hdrActive)
    // Downscale the retained HDR target on q===0 so we avoid mid-flight shader
    // recompilation while cutting HalfFloat fillrate overhead cleanly.
    const tw=q===0?Math.max(1,Math.ceil(w*.75)):w
    const th=q===0?Math.max(1,Math.ceil(h*.75)):h
    if(level===q&&(!useHdr||(full&&full.width===tw&&full.height===th)))return
    for(const target of [full,light,pass,wide,widePass,shadeTarget])target?.dispose()
    full=light=pass=wide=widePass=shadeTarget=null
    level=q
    if(!useHdr)return
    hdrActive=true
    pixel.set(1/tw,1/th)
    full=new T.WebGLRenderTarget(tw,th,{
      depthTexture:new T.DepthTexture(tw,th,T.UnsignedIntType),
      type:T.HalfFloatType,samples:q===2?4:0
    })
    uniforms.world.value=full.texture
    uniforms.depthMap.value=full.depthTexture
    if(q===0){
      uniforms.nearGlow.value=full.texture
      uniforms.farGlow.value=full.texture
      uniforms.shadeMap.value=null
      applyScale()
      return
    }
    const target=k=>new T.WebGLRenderTarget(Math.ceil(w/k),Math.ceil(h/k),{
      depthBuffer:false,type:T.HalfFloatType
    })
    const mobileSingleBand=coarseMobile&&q===1
    light=target(4);pass=target(4)
    wide=mobileSingleBand?null:target(8);widePass=mobileSingleBand?null:target(8)
    shadeTarget=q===2?new T.WebGLRenderTarget(Math.ceil(w/2),Math.ceil(h/2),{depthBuffer:false}):null
    uniforms.shadeMap.value=shadeTarget?.texture??null
    uniforms.nearGlow.value=light.texture
    uniforms.farGlow.value=wide?wide.texture:light.texture
    applyScale()
  }
  function draw(target,mat){
    quad.material=mat
    renderer.setRenderTarget(target)
    renderer.render(quad,ortho)
  }
  function soften(input,scratch,output,distance){
    uniforms.inputImage.value=input.texture
    stride.set(distance/output.width,0)
    draw(scratch,scatter)
    uniforms.inputImage.value=scratch.texture
    stride.set(0,distance/output.height)
    draw(output,scatter)
  }
  function render(scene,camera,focus,weather,foreground,motion,high=false){
    if(!full){
      renderer.render(scene,camera)
      foreground?.(renderer,camera)
      return
    }
    const useBloom=level>0&&!!light
    uniforms.distantAA.value=level===2&&high&&!foreground&&!focus
    uniforms.focus.value=level>0?focus:0
    if(level>0)uniforms.momentum.value.copy(motion)
    else uniforms.momentum.value.set(0,0,0)
    uniforms.clipZ.value.set(camera.near,camera.far)
    uniforms.night.value=weather.night
    renderer.setRenderTarget(full)
    renderer.render(scene,camera)
    foreground?.(renderer,camera)
    uniforms.withShade.value=level===2
    uniforms.withBloom.value=useBloom
    if(level===2){
      // The foreground clears depth for cockpit hands. In that view
      // sample contact only, never project the sun through a building.
      const lens=camera.projectionMatrix.elements
      uniforms.tanHalfFov.value.set(1/lens[0],1/lens[5])
      const hasSun=!!weather?.sun
      if(hasSun)sunScreen.copy(weather.sun).transformDirection(camera.matrixWorldInverse)
      const visible=hasSun&&!focus&&!foreground&&sunScreen.z<-.05
      uniforms.sunlight.value=visible?(1-weather.cloud)*(.97-.92*weather.night**6):0
      if(visible){
        sunScreen.applyMatrix4(camera.projectionMatrix)
        uniforms.sunUv.value.set(.5+.5*sunScreen.x,.5+.5*sunScreen.y)
        uniforms.tint.value.setRGB(1,.94,.86).lerp(amber,Math.min(1,weather.night*1.28))
      }
      draw(shadeTarget,shadowing)
    }
    if(useBloom){
      draw(light,threshold)
      soften(light,pass,light,.8)
      if(wide&&widePass)soften(light,widePass,wide,1.86)
    }
    draw(null,compose)
  }
  function recover(){
    for(const target of [full,light,pass,wide,widePass,shadeTarget])target?.dispose()
    full=light=pass=wide=widePass=shadeTarget=null
    level=-1
    hdrActive=false
    renderScale=1
  }
  return {resize,setRenderScale,render,recover,get frameBuffer(){return full??null},get colorMap(){return full?full.texture:null},get renderScale(){return renderScale}}
}
