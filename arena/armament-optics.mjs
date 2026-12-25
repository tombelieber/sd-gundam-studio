import * as T from 'three'
import { spectrum } from '../stage/spectrum.js'
import { confirmedRibbon } from './shot-ribbon.mjs'
import { swipeRibbon } from './saber-sweep.mjs'
import { arsenal } from './arsenal.mjs'
import { launch, hardpoints } from './fx-weapons.mjs'
import { edgeOptics } from './armament-optics-trim.mjs'
import { rigOptics, wingPool } from './armament-optics-rig.mjs'
import { coatLights } from './armament-optics-coat.mjs'
import { lightRig } from './armament-optics-material.mjs'
import { railOptics } from './armament-optics-pulse.mjs'
import { setRigCombatState } from './weapon-blend.mjs'
import { obstruction } from './map.mjs'
import { resolveRigJoints } from './unit-rig-adapter.mjs'
import { createBounceLightCluster } from './survey-light.mjs'

// The authored 8.215-unit silhouette is 3.22 units in the harbour. Preserve
// Studio's light radii, colour profiles, per-side seeds and exposure order.
// Timing is relative to a server release. No local FX can award a hit.
const unit=.392
const cap=10 // eight outgoing carriers plus two newly drawn swords
const remoteCap=16 // bounded Studio volumetric pool for concurrent remote pilots
const wingCap=16 // dedicated Studio volumetric jade ribbons for Full Burst + 8x DRAGOON beams
const REMOTE_PILOT_CAP=6
let combat2StateRef=null
let combat2EventsRef=null
export function setCombat2Frame(state,events=null){
  combat2StateRef=state||null
  combat2EventsRef=Array.isArray(events)?events:null
  setRigCombatState(combat2StateRef)
}
// Zero fake geometry: all DRAGOON podFire beams & projectile tracers use
// Studio's real HDR volumetric shaders (wingRig jade ribbons), supporting BOTH
// locked targets AND manual free-aim (ev.target === -1) from real 3D pod muzzles.
function createPodBeamFeed(){
  const MAX_FEED=24
  const podBeams=[]
  let lastSimTime=-Infinity
  function reset(){
    podBeams.length=0
    lastSimTime=-Infinity
  }
  const p0=V(),p1=V(),anchorTmp=V(),eyeTmp=V(),farTmp=V()
  function aimPointFor(owner,state,out){
    const yaw=owner.yaw||0,pitch=owner.pitch||0
    const cp=Math.cos(pitch)
    const reach=arsenal[6]?.range||64
    eyeTmp.set(owner.x,owner.y+1.6,owner.z)
    out.set(
      eyeTmp.x+Math.sin(yaw)*cp*reach,
      eyeTmp.y+Math.sin(pitch)*reach,
      eyeTmp.z-Math.cos(yaw)*cp*reach
    )
    const hit=obstruction(eyeTmp,out,0,state?.damageChunks,state?.airspace)
    if(hit<1)out.lerpVectors(eyeTmp,out,hit)
    return out
  }
  function update(state,events,me,t,emitWingBeam,getAnchor,maxRemoteBeams=16){
    if(!events?.length&&!podBeams.length){
      lastSimTime=t
      return
    }
    const dt=Number.isFinite(lastSimTime)&&t>=lastSimTime?Math.min(.1,t-lastSimTime):1/60
    lastSimTime=t
    if(events?.length&&state){
      for(let i=0;i<events.length;i++){
        const ev=events[i]
        if(!ev||ev.type!=='podFire')continue
        const owner=state.players?.[ev.id]
        const tgt=ev.target>=0?state.players?.[ev.target]:null
        const slot=Number.isInteger(ev.hand)?(ev.hand&7):(i&7)
        const isFollow=(ev.combo??0)===0
        // Origin: real 3D Plume wing-pod muzzle in Follow mode, or live orbiting pod pos in Swarm mode.
        let x0=Number.isFinite(ev.x)?ev.x:(owner?.x??0)
        let y0=Number.isFinite(ev.y)?ev.y:(owner?.y??0)+1.6
        let z0=Number.isFinite(ev.z)?ev.z:(owner?.z??0)
        if(isFollow&&getAnchor&&owner){
          const liveMuzzle=getAnchor(ev.id,hardpoints[5+slot],anchorTmp)
          if(liveMuzzle){x0=liveMuzzle.x;y0=liveMuzzle.y;z0=liveMuzzle.z}
        }
        // Destination: live target center if locked, else straight along owner's free-aim crosshair ray (truncated at walls).
        let x1,y1,z1
        if(tgt&&!tgt.vacant){
          x1=tgt.x;y1=tgt.y+1.6;z1=tgt.z
        }else if(owner){
          aimPointFor(owner,state,farTmp)
          x1=farTmp.x;y1=farTmp.y;z1=farTmp.z
        }else{
          continue
        }
        const isSelf=Boolean(owner&&me&&owner.id===me.id)
        if(podBeams.length>=MAX_FEED){
          const dropIdx=podBeams.findIndex(b=>!b.isSelf)
          podBeams.splice(dropIdx>=0?dropIdx:0,1)
        }
        const enemy=Boolean(owner&&me&&owner.team!==me.team)
        const row=slot>>1
        podBeams.push({
          x0,y0,z0,x1,y1,z1,
          targetId:tgt?ev.target:-1,
          ownerId:ev.id,slot,isFollow,isSelf,enemy,
          lockedOnset:false,
          seed:slot*1.37+i*.41,
          delay:isFollow?row*.024:0,
          age:0,
          life:isFollow?.44:.34,
          hold:isFollow?.34:.24,
          size:isFollow?1.14:1.02
        })
      }
    }
    // Render local pilot's DRAGOON beams first so remote bots can never starve wingCap.
    let remoteEmitted=0
    for(let pass=0;pass<2;pass++){
      const wantSelf=pass===0
      for(let i=podBeams.length-1;i>=0;i--){
        const bm=podBeams[i]
        if(pass===0){
          bm.age+=dt
          if(bm.age>=bm.delay+bm.life){podBeams.splice(i,1);continue}
        }
        if(bm.isSelf!==wantSelf)continue
        const elapsed=bm.age-bm.delay
        if(elapsed<0)continue
        if(!bm.isSelf&&remoteEmitted>=maxRemoteBeams)continue
        // Snapshot both muzzle and free-aim crosshair destination at the staggered beam's
        // actual firing onset so turning/strafing never fires angled off-crosshair beams.
        if(!bm.lockedOnset){
          bm.lockedOnset=true
          if(bm.isFollow&&getAnchor){
            const liveMuzzle=getAnchor(bm.ownerId,hardpoints[5+bm.slot],anchorTmp)
            if(liveMuzzle){bm.x0=liveMuzzle.x;bm.y0=liveMuzzle.y;bm.z0=liveMuzzle.z}
          }
          if(bm.targetId<0){
            const liveOwner=state?.players?.[bm.ownerId]
            if(liveOwner&&!liveOwner.vacant){
              aimPointFor(liveOwner,state,farTmp)
              bm.x1=farTmp.x;bm.y1=farTmp.y;bm.z1=farTmp.z
            }
          }
        }else if(bm.isFollow&&elapsed<bm.hold&&getAnchor){
          const liveMuzzle=getAnchor(bm.ownerId,hardpoints[5+bm.slot],anchorTmp)
          if(liveMuzzle){bm.x0=liveMuzzle.x;bm.y0=liveMuzzle.y;bm.z0=liveMuzzle.z}
        }
        if(bm.targetId>=0){
          const liveTgt=state?.players?.[bm.targetId]
          if(liveTgt&&!liveTgt.vacant&&liveTgt.hp>0){
            bm.x1=liveTgt.x;bm.y1=liveTgt.y+1.6;bm.z1=liveTgt.z
          }
        }
        p0.set(bm.x0,bm.y0,bm.z0)
        p1.set(bm.x1,bm.y1,bm.z1)
        const travel=Math.min(1,elapsed/.095)
        if(travel<1)p1.lerpVectors(p0,p1,Math.max(.18,travel))
        const clock=.061+Math.min(1,elapsed/bm.life)*.32
        emitWingBeam(p0,p1,clock,bm.hold,bm.seed,bm.size,bm.enemy)
        if(!bm.isSelf)remoteEmitted++
      }
    }
  }
  return {update,reset}
}
const V=()=>new T.Vector3()
const vector=()=>new T.Vector4(0,0,0,0)
// Track a live nozzle only during the initial recoil kick (never across full flight).
// Scoped beams stay 100% world-locked to their fire-time muzzle anchor.
const hold=[0,0,.07,0,.07,.07,.035,.04,.04,.07,.07]
const SIDES=['R','L']
const uniforms=(size=cap)=>({
  lightCount:{value:0},opticalCover:{value:0},strength:{value:0},scale:{value:unit},
  pulseLight:{value:[vector(),vector()]},
  lightPoint:{value:Array.from({length:size},vector)},
  lightColor:{value:Array.from({length:size},vector)}
})

export function armamentOptics(scene,getPilot){
  const rig=lightRig(scene),trails=rigOptics(scene),edges=edgeOptics(scene)
  const remoteRig=lightRig(scene,'Remote pilot light')
  const wingRig=lightRig(scene,'Full burst wing light')
  const remoteWings=wingPool(scene,4)
  const podBeamFeed=createPodBeamFeed()
  const bladeTrack=swipeRibbon(T,scene)
  const guardPoint=V(),endPoint=V(),liveAnchor=V(),bladeBase=V(),bladeTip=V()
  const data=scene.userData.armamentLights=uniforms(cap)
  const bounceLights=scene.userData.bounceLights||createBounceLightCluster()
  scene.userData.bounceLights=bounceLights
  const remoteData=uniforms(remoteCap)
  const wingData=uniforms(wingCap)
  const color=spectrum(rig.group,data)
  const remoteColor=spectrum(remoteRig.group,remoteData)
  const wingColor=spectrum(wingRig.group,wingData)
  const rails=data.pulseLight.value.map((point,i)=>railOptics(scene,i,point))
  const remoteRails=remoteData.pulseLight.value.map((point,i)=>railOptics(scene,i,point,'Remote pilot light'))
  const sockets=Array.from({length:hardpoints.length},()=>({point:V(),serial:-1,retracted:-1,clock:0}))
  const remoteSockets=new Map()
  const remoteActivePilots=new Set()
  const remoteWingIds=new Set()
  const remoteWingCandidates=[]
  const remoteWingCandidatePool=[]
  const pushRemoteWingCandidate=(id,d2)=>{
    const idx=remoteWingCandidates.length
    let slot=remoteWingCandidatePool[idx]
    if(!slot){slot={id:0,d2:0};remoteWingCandidatePool[idx]=slot}
    slot.id=id;slot.d2=d2
    remoteWingCandidates.push(slot)
  }
  const wingFrustum=new T.Frustum(),wingViewProj=new T.Matrix4()
  const wingSphere=new T.Sphere(V(),8),worldUp=new T.Vector3(0,1,0)
  const burstWingPorts=Array.from({length:8},V)
  let burstWingSeed=-1
  let quality=2,coarseMobile=false
  const REMOTE_WING_MAX_DIST2=180*180
  const dir=V(),target=V()
  let ports=0,count=0,rays=0,remoteCount=0,wingCount=0,remoteRailMask=0,camera,reduced,inside,scale=unit
  // Reserve all materials before the renderer's compile pass. Even a
  // delayed network snapshot cannot allocate tiles during the firefight.
  dir.set(0,0,1)
  for(let i=0;i<cap;i++)color.emit('mint',target,dir,-.43,.27)
  color.clear()
  for(let i=0;i<remoteCap;i++)remoteColor.emit('mint',target,dir,-.43,.27)
  remoteColor.clear()
  for(let i=0;i<wingCap;i++)wingColor.emit('jade',target,dir,-.43,.27)
  wingColor.clear()
  rig.connect()
  remoteRig.connect()
  wingRig.connect()
  rig.group.userData.noReflection=true
  remoteRig.group.userData.noReflection=true
  wingRig.group.userData.noReflection=true
  const columns=rig.group.children.filter(o=>o.name==='Colour ribbon')
  const remoteColumns=remoteRig.group.children.filter(o=>o.name==='Colour ribbon')
  const wingColumns=wingRig.group.children.filter(o=>o.name==='Colour ribbon')
  const ink=rig.group.getObjectByName('Light filaments')
  const remoteInk=remoteRig.group.getObjectByName('Light filaments')
  const wingInk=wingRig.group.getObjectByName('Light filaments')

  function clear(){
    bladeTrack.clear()
    trails.reset()
    podBeamFeed.reset()
    remoteSockets.clear()
    bounceLights.clear()
    burstWingSeed=-1
    clearLights()
  }
  function clearLights(){
    while(rays)columns[cap-rays--].visible=false
    color.clear()
    remoteColor.clear()
    wingColor.clear()
    trails.clear()
    remoteWings.clear()
    edges.clear()
    for(const rail of rails)rail.clear()
    for(const rail of remoteRails)rail.clear()
    remoteActivePilots.clear()
    remoteWingIds.clear()
    count=ports=remoteCount=wingCount=remoteRailMask=0
  }
  function begin(view,cockpit,quiet){
    clearLights()
    camera=view
    reduced=quiet
    inside=cockpit
    scale=unit*(cockpit?.58:1)
    const str=(cockpit?.49:.62)*(quiet?.54:1)
    const gain=(cockpit?1.13:1.42)*(quiet?.64:1)
    data.strength.value=str
    data.scale.value=scale
    rig.gain.value=gain
    remoteData.strength.value=str*.85
    remoteData.scale.value=unit
    remoteRig.gain.value=1.32*(quiet?.64:1)
    wingData.strength.value=str*.96
    wingData.scale.value=scale
    wingRig.gain.value=gain*1.18
  }
  function scopedFovScale(){
    return inside?Math.max(.26,Math.min(1,((camera?.fov||26)/26))):1
  }
  function emit(kind,origin,end,t,holdLen,seed,size,enemy=false,remotePool=false,scopedBeam=false){
    const length=dir.subVectors(end,origin).length()
    if(length<.018||t<-.43||t>holdLen+.54)return false
    dir.multiplyScalar(1/length)
    const s=remotePool?unit:scale
    if(remotePool){
      if(remoteCount>=remoteCap)return false
      const skipRemoteFilaments=remoteCount>=2||(camera?.position?origin.distanceToSquared(camera.position)>1024:false)
      remoteColor.emit(kind,origin,dir,t,holdLen,seed,size*s,length,false,skipRemoteFilaments)
      const band=remoteColumns[remoteCount++]
      if(!band?.visible)return true
      const u=band.material.uniforms
      if(enemy){
        u.edge.value.set(1,.08,.12)
        u.tint.value.set(1,.54,.38)
      }
      u.aperture.value=1
      if(kind==='rose')return true
      u.span.value.x=u.origin.value.distanceTo(end)
      u.span.value.y=Math.min(1.86,u.span.value.y)
      if(t<holdLen)u.light.value.z=Math.max(.82,u.light.value.z)
      return true
    }
    if(count+rays>=cap)return false
    // Skip close-range muzzle star & Light filaments petals in 1P telephoto sniper scope
    // so 2.15u muzzle polygons never project across the 16x viewport as giant white squares.
    color.emit(kind,origin,dir,t,holdLen,seed,size*s,length,Boolean(scopedBeam&&inside))
    const band=columns[count++]
    if(!band.visible)return true
    const u=band.material.uniforms
    // Looking along the axis projects a wide fan onto the reticle. Scale scoped
    // veil aperture with zoom FOV so 2x-16x never washes out >50% of viewport height.
    const fovScale=scopedBeam?scopedFovScale():1
    u.aperture.value=inside?(kind==='veil'?(scopedBeam?.26*fovScale:.32):kind==='ruby'?.62:kind==='mint'?1.19:kind==='jade'?1.22:1):1
    if(kind==='rose')return true
    // Straight fire is instantaneous. Preserve the departure at the barrel
    // but bind its far end to the real contact through the entire exposure.
    u.span.value.x=u.origin.value.distanceTo(end)
    u.span.value.y=Math.min(1.86,u.span.value.y)
    if(t<holdLen)u.light.value.z=Math.max(.82,u.light.value.z)
    return true
  }

  function emitWingBeam(origin,end,t,holdLen,seed,size,enemy){
    const length=dir.subVectors(end,origin).length()
    if(wingCount>=wingCap||length<.018||t<-.43||t>holdLen+.54)return
    dir.multiplyScalar(1/length)
    const skipPodFilaments=wingCount>=3||(camera?.position?origin.distanceToSquared(camera.position)>1296:false)
    wingColor.emit('jade',origin,dir,t,holdLen,seed,size*scale,length,false,skipPodFilaments)
    const band=wingColumns[wingCount++]
    if(!band?.visible)return
    const u=band.material.uniforms
    if(enemy){
      u.edge.value.set(1,.08,.12)
      u.tint.value.set(1,.54,.38)
    }
    u.aperture.value=inside?.82:1
    u.span.value.x=u.origin.value.distanceTo(end)
    u.span.value.y=Math.min(1.78,u.span.value.y)
    if(t<holdLen)u.light.value.z=Math.max(.82,u.light.value.z)
  }

  function getRemoteSocket(id,i){
    const key=id*16+i
    let s=remoteSockets.get(key)
    if(!s){
      if(remoteSockets.size>=96)remoteSockets.delete(remoteSockets.keys().next().value)
      s={point:V(),serial:-1,retracted:-1,clock:0}
      remoteSockets.set(key,s)
    }
    return s
  }

  function remote(e,t,index,start,prime,sourceTime,isRemote=false){
    const row=(index-5)>>1,side=index%2?-1:1
    const delay=.035*row
    const flight=arsenal[6].flight
    const holdLen=.294+.013*row
    const progress=T.MathUtils.clamp((t-delay)/(flight-delay),0,1)
    const fallback=.061+progress*(holdLen-.061)
    // Never pin row 3 at 0.061s when cue.time lags behind flight progress.
    const source=sourceTime==null?fallback:Math.max(fallback,sourceTime-2.957-delay)
    const clock=prime?t/arsenal[6].windup*.19-delay:t<delay?t-delay:
      T.MathUtils.clamp(source,.061,holdLen)+Math.max(0,t-flight)*1.93
    // These eight independent apertures are timed projectiles. A line to
    // the end of the shot would visually confirm damage before interception.
    target.lerpVectors(start,e.to,progress)
    if(!progress)target.copy(start).add(e.forward)
    return emit('jade',start,target,clock,holdLen,row+side*4,.851,e.enemy,isRemote,false)
  }

  function discharge(e,t,index,start,prime,sourceTime,isRemote=false){
    // Sample by the same absolute second as the moving part. A server
    // contact can occur during a brief pose freeze. Show the leading edge
    // immediately then let the two clocks meet on the next bright frame.
    const phase=(onset,lead,rate,head)=>{
      if(prime)return t/arsenal[e.weapon].windup*lead
      return sourceTime==null?t*rate+head:Math.max(.061,sourceTime-onset)
    }
    const full=e.weapon===4
    if(index===2||index===3){
      const side=index-2
      // For Full Burst, align onset to 2.387 so railR and railL (shift=2/30) both
      // cross into [0, 0.242) and >0.094s Mach vapour without railL staying invisible.
      const clock=phase(full?2.387:2.423,.181,full?2.42:3.81,0)
      if(isRemote){
        if(remoteRailMask&(1<<side))return clock
        remoteRailMask|=1<<side
        remoteRails[side].paint(camera,start,target,clock,unit,remoteRig.gain.value,reduced)
        return clock
      }
      rails[side].paint(camera,start,target,clock,scale,rig.gain.value,reduced)
      return clock
    }else if(index===4){
      const clock=phase(2.429,.32,full?2.325:1.52,full?-.006:.014)
      emit('ruby',start,target,clock,full?1.122:.865,2.87,full?1.38:.95,e.enemy,isRemote,false)
      return clock
    }else if(e.weapon===5){
      if(e.scoped){
        // Instant 0ms full-length Studio 3D volumetric `veil` plasma beam:
        // start clock at 0.115 (past the 0..0.111 travel ramp & blinding ball peak)
        // and scale gently by sniper zoom FOV so 2x-16x stays razor-sharp with zero flashbang glare.
        const fovScale=isRemote?1:scopedFovScale()
        const clock=t*1.12+.115
        emit('veil',start,target,clock,.52,3.72,.82*fovScale,e.enemy,isRemote,true)
        return clock
      }
      const clock=phase(6.018,.29,1.09,.041)
      emit('veil',start,target,clock,.353,3.72,.93,e.enemy,isRemote,false)
      return clock
    }else{
      // Sync Weapon 10 (Counter Rifle L, index=1) hold duration (.329) with shot-ribbon.mjs.
      const second=(e.weapon===2||e.weapon===10)&&index===1
      const clock=phase(full?2.387:second?2.625:1.176,.19,full?2.42:2.03,.031)
      emit('mint',start,target,clock,full?1.073:second?.329:.27,index?.31:3.72,full?1.42:1.09,e.enemy,isRemote,false)
      return clock
    }
  }

  // A hot beam follows recoil only up to its contact plane. During a boost
  // the muzzle can overtake that point within the exposure. Collapse the
  // remaining ribbon there once, so a later turn cannot relight it.
  function followBeam(point,live,e){
    if(point.equals(e.to))return
    point.copy(dir.subVectors(e.to,live).dot(e.forward)>0?live:e.to)
  }

  function resolveUnitMuzzle(e,i,getAnchor,out){
    const pilot=getPilot?.(e.id)
    if(!pilot?.byName||pilot.asset?.spec?.capabilities?.hasLegacyBodyFrame||pilot.byName['ZGMF-X20A'])return getAnchor?.(e.id,hardpoints[i],out)??null
    const bn=pilot.byName
    const pick=(...keys)=>{
      for(let k=0;k<keys.length;k++){
        const key=keys[k]
        if(pilot.anchors?.[key]&&pilot.root?.visible){
          return pilot.anchors[key].getWorldPosition(out)
        }
        if(bn[key]&&pilot.root?.visible){
          return bn[key].getWorldPosition(out)
        }
      }
      return null
    }
    if(i>=5){
      const podIdx=i-5
      return pick('podTip'+podIdx,'podTail'+podIdx,'Tip'+podIdx,'Tail'+podIdx,'spike0A','spike1A','plume'+(podIdx>>1)+(podIdx%2?'R':'L'),'cannonTip','cannonTipL','cannonTipR','rifleTip','RifleTip')
    }
    if(i===4)return pick('palmaR','palmaL','PalmaR','PalmaL','cannonTip','CannonTip','chest','rifleTip','RifleTip')
    if(i===2||i===3){
      const side=i===2?'R':'L'
      return pick('cannonTip'+side,'CannonTip'+side,'cannonTip','CannonTip','rail'+side,'palma'+side,'Palma'+side,'rifleTip','RifleTip')
    }
    return pick('rifleTip','RifleTip','gun'+(i?'L':'R'),'palma'+(i?'L':'R'),'Palma'+(i?'L':'R'),'cannonTip','CannonTip')
  }

  function paint(e,t,p,getAnchor){
    const prime=e.type==='prime'
    // Weapon 3 (Striker Salvo) renders real 3D plasma-warhead missiles in fx-weapons.mjs.
    if(e.weapon===3)return false
    const pilot=getPilot?.(e.id)
    // The exterior uses the Studio trail. The cockpit has a separate
    // wrist path, so its two blades trace their own edges instead.
    if(e.weapon===1)return e.self&&e.type==='slash'&&(inside||!!pilot)
    if(!prime&&e.type!=='shot'&&e.type!=='burst'&&e.type!=='missile')return false
    const isRemote=!e.self
    // Track remote pilots firing Full Burst or DRAGOONs for Studio Wings of Light shaders.
    if(isRemote&&(e.weapon===4||e.weapon===6)&&remoteWingIds.size<4)remoteWingIds.add(e.id)
    // Bounded remote Studio volumetric pool (desktop: up to 6 pilots / 16 beams; mobile q<=1:
    // up to 3 pilots / 6 beams so 5v5 draw calls stay <= 125 while keeping 100% hero WoL & particles;
    // overflow gracefully uses batched 3D tapered beams in fx-weapons.mjs — never flat 2D rings).
    if(isRemote){
      const crowdHeavy=!coarseMobile&&(scene.userData?.crowdPilots??0)>18
      const pilotLimit=coarseMobile&&quality<=1?3:(crowdHeavy?4:REMOTE_PILOT_CAP)
      const beamLimit=coarseMobile&&quality<=1?6:(crowdHeavy?8:remoteCap)
      if(!remoteActivePilots.has(e.id)&&remoteActivePilots.size>=pilotLimit)return false
      const needed=e.weapon===6?Math.min(8,e.limit-e.first):1
      if(remoteCount+needed>beamLimit&&!(e.weapon===4&&remoteCount<beamLimit))return false
      remoteActivePilots.add(e.id)
    }
    if(prime){
      const windup=arsenal[e.weapon]?.windup
      if(!windup||t>=windup||!p?.hp||p.guard||p.stow||p.weapon!==e.weapon)return true
      t-=windup
      launch(e,p,getAnchor)
    }else{
      const swappedChest=!isRemote&&inside&&e.weapon===8&&(p?.weapon!==8||p?.guard||p?.stow)
      const cutoff=swappedChest?.24:e.scoped?.74:e.weapon===4?.78:e.weapon===8?.78:e.weapon===5?.72:e.weapon===6?.66:.47
      if(t>cutoff)return true
    }
    const cue=pilot?.mesh.userData.cue
    const sourceTime=cue?.weapon===e.weapon&&Math.abs(cue.elapsed-t)<.085?(cue.beamTime??cue.time):null
    // Newest first in the effects queue. Prevent an older charge or a
    // retried snapshot from lighting the same physical socket a second time.
    for(let i=e.first+e.rank;i<e.limit;i+=e.division){
      if(!isRemote&&e.confirmation&&i<2&&!e.scoped){
        if(count+rays<cap){
          const live=t<hold[e.weapon]&&p?.hp&&!p.stow&&p.weapon===e.weapon
          const at=live&&getAnchor?.(e.id,hardpoints[i],liveAnchor)
          if(at)followBeam(e.ports[i],at,e)
          confirmedRibbon(columns[cap-++rays],e.ports[i],e.to,t,i,scale,inside)
        }
        continue
      }
      if(!isRemote){
        if(ports&(1<<i))continue
        ports|=1<<i
      }
      const socket=isRemote?getRemoteSocket(e.id,i):sockets[i]
      const fresh=prime||socket.serial!==e.seed||t<=.012
      if(fresh){
        socket.retracted=-1
        socket.clock=0
        socket.point.copy(e.ports[i])
        socket.serial=e.seed
      }
      // The guard takes away both sockets. Let the released ribbon cool
      // from the last visible muzzle, even if the camera changes mid-shot.
      if(!isRemote&&e.weapon===5&&!e.scoped&&!prime&&!e.preview&&(socket.retracted>=0||p?.guard||pilot?.mesh.userData.gear?.shield>0)){
        if(socket.retracted<0)socket.retracted=t
        if(count+rays<cap){
          const clock=Math.max(.353,socket.clock)+(t-socket.retracted)*1.74
          const band=columns[cap-rays-1]
          confirmedRibbon(band,socket.point,e.to,t,i,scale,inside,clock)
          if(band.visible)rays++
        }
        continue
      }
      // Freeze world-space muzzle origin for scoped beams (even if exiting scope mid-beam).
      if(!fresh&&!e.scoped&&t<hold[e.weapon]&&p?.hp&&!p.stow&&p.weapon===e.weapon){
        const live=resolveUnitMuzzle(e,i,getAnchor,liveAnchor)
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
      if(i>=5)remote(e,t,i,start,prime,sourceTime,isRemote)
      else{
        if(prime)target.copy(start).add(e.forward)
        else target.copy(e.to)
        const clock=discharge(e,t,i,start,prime,sourceTime,isRemote)
        if(e.weapon===5)socket.clock=clock
      }
    }
    // Emit Studio HDR volumetric jade ribbons for self Full Burst 8 wing beams.
    if(!isRemote&&e.weapon===4&&!prime&&!e.preview&&!e.rank&&t<.423){
      if(burstWingSeed!==e.seed){
        burstWingSeed=e.seed
        for(let k=0;k<8;k++){
          const side=k%2?-1:1,row=k>>1
          const live=getAnchor?.(e.id,hardpoints[5+k],liveAnchor)
          if(live)burstWingPorts[k].copy(live)
          else burstWingPorts[k].copy(e.body).addScaledVector(e.right,side*(2.5+row*1.05))
            .addScaledVector(worldUp,3.1-row*.78).addScaledVector(e.forward,.45-row*.25)
        }
      }
      const fanTargets=Array.isArray(e.targets)&&e.targets.length?e.targets:null
      for(let k=0;k<8;k++){
        const tgt=fanTargets?fanTargets[k%fanTargets.length]:e.to
        target.set(tgt.x,tgt.y,tgt.z)
        const row=k>>1,side=k%2?-1:1
        const delay=.025*row
        const clock=t<delay?t-delay:.061+Math.min(1,(t-delay)/.34)*.28
        emitWingBeam(burstWingPorts[k],target,clock,.36,row+side*4,.78,e.enemy)
      }
    }
    return true
  }

  function setQuality(q,coarse=coarseMobile){
    quality=Math.max(0,Math.min(2,Math.round(Number(q)||0)))
    coarseMobile=!!coarse
  }
  function finish(me,t,getAnchor){
    const crowdHeavy=!coarseMobile&&(scene.userData?.crowdPilots??0)>18
    const maxRemotePodBeams=coarseMobile&&quality<=1?2:(crowdHeavy?6:wingCap)
    podBeamFeed.update(combat2StateRef,combat2EventsRef,me,t,emitWingBeam,getAnchor,maxRemotePodBeams)
    const remoteWingCap=quality===0?0:coarseMobile?1:(quality===1||crowdHeavy)?2:4
    if(remoteWingCap>0&&combat2StateRef?.players){
      wingViewProj.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      wingFrustum.setFromProjectionMatrix(wingViewProj)
      const players=combat2StateRef.players
      remoteWingCandidates.length=0
      for(let i=0;i<players.length;i++){
        const rp=players[i]
        if(!rp||rp.vacant||rp.distant||rp.hp<=0||rp.id===me.id)continue
        if(rp.mobilityMode!==1&&!remoteWingIds.has(rp.id)&&((getPilot?.(rp.id)?.mesh?.userData?.gear?.wol?.veilDeploy??0)<=.01))continue
        wingSphere.center.set(rp.x,rp.y+1.8,rp.z)
        const d2=wingSphere.center.distanceToSquared(camera.position)
        if(d2>REMOTE_WING_MAX_DIST2||!wingFrustum.intersectsSphere(wingSphere))continue
        pushRemoteWingCandidate(rp.id,d2)
      }
      remoteWingIds.clear()
      if(remoteWingCandidates.length>remoteWingCap){
        remoteWingCandidates.sort((a,b)=>a.d2-b.d2)
      }
      const take=Math.min(remoteWingCap,remoteWingCandidates.length)
      for(let i=0;i<take;i++)remoteWingIds.add(remoteWingCandidates[i].id)
    }else{
      remoteWingIds.clear()
    }
    const pilot=getPilot?.(me.id)
    coatLights(pilot?.mat,data)
    // Activate sightMask in 3P free-aim as well as locked-on combat views.
    const aimed=me.target>=0||(!inside&&me.hp>0&&!me.stow)
    const hasStudioVeils=Boolean(pilot?.byName?.['Veil0.L'])
    if(hasStudioVeils){
      trails.draw(pilot,t,reduced,inside||!me.hp,aimed,camera.aspect,coarseMobile&&quality===0)
    }
    for(const rid of remoteWingIds){
      const rp=getPilot?.(rid)
      if(rp&&rp.byName?.['Veil0.L'])remoteWings.draw(rp,t,false,camera.aspect)
    }
    if(!inside&&me.hp>0&&pilot?.mesh?.visible&&hasStudioVeils){
      const quiet=reduced||(coarseMobile&&quality===0)||(pilot.mesh.userData.isHero!==true&&pilot.mesh.geometry===pilot.asset.lod[1])
      edges.draw(camera,pilot,me,t,scale,quiet)
    }
    const blades=me.hp>0&&me.weapon===1&&!me.guard&&!me.stow
    if(!inside||!blades||reduced){
      bladeTrack.clear()
      bladeTrack.prevKeys=['','']
      bladeTrack.prevElapsed=[Infinity,Infinity]
    }
    if(blades){
      const cue=pilot?.mesh.userData.cue
      const frozen=Boolean(cue?.stopped)
      if(!bladeTrack.prevKeys){bladeTrack.prevKeys=['',''];bladeTrack.prevElapsed=[Infinity,Infinity]}
      for(let s=0;s<2;++s){
        const side=SIDES[s]
        const base=getAnchor?.(me.id,s?'bladeL':'bladeR',bladeBase)
        const tip=getAnchor?.(me.id,s?'tipL':'tipR',bladeTip)
        if(inside&&!reduced){
          const hand=side==='L'?1:0
          const active=cue?.weapon===1&&(cue.key==='finish'||(cue.key==='back')===(side==='L'))
          const cueKey=active?(cue.key||''):''
          const cueEl=active&&Number.isFinite(cue.elapsed)?cue.elapsed:-1
          const newSwing=active&&(cueKey!==bladeTrack.prevKeys[hand]||(cueEl>=0&&cueEl<.028&&bladeTrack.prevElapsed[hand]>.045))
          bladeTrack.prevKeys[hand]=cueKey
          bladeTrack.prevElapsed[hand]=cueEl
          if(base&&tip){
            guardPoint.copy(base).applyMatrix4(camera.matrixWorldInverse)
            endPoint.copy(tip).applyMatrix4(camera.matrixWorldInverse)
            bladeTrack.tick(hand,guardPoint,endPoint,t,active&&cue.elapsed>=0?cue.weight:0,newSwing,frozen)
          }else bladeTrack.tick(hand,guardPoint,endPoint,t,0,true,frozen)
        }
        if(base&&tip&&base.distanceToSquared(tip)>.06)emit('rose',base,tip,.25+t,1.25+t,side==='R'?.6:-.6,1.09)
      }
    }
    color.flush()
    remoteColor.flush()
    wingColor.flush()
    // Populate fixed 4-slot dynamic local bounce lights from highest-energy active beams/bursts.
    bounceLights.clear()
    let bSlots=0
    for(let i=0;i<cap&&bSlots<4;i++){
      const band=columns[i]
      if(!band?.visible)continue
      const u=band.material?.uniforms
      if(!u?.origin?.value||!u?.light?.value)continue
      const energy=u.light.value.z||0
      if(energy<=.12)continue
      const c=u.tint?.value
      const o=u.origin.value
      bounceLights.setSlot(bSlots++,o.x,o.y,o.z,28+energy*14,c?c.x:.45,c?c.y:.85,c?c.z:1,Math.min(1.6,energy*.95))
    }
    for(let i=0;i<wingCap&&bSlots<4;i++){
      const band=wingColumns[i]
      if(!band?.visible)continue
      const u=band.material?.uniforms
      if(!u?.origin?.value||!u?.light?.value)continue
      const energy=u.light.value.z||0
      if(energy<=.18)continue
      const c=u.edge?.value
      const o=u.origin.value
      bounceLights.setSlot(bSlots++,o.x,o.y,o.z,24+energy*10,c?c.x:.28,c?c.y:.95,c?c.z:.68,Math.min(1.2,energy*.75))
    }
    if(bSlots<4){
      for(let i=0;i<remoteCap&&bSlots<4;i++){
        const band=remoteColumns[i]
        if(!band?.visible)continue
        const u=band.material?.uniforms
        if(!u?.origin?.value||!u?.light?.value)continue
        const energy=u.light.value.z||0
        if(energy<=.2)continue
        const c=u.edge?.value
        const o=u.origin.value
        bounceLights.setSlot(bSlots++,o.x,o.y,o.z,22+energy*8,c?c.x:.38,c?c.y:.82,c?c.z:1,Math.min(1.0,energy*.65))
      }
    }
    // Merge decaying tower-collapse / heavy-impact flashes into the fixed 4-slot bounce cluster.
    const collapseFlashes=scene.userData.collapseFlashes
    if(collapseFlashes){
      for(let i=0;i<collapseFlashes.length;i++){
        const fl=collapseFlashes[i]
        if(fl.life>0&&fl.intensity>0.04){
          bounceLights.push(fl.x,fl.y,fl.z,fl.radius,fl.r,fl.g,fl.b,fl.intensity)
        }
      }
    }
    if(reduced){
      ink.visible=false
      remoteInk.visible=false
      wingInk.visible=false
    }
  }

  function dispose(){
    for(const rail of rails)rail.dispose()
    for(const rail of remoteRails)rail.dispose()
    bladeTrack.dispose()
    trails.dispose()
    remoteWings.dispose()
    edges.dispose()
    rig.dispose()
    remoteRig.dispose()
    wingRig.dispose()
    if(scene.userData.armamentLights===data)delete scene.userData.armamentLights
  }
  return {clear,begin,paint,finish,setQuality,dispose}
}
