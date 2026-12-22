import * as T from 'three'
import { cabin, consoleLayout } from './cockpit-frame.mjs'
import { finishes, weaponLight } from './cockpit-coating.mjs'
import { pillar, sill, consoleShell } from './cockpit-shell.mjs'
import { avionics } from './cockpit-screen.mjs'
import { glazing } from './cockpit-glass.mjs'
import { projector, tracker } from './cockpit-optic.mjs'
import { reliefMap } from './cockpit-depth.mjs'
import { ice, rose, jade, mint, gold } from './fx-shapes.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'

const { clamp,damp,smoothstep }=T.MathUtils

// Peak-normalized two-pole impulse response. Exact across arbitrary dt so
// rapid fire rises smoothly and recovers without step teleports or drift.
function pulse(decay,rise){
  const gain=(rise/(rise-decay))/(decay/rise)**(decay/(rise-decay))
  let drive=0,value=0
  return {
    reset(){drive=value=0},
    kick(amount,cap){
      if(!amount)return
      if(cap&&drive*amount>0){
        drive+=amount*Math.max(0,1-Math.abs(drive)/cap)
      }else{
        drive=cap?clamp(drive+amount,-cap,cap):drive+amount
      }
    },
    step(dt){
      if(!(dt>0))return value
      const ed=Math.exp(-decay*dt),er=Math.exp(-rise*dt)
      value=value*er+drive*gain*(ed-er)
      drive*=ed
      return value
    }
  }
}

export function helmetMotion(){
  let heave=0,surge=0,sway=0,angular=0,yaw,light=0,alarm=0
  let muzzle=0,flash=ice
  const impact=pulse(16,120),hand=pulse(18,120)
  const previous=new T.Vector3()
  const current=new T.Vector3()
  const head=new T.Vector3()
  function reset(){
    heave=surge=sway=angular=light=alarm=0
    impact.reset()
    hand.reset()
    yaw=undefined
    muzzle=0
    flash=ice
    head.set(0,0,0)
  }
  function update(p,dt,events,reduced,out){
    const step=Number.isFinite(dt)&&dt>0?dt:0
    const s=Math.sin(p.yaw), c=Math.cos(p.yaw)
    const local=current.set(p.vx*c+p.vz*s,p.vy,p.vx*s-p.vz*c)
    if(yaw===undefined){
      yaw=p.yaw
      previous.copy(local)
    }
    const rate=1/Math.max(.008,step)
    const turn=clamp(Math.sin(p.yaw-yaw)*rate,-3,3)
    angular=damp(angular,turn,12,step)
    const ax=clamp((local.x-previous.x)*rate,-175,175)
    const ay=clamp((local.y-previous.y)*rate,-230,230)
    const az=clamp((local.z-previous.z)*rate,-220,220)
    previous.copy(local)
    sway=damp(sway,-.045*ax-.072*local.x-angular*1.8,7,step)
    surge=damp(surge,.036*az+.054*local.z,9,step)
    heave=damp(heave,-.035*ay-.044*local.y,10,step)
    yaw=p.yaw
    light*=Math.exp(-step*20)
    alarm*=Math.exp(-step*5)
    let volley=0
    for(const e of events){
      if(e.type==='hit'&&e.target===p.id){
        alarm=Math.max(alarm,e.blocked?.26:1)
        impact.kick(e.blocked?.2:.72,1.35)
        if(e.blocked){
          flash=ice
          light=Math.min(1,Math.max(light,.38))
        }
      }
      if(e.id!==p.id)continue
      if(e.type==='spawn'){
        impact.reset()
        hand.reset()
        light=alarm=muzzle=0
        volley=0
        continue
      }
      switch(e.type){
        case 'land': impact.kick(.82,1.35);break
        case 'burst': case 'missile': case 'shot': case 'slash':{
          const w=e.weapon||p.weapon
          if(e.type==='burst'||e.type==='missile'){
            const bit=1<<((e.type==='burst'?12:0)+Math.min(11,Math.max(0,w|0)))
            if(volley&bit)break
            volley|=bit
          }
          flash=w===1||w===8?rose:w===3||w===7?gold:w===5||w===6?mint:w===4?ice:jade
          muzzle=e.hand===1?1:e.hand===2?-1:w===9?1:w===10?-1:w===1?(e.combo===2?-1:1):0
          const power=e.type==='burst'||w===8?1:e.type==='shot'&&(w===2||w===9||w===10)?.31:.62
          impact.kick(power,1.35)
          if(muzzle)hand.kick(power*muzzle,1)
          light=Math.min(1,Math.max(light,power))
          break
        }
      }
    }
    if(reduced){
      impact.reset()
      hand.reset()
      light=alarm=0
      head.set(0,0,0)
      if(out){
        out.head=head;out.muzzle=muzzle;out.flash=flash;out.lean=0;out.light=0;out.alarm=0
        return out
      }
      return {head,muzzle,flash,lean:0,light:0,alarm:0}
    }
    const jolt=impact.step(step)
    const shift=hand.step(step)
    head.set(clamp(sway+2*shift,-10,10),clamp(heave-3*jolt,-10,10),clamp(surge+8*jolt,-10,13))
    const lean=.00072*sway+.0033*shift
    if(out){
      out.head=head;out.muzzle=muzzle;out.flash=flash;out.lean=lean;out.light=light;out.alarm=alarm
      return out
    }
    return {head,muzzle,flash,lean,light,alarm}
  }
  return {reset,update}
}

// Compile for the display colour space. Keep the default target bound
// only synchronously, since other loading passes may share this renderer.
function onDisplay(renderer,draw){
  const target=renderer.getRenderTarget()
  const face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
  renderer.setRenderTarget(null)
  try{return draw()}finally{renderer.setRenderTarget(target,face,mip)}
}

export async function prepareDisplay(renderer,scene,camera){
  await onDisplay(renderer,()=>renderer.compileAsync(scene,camera))
  // WebGPU compileAsync already builds pipelines off-thread; skip the WebGL2-only
  // 0x0 scissor render flush so background Hangar warmup never stalls active frames.
  if(renderer?.isWebGPURenderer)return
  // compileAsync links programs, but does not upload vertex/index buffers
  // or sampler contents. A zero-area scissor submits all of those without
  // replacing a single loading-screen pixel or changing its depth.
  onDisplay(renderer,()=>{
    const clear=renderer.autoClear,enabled=renderer.getScissorTest()
    const rect=renderer.getScissor(new T.Vector4())
    try{
      renderer.autoClear=false
      renderer.setScissor(0,0,0,0)
      renderer.setScissorTest(true)
      renderer.render(scene,camera)
    }finally{
      renderer.setScissor(rect)
      renderer.setScissorTest(enabled)
      renderer.autoClear=clear
    }
  })
}

function interior(){
  const near=new T.Scene()
  const eye=new T.PerspectiveCamera(T.MathUtils.radToDeg(2*Math.atan(cabin.halfHeight/cabin.eye)),1,200,2200)
  const local=new T.Matrix3()
  const avion=avionics(),scan=tracker(),bounce=weaponLight()
  const shellGeometry=consoleShell(),scopeGeometry=projector()
  const emboss=reliefMap([shellGeometry,scopeGeometry])
  const u={
    emboss:{value:emboss}, compact:{value:false},
    port:{value:bounce.left},starboard:{value:bounce.right},
    digits:{value:avion.texture},activation:{value:scan.activation},blips:{value:scan.blips},
    flightCourse:{value:scan.flightCourse},
    worldFromView:{value:new T.Matrix3()}, panorama:{value:null}, photo:{value:false},
    outside:{value:null}, vision:{value:false}, detail:{value:2},
    resolution:{value:new T.Vector2()}, climate:{value:new T.Vector4()}, flow:{value:new T.Vector4()},
    sun:{value:new T.Vector3()}, sunLight:{value:new T.Color()}, ambient:{value:new T.Color()},
    flash:{value:new T.Vector4()},
    effects:{value:new T.Vector4()}, arms:{value:new T.Vector2()}
  }
  const paint=finishes(u)
  const edge=new T.Mesh(pillar(),paint), opposite=edge.clone()
  const panel=new T.Group()
  const shell=new T.Mesh(shellGeometry,paint)
  const base=new T.Mesh(sill(),paint)
  const scope=new T.Mesh(scopeGeometry,paint)
  const glass=glazing(u)
  panel.add(shell,scope)
  near.add(base,edge,opposite,panel,glass.visor,glass.rain)
  const legs=[edge,opposite]
  const sunset=new T.Color(0xffa15a),blue=new T.Color(0x83bcf9)
  const movement=helmetMotion()
  const motionFrame={head:null,muzzle:0,flash:ice,lean:0,light:0,alarm:0}
  const viewAngles=new T.Euler(0,0,0,'YXZ')
  let q=2, width, height, touch
  function resize(aspect,w,h,touchControls){
    eye.aspect=aspect
    eye.updateProjectionMatrix()
    const extent=aspect*cabin.halfHeight
    const side=clamp(aspect/1.48,.35,1)
    width=w
    height=h
    touch=touchControls
    const keys=touch&&document.querySelector('.pilot-weapons')
    const dock=keys?keys.getBoundingClientRect():null
    const layout=consoleLayout(width,height,dock)
    u.compact.value=layout.compact
    panel.scale.setScalar(layout.scale)
    panel.position.y=layout.y
    for(let i=0;i<2;i++){
      const sign=i?-1:1
      legs[i].scale.set(side*sign,1,side)
      legs[i].position.x=sign*(cabin.halfWidth*side-extent-(1-side)*16)
    }
  }
  function setQuality(level){
    q=level
    u.detail.value=q
    glass.setQuality(q)
  }
  function update(world,t,dt,camera,w,p,events,reduced,fresh,rig,state,timed){
    if(fresh)movement.reset()
    const f=movement.update(p,dt,events,reduced,motionFrame)
    const touchControls=document.documentElement.classList.contains('pilot-touch')
    if(fresh||camera.aspect!==eye.aspect||innerHeight!==height||innerWidth!==width||touch!==touchControls){
      resize(camera.aspect,innerWidth,innerHeight,touchControls)
    }
    eye.position.copy(f.head)
    eye.position.z+=cabin.eye
    eye.rotation.z=f.lean
    u.worldFromView.value.setFromMatrix4(camera.matrixWorld)
    local.copy(u.worldFromView.value).transpose()
    if(w?.sun)u.sun.value.copy(w.sun).applyMatrix3(local)
    const dusk=smoothstep(w.night,.08,.67), dark=smoothstep(w.night,.72,1)
    u.sunLight.value.setHex(0xffeccf).lerp(sunset,dusk).lerp(blue,dark)
      .multiplyScalar((2.87-1.04*dusk-1.59*dark)*(1-.87*w.cloud)+w.lightning*.91)
    u.ambient.value.setHex(0xe1efff).lerp(sunset,dusk*.45).lerp(blue,dark)
      .multiplyScalar(1.07-.32*w.cloud-.27*dusk-.61*dark+w.lightning*.65)
    const health=p.hp/p.maxHp, drive=Math.min(1,Math.hypot(p.vx,p.vy,p.vz)/66)
    const emergency=health<.24?1-smoothstep(health,.07,.24):0
    u.flash.value.set(f.flash[0],f.flash[1],f.flash[2],f.muzzle)
    u.effects.value.set(f.light,Math.max(emergency,f.alarm),drive,
      reduced?0:emergency*(1+Math.sin(7*t)))
    const shieldMask=(p.guard||0)|(p.passiveShield||0)
    u.arms.value.set(+(!!(shieldMask&1)),+(!!(shieldMask&2)))
    u.climate.value.set(w.rain,w.cloud,w.night,w.lightning)
    const wind=w.windX*camera.matrixWorld.elements[0]+w.windZ*camera.matrixWorld.elements[2]
    // Residual water remains at the seal briefly after a downpour ends.
    const wet=smoothstep(w.wet??0,.74,.95)
    u.flow.value.set(reduced?0:t,wind*.009,-.186+drive*.365,wet)
    const panorama=world.environment
    const photo=!!panorama?.isTexture&&!panorama.isCubeTexture&&!panorama.isRenderTargetTexture
    u.photo.value=photo
    u.panorama.value=photo?panorama:null
    glass.rain.visible=w.rain>.005||wet>.01&&q>0
    viewAngles.setFromQuaternion(camera.quaternion,'YXZ')
    bounce.update(camera,world.userData.armamentLights,reduced)
    const locked=scan.update(p,state,events,dt,reduced,fresh,rig,timed)
    if(!u.compact.value)avion.update(p,viewAngles,fresh,locked)
  }
  async function prepare(renderer){
    eye.position.z=cabin.eye
    resize(cabin.halfWidth/cabin.halfHeight,cabin.halfWidth*2,cabin.halfHeight*2,false)
    renderer.getDrawingBufferSize(u.resolution.value)
    const visor=glass.visor.visible,rain=glass.rain.visible
    glass.visor.visible=glass.rain.visible=true
    try{
      near.traverse(o=>{if(o?.geometry)upgradeGeometryForWebGPU(o.geometry)})
      await prepareDisplay(renderer,near,eye)
    }finally{
      glass.visor.visible=visor
      glass.rain.visible=rain
    }
  }
  function render(renderer,worldTexture){
    renderer.getDrawingBufferSize(u.resolution.value)
    u.outside.value=worldTexture||null
    u.vision.value=!!worldTexture
    const clear=renderer.autoClear
    try{
      renderer.autoClear=false
      renderer.clearDepth()
      renderer.render(near,eye)
    }finally{
      u.outside.value=null
      renderer.autoClear=clear
    }
  }
  function dispose(){
    glass.dispose()
    avion.dispose()
    for(const mesh of [base,edge,shell,scope])mesh.geometry.dispose()
    paint.dispose()
    emboss.dispose()
  }
  return {setQuality,prepare,update,render,dispose}
}

// A short independent frustum keeps fasteners from z-fighting. Drawing after
// world optics prevents reflections from capturing the observer's own cabin.
export function cockpit(scene){
  let active=false, pod, quality=2
  function load(){
    if(!pod){
      pod=interior()
      pod.setQuality(quality)
    }
    return pod
  }
  function update(enabled,t,dt,camera,weather,me,events,reduced=false,rig=0,state,timed=false){
    if(!enabled||!me?.hp){active=false;return}
    load().update(scene,t,dt,camera,weather,me,events,reduced,!active,rig,state,timed)
    active=true
  }
  return {
    update,
    async prepare(renderer){await load().prepare(renderer)},
    setQuality(q){quality=q;pod?.setQuality(q)},
    render(renderer,worldTexture){if(active)pod.render(renderer,worldTexture)},
    dispose(){active=false;pod?.dispose();pod=undefined}
  }
}
