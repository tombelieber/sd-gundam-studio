import * as T from 'three'
import { spectrum } from '../stage/spectrum.js'
import { confirmedRibbon } from './shot-ribbon.mjs'
import { swipeRibbon } from './saber-sweep.mjs'
import { arsenal } from './arsenal.mjs'
import { launch, hardpoints } from './fx-weapons.mjs'
import { edgeOptics } from './armament-optics-trim.mjs'
import { rigOptics } from './armament-optics-rig.mjs'
import { coatLights } from './armament-optics-coat.mjs'
import { lightRig } from './armament-optics-material.mjs'
import { railOptics } from './armament-optics-pulse.mjs'

// The authored 8.215-unit silhouette is 3.22 units in the harbour. Preserve
// Studio's light radii, colour profiles, per-side seeds and exposure order.
// Timing is relative to a server release. No local FX can award a hit.
const unit=.392
const cap=10 // eight outgoing carriers plus two newly drawn swords
const V=()=>new T.Vector3()
const vector=()=>new T.Vector4(0,0,0,0)
// Track a live nozzle until the shutter closes. Recoil must move the hot
// origin, but the cooling tail and the server's contact stay in world space.
const hold=[0,0,.122,0,.309,.189,.407,.284,.293,.125,.154]
const SIDES=['R','L']
const uniforms=()=>({
  lightCount:{value:0},opticalCover:{value:0},strength:{value:0},scale:{value:unit},
  pulseLight:{value:[vector(),vector()]},
  lightPoint:{value:Array.from({length:cap},vector)},
  lightColor:{value:Array.from({length:cap},vector)}
})

export function armamentOptics(scene,getPilot){
  const rig=lightRig(scene),trails=rigOptics(scene),edges=edgeOptics(scene)
  const bladeTrack=swipeRibbon(T,scene)
  const guardPoint=V(),endPoint=V(),liveAnchor=V(),bladeBase=V(),bladeTip=V()
  const data=scene.userData.armamentLights=uniforms()
  const color=spectrum(rig.group,data)
  const rails=data.pulseLight.value.map((point,i)=>railOptics(scene,i,point))
  const sockets=Array.from({length:hardpoints.length},()=>({point:V(),serial:-1,retracted:-1,clock:0}))
  const dir=V(),target=V()
  let ports=0,count=0,rays=0,camera,reduced,inside,scale=unit
  // Reserve all materials before the renderer's compile pass. Even a
  // delayed network snapshot cannot allocate tiles during the firefight.
  dir.set(0,0,1)
  for(let i=0;i<cap;i++)color.emit('mint',target,dir,-.43,.27)
  color.clear()
  rig.connect()
  const columns=rig.group.children.filter(o=>o.name==='Colour ribbon')
  const ink=rig.group.getObjectByName('Light filaments')

  function clear(){
    bladeTrack.clear()
    trails.reset()
    clearLights()
  }
  function clearLights(){
    while(rays)columns[cap-rays--].visible=false
    color.clear()
    trails.clear()
    edges.clear()
    for(const rail of rails)rail.clear()
    count=ports=0
  }
  function begin(view,cockpit,quiet){
    clearLights()
    camera=view
    reduced=quiet
    inside=cockpit
    scale=unit*(cockpit?.58:1)
    data.strength.value=(cockpit?.49:.62)*(quiet?.54:1)
    data.scale.value=scale
    rig.gain.value=(cockpit?1.13:1.42)*(quiet?.64:1)
  }
  function emit(kind,origin,end,t,hold,seed,size){
    const length=dir.subVectors(end,origin).length()
    if(count+rays>=cap||length<.018||t<-.43||t>hold+.54)return
    dir.multiplyScalar(1/length)
    color.emit(kind,origin,dir,t,hold,seed,size*scale,length)
    const band=columns[count++]
    if(!band.visible)return
    const u=band.material.uniforms
    // Looking along the axis projects a wide fan onto the reticle. Narrow
    // that projection in first person without moving the hot endpoints.
    u.aperture.value=inside?(kind==='veil'?.32:kind==='mint'?1.19:kind==='jade'?1.22:1):1
    if(kind==='rose')return
    // Straight fire is instantaneous. Preserve the departure at the barrel
    // but bind its far end to the real contact through the entire exposure.
    u.span.value.x=u.origin.value.distanceTo(end)
    u.span.value.y=Math.min(1.86,u.span.value.y)
    if(t<hold)u.light.value.z=Math.max(.82,u.light.value.z)
  }

  function remote(e,t,index,start,prime,sourceTime){
    const row=(index-5)>>1,side=index%2?-1:1
    const delay=.035*row
    const flight=arsenal[6].flight
    const hold=.294+.013*row
    const progress=T.MathUtils.clamp((t-delay)/(flight-delay),0,1)
    const source=sourceTime==null?.061+progress*(hold-.061):sourceTime-2.957-delay
    const clock=prime?t/arsenal[6].windup*.19-delay:t<delay?t-delay:
      T.MathUtils.clamp(source,.061,hold)+Math.max(0,t-flight)*1.93
    // These eight independent apertures are timed projectiles. A line to
    // the end of the shot would visually confirm damage before interception.
    target.lerpVectors(start,e.to,progress)
    if(!progress)target.copy(start).add(e.forward)
    emit('jade',start,target,clock,hold,row+side*4,.851)
  }

  function discharge(e,t,index,start,prime,sourceTime){
    // Sample by the same absolute second as the moving part. A server
    // contact can occur during a brief pose freeze. Show the leading edge
    // immediately then let the two clocks meet on the next bright frame.
    const phase=(onset,lead,rate,head)=>{
      if(prime)return t/arsenal[e.weapon].windup*lead
      return sourceTime==null?t*rate+head:Math.max(.061,sourceTime-onset)
    }
    const full=e.weapon===4
    if(index===2||index===3){
      const clock=phase(2.423,.181,full?3.35:3.81,0)
      rails[index-2].paint(camera,start,target,clock,scale,rig.gain.value,reduced)
    }else if(index===4){
      const clock=phase(2.429,.32,full?3.61:3.11,full?-.006:.014)
      emit('ruby',start,target,clock,full?1.122:.865,2.87,full?1.38:.95)
    }else if(e.weapon===5){
      if(e.scoped){
        // Instant 0ms full-length Studio 3D volumetric `veil` plasma beam:
        // start clock at 0.115 (past the 0..0.111 travel ramp & blinding ball peak)
        // and scale gently by sniper zoom FOV so 2x-16x stays razor-sharp with zero flashbang glare.
        const fovScale=inside?Math.max(.26,Math.min(1,((camera?.fov||26)/26))):1
        const clock=t*1.12+.115
        emit('veil',start,target,clock,.52,3.72,.82*fovScale)
        return clock
      }
      const clock=phase(6.018,.29,1.74,.041)
      emit('veil',start,target,clock,.353,3.72,.93)
      return clock
    }else{
      const second=e.weapon===2&&index===1
      const clock=phase(full?2.387:second?2.625:1.176,.19,full?3.61:2.03,.031)
      emit('mint',start,target,clock,full?1.073:second?.329:.27,index?.31:3.72,full?1.42:1.09)
    }
  }

  // A hot beam follows recoil only up to its contact plane. During a boost
  // the muzzle can overtake that point within the exposure. Collapse the
  // remaining ribbon there once, so a later turn cannot relight it.
  function followBeam(point,live,e){
    if(point.equals(e.to))return
    point.copy(dir.subVectors(e.to,live).dot(e.forward)>0?live:e.to)
  }

  function paint(e,t,p,getAnchor){
    const prime=e.type==='prime'
    if(!e.self||e.weapon===3)return false
    const pilot=getPilot?.(e.id)
    if(pilot&&!pilot.byName['ZGMF-X20A'])return false
    // The exterior uses the Studio trail. The cockpit has a separate
    // wrist path, so its two blades trace their own edges instead.
    if(e.weapon===1)return e.type==='slash'&&(inside||!!pilot)
    if(!prime&&e.type!=='shot'&&e.type!=='burst'&&e.type!=='missile')return false
    if(prime){
      const windup=arsenal[e.weapon]?.windup
      if(!windup||t>=windup||!p?.hp||p.guard||p.stow||p.weapon!==e.weapon)return true
      t-=windup
      launch(e,p,getAnchor)
    }else if(t>(e.scoped?.74:e.weapon===6?.66:.47))return true
    const cue=pilot?.mesh.userData.cue
    const sourceTime=cue?.weapon===e.weapon&&Math.abs(cue.elapsed-t)<.085?cue.time:null
    // Newest first in the effects queue. Prevent an older charge or a
    // retried snapshot from lighting the same physical socket a second time.
    for(let i=e.first+e.rank;i<e.limit;i+=e.division){
      if(e.confirmation&&i<2&&!e.scoped){
        if(count+rays<cap){
          const live=t<hold[e.weapon]&&p?.hp&&!p.stow&&p.weapon===e.weapon
          const at=live&&getAnchor?.(e.id,hardpoints[i],liveAnchor)
          if(at)followBeam(e.ports[i],at,e)
          confirmedRibbon(columns[cap-++rays],e.ports[i],e.to,t,i,scale,inside)
        }
        continue
      }
      if(ports&(1<<i))continue
      ports|=1<<i
      const socket=sockets[i]
      const fresh=prime||socket.serial!==e.seed||t<=.012
      if(fresh){
        socket.retracted=-1
        socket.clock=0
        socket.point.copy(e.ports[i])
        socket.serial=e.seed
      }
      // The guard takes away both sockets. Let the released ribbon cool
      // from the last visible muzzle, even if the camera changes mid-shot.
      if(e.weapon===5&&!e.scoped&&!prime&&!e.preview&&(socket.retracted>=0||p?.guard||pilot?.mesh.userData.gear?.shield>0)){
        if(socket.retracted<0)socket.retracted=t
        if(count+rays<cap){
          // The pose can hold at the muzzle flash. Cool from the last
          // displayed phase and never light a spent beam again.
          const clock=Math.max(.353,socket.clock)+(t-socket.retracted)*1.74
          const band=columns[cap-rays-1]
          confirmedRibbon(band,socket.point,e.to,t,i,scale,inside,clock)
          if(band.visible)rays++
        }
        continue
      }
      if(!fresh&&t<hold[e.weapon]&&p?.hp&&!p.stow&&p.weapon===e.weapon&&!e.scoped){
        const live=getAnchor?.(e.id,hardpoints[i],liveAnchor)
        if(live){
          if(i<5&&!e.preview)followBeam(socket.point,live,e)
          else socket.point.copy(live)
        }
      }
      const start=socket.point
      if(e.preview&&!prime&&!e.scoped){
        // Zero-length Studio discharge. The muzzle can light its own
        // armour, but only a room event may supply a ribbon endpoint.
        const age=Math.max(.061,t*2.03+.031)
        if(count+rays<cap&&age<.8){
          color.emit('mint',start,e.forward,age,i?.329:.27,i?.31:3.72,1.09*scale,0)
          count++
        }
        continue
      }
      if(i>=5)remote(e,t,i,start,prime,sourceTime)
      else{
        if(prime)target.copy(start).add(e.forward)
        else target.copy(e.to)
        const clock=discharge(e,t,i,start,prime,sourceTime)
        if(e.weapon===5)socket.clock=clock
      }
    }
    return true
  }

  function finish(me,t,getAnchor){
    const pilot=getPilot?.(me.id)
    if(pilot&&!pilot.byName['ZGMF-X20A'])return
    coatLights(pilot?.mat,data)
    trails.draw(pilot,t,reduced,inside||!me.hp,me.target>=0,camera.aspect)
    if(!inside&&me.hp>0&&pilot?.mesh.visible&&pilot.byName['ZGMF-X20A']){
      const quiet=reduced||pilot.mesh.geometry===pilot.asset.lod[1]
      edges.draw(camera,pilot,me,t,scale,quiet)
    }
    const blades=me.hp>0&&me.weapon===1&&!me.guard&&!me.stow
    if(!inside||!blades||reduced)bladeTrack.clear()
    if(blades){
      const cue=pilot?.mesh.userData.cue
      for(let s=0;s<2;++s){
        const side=SIDES[s]
        const base=getAnchor?.(me.id,s?'bladeL':'bladeR',bladeBase)
        const tip=getAnchor?.(me.id,s?'tipL':'tipR',bladeTip)
        if(inside&&!reduced){
          const hand=side==='L'?1:0
          const active=cue?.weapon===1&&(cue.key==='finish'||(cue.key==='back')===(side==='L'))
          if(base&&tip){
            guardPoint.copy(base).applyMatrix4(camera.matrixWorldInverse)
            endPoint.copy(tip).applyMatrix4(camera.matrixWorldInverse)
            bladeTrack.tick(hand,guardPoint,endPoint,t,active&&cue.elapsed>=0?cue.weight:0)
          }else bladeTrack.tick(hand,guardPoint,endPoint,t,0,true)
        }
        if(base&&tip&&base.distanceToSquared(tip)>.06)emit('rose',base,tip,.25+t,1.25+t,side==='R'?.6:-.6,1.09)
      }
    }
    color.flush()
    if(reduced)ink.visible=false
  }

  function dispose(){
    for(const rail of rails)rail.dispose()
    bladeTrack.dispose()
    trails.dispose()
    edges.dispose()
    rig.dispose()
    if(scene.userData.armamentLights===data)delete scene.userData.armamentLights
  }
  return {clear,begin,paint,finish,dispose}
}
