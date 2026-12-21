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

// The authored 8.215-unit silhouette is 3.22 units in the harbour. Preserve
// Studio's light radii, colour profiles, per-side seeds and exposure order.
// Timing is relative to a server release. No local FX can award a hit.
const unit=.392
const cap=10 // eight outgoing carriers plus two newly drawn swords
const remoteCap=16 // bounded Studio volumetric pool for concurrent remote pilots
const wingCap=8 // dedicated Studio volumetric jade ribbons for Full Burst wings
const REMOTE_PILOT_CAP=6
const MAX_PROJ=96
const MAX_PODS=96
const MAX_POD_BEAMS=64
const MAX_BURSTS=48
const MAX_AFTERIMAGES=24
let combat2StateRef=null
let combat2EventsRef=null
export function setCombat2Frame(state,events=null){
  combat2StateRef=state||null
  combat2EventsRef=Array.isArray(events)?events:null
}
function createDragoonGeo(){
  // Sleek beveled Strike Freedom Super DRAGOON wing-pod silhouette oriented along +Z.
  const g=new T.BufferGeometry()
  const v=new Float32Array([
    0,0,1.05,  -0.36,0.08,-0.55,  0.36,0.08,-0.55,
    0,0,1.05,   0.36,0.08,-0.55,  0,-0.10,-0.85,
    0,0,1.05,   0,-0.10,-0.85,   -0.36,0.08,-0.55,
    -0.36,0.08,-0.55, 0,-0.10,-0.85, 0.36,0.08,-0.55,
    0,0.16,0.22, -0.52,0.02,-0.68, 0.52,0.02,-0.68,
    0,0.16,0.22,  0.52,0.02,-0.68, 0,-0.02,-0.98
  ])
  g.setAttribute('position',new T.BufferAttribute(v,3))
  g.computeVertexNormals()
  return g
}
function createCombat2Pool(scene){
  const group=new T.Group()
  group.name='Combat2 FX'
  group.userData.noReflection=true
  const unitZ=new T.Vector3(0,0,1)
  const dir=new T.Vector3(),pos=new T.Vector3(),end=new T.Vector3(),mid=new T.Vector3()
  const scaleV=new T.Vector3(),quat=new T.Quaternion(),mat4=new T.Matrix4(),col=new T.Color()

  const boltGeo=new T.CylinderGeometry(0.055,0.14,1,6,1,false)
  boltGeo.rotateX(Math.PI/2)
  const boltMat=new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.92,blending:T.AdditiveBlending,depthTest:true,depthWrite:false,toneMapped:false})
  const boltMesh=new T.InstancedMesh(boltGeo,boltMat,MAX_PROJ)
  boltMesh.frustumCulled=false;boltMesh.count=0;boltMesh.userData.noReflection=true

  const haloGeo=new T.CylinderGeometry(0.16,0.28,1.18,6,1,false)
  haloGeo.rotateX(Math.PI/2)
  const haloMat=new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.34,blending:T.AdditiveBlending,depthTest:true,depthWrite:false,toneMapped:false})
  const haloMesh=new T.InstancedMesh(haloGeo,haloMat,MAX_PROJ)
  haloMesh.frustumCulled=false;haloMesh.count=0;haloMesh.userData.noReflection=true

  const podGeo=createDragoonGeo()
  const podMat=new T.MeshBasicMaterial({color:0xffffff,transparent:false,depthTest:true,depthWrite:true,toneMapped:false})
  const podMesh=new T.InstancedMesh(podGeo,podMat,MAX_PODS)
  podMesh.frustumCulled=false;podMesh.count=0;podMesh.userData.noReflection=true

  const beamGeo=new T.CylinderGeometry(0.05,0.05,1,5,1,true)
  beamGeo.rotateX(Math.PI/2)
  const beamMat=new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.88,blending:T.AdditiveBlending,depthTest:true,depthWrite:false,toneMapped:false})
  const beamMesh=new T.InstancedMesh(beamGeo,beamMat,MAX_POD_BEAMS)
  beamMesh.frustumCulled=false;beamMesh.count=0;beamMesh.userData.noReflection=true

  const shardGeo=new T.OctahedronGeometry(0.28,0)
  const shardMat=new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.86,blending:T.AdditiveBlending,depthTest:true,depthWrite:false,toneMapped:false})
  const shardMesh=new T.InstancedMesh(shardGeo,shardMat,MAX_BURSTS)
  shardMesh.frustumCulled=false;shardMesh.count=0;shardMesh.userData.noReflection=true

  const ghostGeo=new T.ConeGeometry(0.65,1.8,4,1,true)
  ghostGeo.rotateX(Math.PI/2)
  const ghostMat=new T.MeshBasicMaterial({color:0x60f0ff,transparent:true,opacity:.32,blending:T.AdditiveBlending,depthTest:true,depthWrite:false,toneMapped:false,side:T.DoubleSide})
  const ghostMesh=new T.InstancedMesh(ghostGeo,ghostMat,MAX_AFTERIMAGES)
  ghostMesh.frustumCulled=false;ghostMesh.count=0;ghostMesh.userData.noReflection=true

  // Pre-allocate instanceColor buffers before shader warmup so first combat
  // event never flips USE_INSTANCING_COLOR and triggers a mid-frame compile stall.
  col.setRGB(1,1,1)
  for(const m of [boltMesh,haloMesh,podMesh,beamMesh,shardMesh]){
    m.setColorAt(0,col)
    if(m.instanceColor)m.instanceColor.needsUpdate=true
  }
  group.add(boltMesh,haloMesh,podMesh,beamMesh,shardMesh,ghostMesh)
  scene.add(group)

  const podBeams=[]
  const bursts=[]
  const ghosts=[]
  let lastSimTime=-Infinity

  function pushBeam(x0,y0,z0,x1,y1,z1,r,g,b,life=.16){
    if(podBeams.length>=MAX_POD_BEAMS)podBeams.shift()
    podBeams.push({x0,y0,z0,x1,y1,z1,r,g,b,age:0,life})
  }
  function pushBurst(x,y,z,r,g,b,count,speed,life){
    for(let i=0;i<count;i++){
      if(bursts.length>=MAX_BURSTS)bursts.shift()
      const a=i*2.39996+x*.7+z*.3
      const elev=((i%5)-2)*.38
      const rad=Math.sqrt(Math.max(.05,1-elev*elev))
      bursts.push({x,y,z,vx:Math.cos(a)*rad*speed,vy:elev*speed,vz:Math.sin(a)*rad*speed,r,g,b,age:0,life})
    }
  }
  function reset(){
    podBeams.length=0;bursts.length=0;ghosts.length=0
    boltMesh.count=haloMesh.count=podMesh.count=beamMesh.count=shardMesh.count=ghostMesh.count=0
    lastSimTime=-Infinity
  }
  function update(state,events,me,t){
    const dt=Number.isFinite(lastSimTime)&&t>=lastSimTime?Math.min(.1,t-lastSimTime):1/60
    lastSimTime=t
    if(events?.length&&state){
      for(let i=0;i<events.length;i++){
        const ev=events[i]
        if(!ev)continue
        if(ev.type==='podFire'){
          const owner=state.players?.[ev.id]
          const tgt=ev.target>=0?state.players?.[ev.target]:null
          const enemy=owner&&me&&owner.team!==me.team
          const tx=tgt?tgt.x:(ev.x??0),ty=tgt?(tgt.y+1.5):(ev.y??1.5),tz=tgt?tgt.z:(ev.z??0)
          if(tgt)pushBeam(ev.x??owner?.x??0,ev.y??owner?.y??1.5,ev.z??owner?.z??0,tx,ty,tz,enemy?1:.38,enemy?.28:1,enemy?.24:.76,.15)
        }else if(ev.type==='podBreak'){
          pushBurst(ev.x??0,ev.y??1.5,ev.z??0,1,.48,.16,6,11,.36)
        }else if(ev.type==='shieldBreak'){
          const p=state.players?.[ev.target??ev.id]
          pushBurst(ev.x??p?.x??0,(ev.y??p?.y??0)+1.5,ev.z??p?.z??0,.42,.92,1,12,15,.45)
        }else if(ev.type==='justGuard'){
          const p=state.players?.[ev.id]
          pushBurst(ev.x??p?.x??0,(ev.y??p?.y??0)+1.6,ev.z??p?.z??0,1,.86,.35,10,12,.32)
        }else if(ev.type==='hit'&&ev.backCrit&&!ev.blocked){
          const p=state.players?.[ev.target]
          pushBurst(ev.x??p?.x??0,(ev.y??p?.y??0)+1.6,ev.z??p?.z??0,1,.82,.28,8,13,.28)
        }
      }
    }

    // 1. High-speed volumetric 3D projectile bolts (Weapons 2, 7, 8, 9, 10)
    const projs=state?.projectiles
    let bCount=0
    if(Array.isArray(projs)&&projs.length){
      for(let i=0;i<projs.length&&bCount<MAX_PROJ;i++){
        const pr=projs[i]
        if(!pr)continue
        const spd=Math.hypot(pr.vx||0,pr.vy||0,pr.vz||0)
        if(spd>.01)dir.set(pr.vx/spd,pr.vy/spd,pr.vz/spd)
        else dir.copy(unitZ)
        quat.setFromUnitVectors(unitZ,dir)
        pos.set(pr.x||0,pr.y||0,pr.z||0)
        const isRail=pr.weapon===7,isCore=pr.weapon===8
        const len=Math.max(1.8,Math.min(5.8,spd*(isRail?.042:.028)))
        const rad=isCore?2.4:isRail?1.35:1.0
        scaleV.set(rad,rad,len)
        mat4.compose(pos,quat,scaleV)
        boltMesh.setMatrixAt(bCount,mat4)
        haloMesh.setMatrixAt(bCount,mat4)
        const foe=me&&pr.team!==me.team
        if(isCore)col.setRGB(1,.18,.34)
        else if(isRail)col.setRGB(foe?1:1,foe?.38:.78,foe?.16:.22)
        else if(foe)col.setRGB(1,.32,.28)
        else col.setRGB(.42,1,.82)
        boltMesh.setColorAt(bCount,col)
        haloMesh.setColorAt(bCount,col)
        bCount++
      }
    }
    boltMesh.count=haloMesh.count=bCount
    if(bCount>0){
      boltMesh.instanceMatrix.needsUpdate=haloMesh.instanceMatrix.needsUpdate=true
      if(boltMesh.instanceColor)boltMesh.instanceColor.needsUpdate=true
      if(haloMesh.instanceColor)haloMesh.instanceColor.needsUpdate=true
    }

    // 2. ALL 8 real 3D DRAGOON pods (Follow formation & Swarm 8x orbit)
    const pods=state?.dragoonPods
    let pCount=0
    if(Array.isArray(pods)&&pods.length){
      for(let i=0;i<pods.length&&pCount<MAX_PODS;i++){
        const pd=pods[i]
        if(!pd||pd.hp<=0)continue
        pos.set(pd.x||0,pd.y||0,pd.z||0)
        const tgt=pd.target>=0?state?.players?.[pd.target]:null
        if(tgt){
          dir.set(tgt.x-pos.x,(tgt.y+1.5)-pos.y,tgt.z-pos.z)
          const l=dir.length()
          if(l>.01)dir.multiplyScalar(1/l)
          else dir.copy(unitZ)
        }else{
          const owner=state?.players?.[pd.owner]
          dir.set(Math.sin(owner?.yaw||0),0,-Math.cos(owner?.yaw||0))
        }
        quat.setFromUnitVectors(unitZ,dir)
        scaleV.set(1.05,1.05,1.05)
        mat4.compose(pos,quat,scaleV)
        podMesh.setMatrixAt(pCount,mat4)
        const foe=me&&pd.team!==me.team
        if(foe)col.setRGB(1,.28,.24)
        else if(pd.mode===1)col.setRGB(1,.84,.36)
        else col.setRGB(.46,1,.84)
        podMesh.setColorAt(pCount,col)
        pCount++
      }
    }
    podMesh.count=pCount
    if(pCount>0){
      podMesh.instanceMatrix.needsUpdate=true
      if(podMesh.instanceColor)podMesh.instanceColor.needsUpdate=true
    }

    // 3. Razor-straight 3D DRAGOON pod muzzle beams
    let bmCount=0
    for(let i=podBeams.length-1;i>=0;i--){
      const bm=podBeams[i]
      bm.age+=dt
      if(bm.age>=bm.life){podBeams.splice(i,1);continue}
      if(bmCount>=MAX_POD_BEAMS)continue
      pos.set(bm.x0,bm.y0,bm.z0);end.set(bm.x1,bm.y1,bm.z1)
      dir.subVectors(end,pos)
      const len=dir.length()
      if(len<.1)continue
      dir.multiplyScalar(1/len)
      mid.lerpVectors(pos,end,.5)
      quat.setFromUnitVectors(unitZ,dir)
      const fade=1-bm.age/bm.life
      scaleV.set(fade*1.35,fade*1.35,len)
      mat4.compose(mid,quat,scaleV)
      beamMesh.setMatrixAt(bmCount,mat4)
      col.setRGB(bm.r*fade*1.4,bm.g*fade*1.4,bm.b*fade*1.4)
      beamMesh.setColorAt(bmCount,col)
      bmCount++
    }
    beamMesh.count=bmCount
    if(bmCount>0){
      beamMesh.instanceMatrix.needsUpdate=true
      if(beamMesh.instanceColor)beamMesh.instanceColor.needsUpdate=true
    }

    // 4. Pooled shatter / Just Guard / Back-Crit / pod explosion bursts
    let sCount=0
    for(let i=bursts.length-1;i>=0;i--){
      const b=bursts[i]
      b.age+=dt
      if(b.age>=b.life){bursts.splice(i,1);continue}
      if(sCount>=MAX_BURSTS)continue
      b.x+=b.vx*dt;b.y+=b.vy*dt;b.z+=b.vz*dt
      b.vx*=.92;b.vy*=.92;b.vz*=.92
      const fade=1-b.age/b.life
      pos.set(b.x,b.y,b.z)
      quat.setFromAxisAngle(unitZ,b.age*8+i)
      scaleV.setScalar(fade*1.6+.15)
      mat4.compose(pos,quat,scaleV)
      shardMesh.setMatrixAt(sCount,mat4)
      col.setRGB(b.r*fade*1.8,b.g*fade*1.8,b.b*fade*1.8)
      shardMesh.setColorAt(sCount,col)
      sCount++
    }
    shardMesh.count=sCount
    if(sCount>0){
      shardMesh.instanceMatrix.needsUpdate=true
      if(shardMesh.instanceColor)shardMesh.instanceColor.needsUpdate=true
    }

    // 5. Step-Cut cyan afterimage chevrons
    if(state?.players){
      for(let i=0;i<state.players.length;i++){
        const p=state.players[i]
        if(!p||p.vacant||p.hp<=0||!(p.evade>0))continue
        if(ghosts.length>=MAX_AFTERIMAGES)ghosts.shift()
        ghosts.push({x:p.x,y:p.y+1.4,z:p.z,vx:p.vx||0,vy:p.vy||0,vz:p.vz||0,age:0,life:.22})
      }
    }
    let gCount=0
    for(let i=ghosts.length-1;i>=0;i--){
      const gh=ghosts[i]
      gh.age+=dt
      if(gh.age>=gh.life){ghosts.splice(i,1);continue}
      if(gCount>=MAX_AFTERIMAGES)continue
      const spd=Math.hypot(gh.vx,gh.vy,gh.vz)
      if(spd>.1)dir.set(gh.vx/spd,gh.vy/spd,gh.vz/spd)
      else dir.copy(unitZ)
      quat.setFromUnitVectors(unitZ,dir)
      const fade=1-gh.age/gh.life
      pos.set(gh.x,gh.y,gh.z)
      scaleV.set(fade*1.6,fade*1.6,fade*1.3)
      mat4.compose(pos,quat,scaleV)
      ghostMesh.setMatrixAt(gCount,mat4)
      gCount++
    }
    ghostMesh.count=gCount
    if(gCount>0)ghostMesh.instanceMatrix.needsUpdate=true
  }
  function dispose(){
    reset()
    for(const m of [boltMesh,haloMesh,podMesh,beamMesh,shardMesh,ghostMesh]){
      m.geometry.dispose();m.material.dispose()
    }
    scene.remove(group)
  }
  return {update,reset,dispose}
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
  const combat2Pool=createCombat2Pool(scene)
  const bladeTrack=swipeRibbon(T,scene)
  const guardPoint=V(),endPoint=V(),liveAnchor=V(),bladeBase=V(),bladeTip=V()
  const data=scene.userData.armamentLights=uniforms(cap)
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
  const burstWingPorts=Array.from({length:8},V)
  let burstWingSeed=-1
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
  const columns=rig.group.children.filter(o=>o.name==='Colour ribbon')
  const remoteColumns=remoteRig.group.children.filter(o=>o.name==='Colour ribbon')
  const wingColumns=wingRig.group.children.filter(o=>o.name==='Colour ribbon')
  const ink=rig.group.getObjectByName('Light filaments')
  const remoteInk=remoteRig.group.getObjectByName('Light filaments')
  const wingInk=wingRig.group.getObjectByName('Light filaments')

  function clear(){
    bladeTrack.clear()
    trails.reset()
    combat2Pool.reset()
    remoteSockets.clear()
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
    wingData.strength.value=str*.72
    wingData.scale.value=scale
    wingRig.gain.value=gain*.92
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
      remoteColor.emit(kind,origin,dir,t,holdLen,seed,size*s,length)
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
    color.emit(kind,origin,dir,t,holdLen,seed,size*s,length)
    const band=columns[count++]
    if(!band.visible)return true
    const u=band.material.uniforms
    // Looking along the axis projects a wide fan onto the reticle. Scale scoped
    // veil aperture with zoom FOV so 2x-16x never washes out >50% of viewport height.
    const fovScale=scopedBeam?scopedFovScale():1
    u.aperture.value=inside?(kind==='veil'?(scopedBeam?.26*fovScale:.32):kind==='mint'?1.19:kind==='jade'?1.22:1):1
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
    wingColor.emit('jade',origin,dir,t,holdLen,seed,size*scale,length)
    const band=wingColumns[wingCount++]
    if(!band?.visible)return
    const u=band.material.uniforms
    if(enemy){
      u.edge.value.set(1,.08,.12)
      u.tint.value.set(1,.54,.38)
    }
    u.aperture.value=inside?.82:1
    u.span.value.x=u.origin.value.distanceTo(end)
    u.span.value.y=Math.min(1.42,u.span.value.y)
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

  function paint(e,t,p,getAnchor){
    const prime=e.type==='prime'
    // Weapon 3 (Striker Salvo) renders real 3D plasma-warhead missiles in fx-weapons.mjs.
    if(e.weapon===3)return false
    const pilot=getPilot?.(e.id)
    if(pilot&&!pilot.byName['ZGMF-X20A'])return false
    // The exterior uses the Studio trail. The cockpit has a separate
    // wrist path, so its two blades trace their own edges instead.
    if(e.weapon===1)return e.self&&e.type==='slash'&&(inside||!!pilot)
    if(!prime&&e.type!=='shot'&&e.type!=='burst'&&e.type!=='missile')return false
    const isRemote=!e.self
    // Track remote pilots firing Full Burst or DRAGOONs for Studio Wings of Light shaders.
    if(isRemote&&(e.weapon===4||e.weapon===6)&&remoteWingIds.size<4)remoteWingIds.add(e.id)
    // Bounded remote Studio volumetric pool (up to 6 concurrent remote pilots; gracefully
    // falls back to fx-weapons.mjs crisp 3D tapered beams — never flat 2D rings — when full).
    if(isRemote){
      if(!remoteActivePilots.has(e.id)&&remoteActivePilots.size>=REMOTE_PILOT_CAP)return false
      const needed=e.weapon===6?Math.min(8,e.limit-e.first):1
      if(remoteCount+needed>remoteCap&&!(e.weapon===4&&remoteCount<remoteCap))return false
      remoteActivePilots.add(e.id)
    }
    if(prime){
      const windup=arsenal[e.weapon]?.windup
      if(!windup||t>=windup||!p?.hp||p.guard||p.stow||p.weapon!==e.weapon)return true
      t-=windup
      launch(e,p,getAnchor)
    }else{
      const cutoff=e.scoped?.74:e.weapon===4?.78:e.weapon===8?.78:e.weapon===5?.72:e.weapon===6?.66:.47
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
            .addScaledVector(new T.Vector3(0,1,0),3.1-row*.78).addScaledVector(e.forward,.45-row*.25)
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

  function finish(me,t,getAnchor){
    combat2Pool.update(combat2StateRef,combat2EventsRef,me,t)
    const pilot=getPilot?.(me.id)
    if(pilot&&!pilot.byName['ZGMF-X20A'])return
    coatLights(pilot?.mat,data)
    // Activate sightMask in 3P free-aim as well as locked-on combat views.
    const aimed=me.target>=0||(!inside&&me.hp>0&&!me.stow)
    trails.draw(pilot,t,reduced,inside||!me.hp,aimed,camera.aspect)
    for(const rid of remoteWingIds){
      const rp=getPilot?.(rid)
      if(rp)remoteWings.draw(rp,t,false,camera.aspect)
    }
    if(!inside&&me.hp>0&&pilot?.mesh.visible&&pilot.byName['ZGMF-X20A']){
      const quiet=reduced||pilot.mesh.geometry===pilot.asset.lod[1]
      edges.draw(camera,pilot,me,t,scale,quiet)
    }
    const blades=me.hp>0&&me.weapon===1&&!me.guard&&!me.stow
    if(!inside||!blades||reduced)bladeTrack.clear()
    if(blades){
      const cue=pilot?.mesh.userData.cue
      const frozen=Boolean(cue?.stopped)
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
            bladeTrack.tick(hand,guardPoint,endPoint,t,active&&cue.elapsed>=0?cue.weight:0,false,frozen)
          }else bladeTrack.tick(hand,guardPoint,endPoint,t,0,true,frozen)
        }
        if(base&&tip&&base.distanceToSquared(tip)>.06)emit('rose',base,tip,.25+t,1.25+t,side==='R'?.6:-.6,1.09)
      }
    }
    color.flush()
    remoteColor.flush()
    wingColor.flush()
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
    combat2Pool.dispose()
    remoteWings.dispose()
    edges.dispose()
    rig.dispose()
    remoteRig.dispose()
    wingRig.dispose()
    if(scene.userData.armamentLights===data)delete scene.userData.armamentLights
  }
  return {clear,begin,paint,finish,dispose}
}
