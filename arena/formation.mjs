import * as T from 'three'
import { suit } from './model.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { coatLights } from './armament-optics-coat.mjs'
import { locomotion } from './locomotion.mjs'
import { floorAt } from './map.mjs'
import { uploadRange } from './zero-copy.mjs'
import { LOD_CULLED, createSphereSlab, isWasmSimdActive } from './wasm-accel.mjs'

const WASM_CALLS_KEY=Symbol.for('sdg.arena.wasmCalls')
const SIMD_LOD_THRESHOLD=4
const bumpWasmCalls=()=>{globalThis[WASM_CALLS_KEY]=(globalThis[WASM_CALLS_KEY]||0)+1}

const {damp,clamp,smoothstep}=T.MathUtils
const turn=(a,b,f)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*f
const RIG_BUDGET=[12,18,24]
export const MOBILE_RIVAL_MID_DIST=22
export const MOBILE_RIVAL_PROXY_DIST=75
const PROXY_CAP=100

export function selectSuitLod({menu=false,hero=false,quality=2,distance=0,coarseMobile=false}={}){
  if(menu)return coarseMobile?1:0
  if(hero)return (quality===0||coarseMobile)?1:0
  if(coarseMobile){
    if(distance<=MOBILE_RIVAL_MID_DIST)return quality===0?2:1
    return distance<=42?2:3
  }
  return distance<(quality===2?16:8)?1:distance<(quality===2?58:42)?2:3
}

function distantProxies(scene){
  const geo=new T.OctahedronGeometry(1.15,0)
  geo.scale(.92,1.65,.62)
  const mat=new T.MeshBasicMaterial({color:0xffffff})
  const mesh=new T.InstancedMesh(geo,mat,PROXY_CAP)
  mesh.name='Distant pilots'
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(PROXY_CAP*3),3).setUsage(T.DynamicDrawUsage)
  mesh.count=0
  mesh.visible=false
  mesh.frustumCulled=false
  scene.add(mesh)
  const dummy=new T.Object3D(),color=new T.Color()
  const allyColor=new T.Color(0x7beeff),foeColor=new T.Color(0xff6b5c)
  let count=0
  return {
    begin(){count=0},
    push(p,enemy){
      if(count>=PROXY_CAP)return
      dummy.position.set(p.x,p.y+1.65,p.z)
      dummy.rotation.set(0,Math.PI-p.yaw,0)
      dummy.scale.setScalar(1)
      dummy.updateMatrix()
      mesh.setMatrixAt(count,dummy.matrix)
      color.copy(enemy?foeColor:allyColor)
      mesh.setColorAt(count++,color)
    },
    end(){
      mesh.count=count
      mesh.visible=count>0
      if(count>0){
        uploadRange(mesh.instanceMatrix,count*16)
        uploadRange(mesh.instanceColor,count*3)
      }
    },
    clear(){count=0;mesh.count=0;mesh.visible=false},
    dispose(){
      mesh.removeFromParent()
      mesh.dispose()
      geo.dispose()
      mat.dispose()
    }
  }
}

function pilot(asset,enemy,coarseMobile=false){
  const rig=suit(asset,enemy,{coarseMobile})
  const {root,mesh,mat}=rig
  let gestures=sortiePose(rig,asset)
  const motion=locomotion(rig,asset)
  const motionOpts={hero:false,reduced:false}
  let lastYaw=0,initialized=false,walk=0,air=0,tilt=0,run=0,spin=0,strafe=0,poseParity=0,pendingPoseDt=0
  const base=mesh.position.y
  function displayPose(p,state,dt,t,menu,sway){
    root.position.set(p.x,p.y,p.z)
    if(!initialized){lastYaw=p.yaw;initialized=true}
    const change=Math.sin(p.yaw-lastYaw)
    lastYaw=turn(lastYaw,p.yaw,menu?1:1-Math.exp(-dt*20))
    const speed=Math.hypot(p.vx,p.vz)
    const flying=menu||p.dashing||p.y>floorAt(p.x,p.z,0,state.damageChunks,p.y,3.2,state.airspace)+.25
    const drift=clamp((p.vx*Math.cos(p.yaw)+p.vz*Math.sin(p.yaw))/18,-1,1)
    air=damp(air,+flying,10,dt)
    tilt=damp(tilt,menu?0:clamp(speed/34,0,1)*air,8,dt)
    strafe=damp(strafe,drift,10,dt)
    spin=damp(spin,clamp(change*1.8,-.57,.57),10,dt)
    run=damp(run,Math.min(speed/9,1)*(1-air),10,dt)
    walk+=dt*Math.min(16,speed*1.5)
    const roll=Math.sin(walk)
    root.rotation.set(-p.pitch*(.15+.62*tilt)+.27*tilt+run*.12,
      Math.PI-lastYaw,strafe*.3+spin*.62-roll*.045*run,'YXZ')
    mesh.position.y=base+(menu?.05*sway:.045*sway*air)+Math.abs(roll)*run*.08+.06*Number(p.shield>0)
    if(menu){
      root.position.x+=.04*Math.sin(t*1.29)
      root.rotateZ(.032*Math.cos(t*.88))
      root.rotateX(.019*Math.sin(t*1.48))
    }
  }
  function step(p,state,events,dt,t,distance,quality,hero,menu,weather,reduced,visible,hidden,coarseMobile=false){
    if(!p.hp){root.visible=false;initialized=false;poseParity=0;pendingPoseDt=0;return}
    let hadEvent=false
    for(const e of events){
      if(e&&(e.id===p.id||e.target===p.id))hadEvent=true
      gestures.event(e,p,state.players,reduced)
    }
    // Keep the view pilot's sockets alive behind the first-person camera.
    root.visible=visible
    mesh.visible=!hidden
    if(!visible){gestures.tick(p,dt);initialized=false;poseParity=0;pendingPoseDt=0;return}
    const sway=Math.sin(t*2.1+p.id)
    const moving=motion&&!menu
    const wasInitialized=initialized
    if(moving){
      if(!initialized)motion.reset()
      initialized=true
    }else{
      motion?.reset()
      displayPose(p,state,dt,t,menu,sway)
    }
    if(mat.userData.paintHero)mat.userData.paintHero.value=hero
    const moon=smoothstep(weather.night,.69,1)
    const low=menu?1:Math.max(0,1-Math.abs(p.y)*.13)
    mat.userData.edgeLight.value.set(moon+.39*weather.cloud,
      smoothstep(weather.night,.46,.68),(.2+.17*moon)*low*(1+.12*sway))
    mesh.userData.isHero=hero
    const index=selectSuitLod({menu,hero,quality,distance,coarseMobile})
    mesh.geometry=asset.lod[index]
    mesh.castShadow=quality===2?index<=2&&distance<48:(coarseMobile?hero:(index<=1&&distance<38))
    if(coarseMobile&&!hero&&!menu&&moving&&wasInitialized&&distance>MOBILE_RIVAL_MID_DIST&&!hadEvent){
      poseParity++
      const skip=distance>38?((poseParity+p.id)%3!==0):(((poseParity+p.id)&1)===1)
      if(skip){
        pendingPoseDt+=dt
        root.position.set(p.x,p.y,p.z)
        gestures.tick(p,dt)
        return
      }
    }
    const poseDt=dt+pendingPoseDt
    pendingPoseDt=0
    const {hit,pulse,glow}=moving
      ?gestures.animate(p,poseDt,t,false,0,0,0,0,0,reduced)
      :gestures.animate(p,poseDt,t,menu,run,tilt,walk,spin,air,reduced)
    if(moving){
      motionOpts.hero=hero
      motionOpts.reduced=reduced
      motion.update(p,state,poseDt,t,motionOpts)
    }
    mat.emissive.setRGB(hit*.87+glow*.03,hit*.38+pulse*.052,glow*.09+p.invuln*.03+pulse*.14)
    gestures.tick(p,dt)
    root.updateMatrixWorld(true)
  }
  function reset(){
    motion?.reset()
    root.visible=initialized=false
    lastYaw=walk=air=tilt=run=spin=strafe=poseParity=pendingPoseDt=0
    gestures=sortiePose(rig,asset)
    mesh.userData.cue=null
    mesh.userData.gear=null
  }
  return {...rig,step,reset,asset,enemy,seat:-1}
}

export function formation(scene,assets,options=null){
  // Bounded pool of compiled full skeletal rigs. Distant or overflow visible
  // pilots share a single instanced proxy draw call instead of building 100 rigs.
  const coarseMobile=!!options?.coarseMobile
  const pool=[]
  const bySeat=new Map()
  const proxies=distantProxies(scene)
  let quality=2
  const view=new T.Frustum(),matrix=new T.Matrix4(),ball=new T.Sphere(new T.Vector3(),5)
  const candidates=[]
  const candidatePool=[]
  const chosen=new Set()
  const pushCandidate=(p,distance,hero,visible,rank)=>{
    const idx=candidates.length
    let slot=candidatePool[idx]
    if(!slot){
      slot={p:null,distance:0,hero:false,visible:false,rank:0}
      candidatePool[idx]=slot
    }
    slot.p=p
    slot.distance=distance
    slot.hero=hero
    slot.visible=visible
    slot.rank=rank
    candidates.push(slot)
  }
  let sphereSlab=null
  const activeIndices=[]
  function ensureSphereSlab(minCount){
    if(!isWasmSimdActive())return null
    if(!sphereSlab||sphereSlab.backend!=='wasm-simd'||sphereSlab.capacity<minCount){
      sphereSlab=createSphereSlab(Math.max(minCount,128))
    }
    return sphereSlab
  }

  function releaseRig(m){
    if(!m)return
    if(m.seat>=0&&bySeat.get(m.seat)===m)bySeat.delete(m.seat)
    m.seat=-1
    if(m.root.visible)m.reset()
  }

  function acquireRig(seat,asset,enemy,budget){
    const cur=bySeat.get(seat)
    if(cur&&cur.asset===asset&&cur.enemy===enemy)return cur
    if(cur)releaseRig(cur)
    let free=null
    for(let i=0;i<pool.length;i++){
      const r=pool[i]
      if(r.seat===-1&&r.asset===asset&&r.enemy===enemy){free=r;break}
    }
    if(!free&&pool.length<budget){
      free=pilot(asset,enemy,coarseMobile)
      free.root.visible=false
      scene.add(free.root)
      pool.push(free)
    }
    if(!free){
      // Reuse any idle slot with matching or recreated variant.
      let idleIdx=-1
      for(let i=0;i<pool.length;i++){
        if(pool[i].seat===-1){idleIdx=i;break}
      }
      if(idleIdx>=0){
        pool[idleIdx].dispose()
        free=pilot(asset,enemy,coarseMobile)
        scene.add(free.root)
        pool[idleIdx]=free
      }
    }
    if(!free)return null
    free.reset()
    free.seat=seat
    bySeat.set(seat,free)
    return free
  }

  function update(state,events,me,dt,t,camera,menu=false,hideSelf=false,weather={night:0,cloud:0},reduced=false){
    view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    proxies.begin()
    const players=state.players
    const budget=coarseMobile?Math.min(10,RIG_BUDGET[quality]??18):(RIG_BUDGET[quality]??18)
    candidates.length=0
    const slab=players.length>=SIMD_LOD_THRESHOLD?ensureSphereSlab(players.length):null
    if(slab){
      activeIndices.length=0
      const cx=slab.cx,cy=slab.cy,cz=slab.cz,cr=slab.cr
      for(let i=0;i<players.length;i++){
        const p=players[i]
        if(!p||p.vacant||p.distant||!p.hp){
          const existing=bySeat.get(i)
          if(existing)releaseRig(existing)
          continue
        }
        const s=activeIndices.length
        activeIndices.push(i)
        cx[s]=p.x;cy[s]=p.y+1.6;cz[s]=p.z;cr[s]=5
      }
      if(activeIndices.length>0){
        slab.count=activeIndices.length
        slab.setPlanes(view.planes)
        const lod0=coarseMobile?MOBILE_RIVAL_MID_DIST:(quality===2?16:8)
        const lod1=coarseMobile?42:(quality===2?58:42)
        const lod2=coarseMobile?MOBILE_RIVAL_PROXY_DIST:120
        slab.cullAndLod(camera.position.x,camera.position.y,camera.position.z,lod0*lod0,lod1*lod1,lod2*lod2)
        bumpWasmCalls()
        const outDistSq=slab.outDistSq
        const outLod=slab.outLod
        for(let s=0;s<activeIndices.length;s++){
          const i=activeIndices[s]
          const p=players[i]
          const distance=Math.sqrt(outDistSq[s])
          const hero=me.id===p.id
          const visible=menu||hero||outLod[s]!==LOD_CULLED
          if(!visible&&!hero){
            const existing=bySeat.get(i)
            if(existing)existing.step(p,state,events,dt,t,distance,quality,false,menu,weather,reduced,false,false)
            continue
          }
          if(coarseMobile&&!menu&&!hero&&distance>MOBILE_RIVAL_PROXY_DIST){
            const existing=bySeat.get(i)
            if(existing)releaseRig(existing)
            proxies.push(p,p.team!==me.team)
            continue
          }
          const locked=p.id===me.target
          const held=bySeat.has(p.id)?-8:0
          const rank=hero?-1e9:locked?-1e6:distance+held
          pushCandidate(p,distance,hero,visible,rank)
        }
      }
    }else{
      for(let i=0;i<players.length;i++){
        const p=players[i]
        if(!p||p.vacant||p.distant||!p.hp){
          const existing=bySeat.get(i)
          if(existing)releaseRig(existing)
          continue
        }
        ball.center.set(p.x,p.y+1.6,p.z)
        const distance=ball.center.distanceTo(camera.position)
        const hero=me.id===p.id
        const visible=menu||hero||view.intersectsSphere(ball)
        if(!visible&&!hero){
          const existing=bySeat.get(i)
          if(existing)existing.step(p,state,events,dt,t,distance,quality,false,menu,weather,reduced,false,false)
          continue
        }
        if(coarseMobile&&!menu&&!hero&&distance>MOBILE_RIVAL_PROXY_DIST){
          const existing=bySeat.get(i)
          if(existing)releaseRig(existing)
          proxies.push(p,p.team!==me.team)
          continue
        }
        const locked=p.id===me.target
        // Hysteresis keeps rigs from popping between full mesh and proxy at the boundary.
        const held=bySeat.has(p.id)?-8:0
        const rank=hero?-1e9:locked?-1e6:distance+held
        pushCandidate(p,distance,hero,visible,rank)
      }
    }
    if(candidates.length>budget){
      candidates.sort((a,b)=>a.rank-b.rank)
    }
    chosen.clear()
    const fullCount=Math.min(candidates.length,budget)
    for(let i=0;i<fullCount;i++)chosen.add(candidates[i].p.id)
    for(const [seat,m] of bySeat){
      if(!chosen.has(seat))releaseRig(m)
    }
    for(let i=0;i<candidates.length;i++){
      const {p,distance,hero,visible}=candidates[i]
      const enemy=p.team!==me.team
      if(i>=fullCount){
        proxies.push(p,enemy)
        continue
      }
      const asset=assets[p.role]||assets[0]
      const m=acquireRig(p.id,asset,enemy,budget)
      if(!m){
        proxies.push(p,enemy)
        continue
      }
      m.step(p,state,events,dt,t,distance,quality,hero,menu,weather,reduced,visible,hero&&hideSelf,coarseMobile)
    }
    proxies.end()
  }
  function prepare(){
    for(const enemy of [false,false,true]){
      const m=pilot(assets[0],enemy,coarseMobile)
      m.root.visible=false
      scene.add(m.root)
      pool.push(m)
    }
    coatLights(pool[0].mat,scene.userData.armamentLights)
    return pool[0]
  }
  function reset(){
    // Never discard compiled material variants when a pilot takes a seat
    // or switches modes. Clear match-specific gestures and motion instead.
    bySeat.clear()
    proxies.clear()
    for(const m of pool){m.seat=-1;m.reset()}
  }
  function anchor(id,name,out){
    const m=bySeat.get(id),a=m?.anchors[name]
    return a&&m.root.visible?a.getWorldPosition(out??new T.Vector3()):null
  }
  return {
    update,prepare,reset,anchor,
    pilot:id=>bySeat.get(id),
    setQuality(q){quality=q},
    clear(){
      bySeat.clear()
      proxies.dispose()
      for(const p of pool)p?.dispose()
      pool.length=0
    }
  }
}
