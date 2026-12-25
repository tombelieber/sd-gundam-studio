import * as T from 'three'
import { suit } from './model.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { coatLights } from './armament-optics-coat.mjs'
import { locomotion } from './locomotion.mjs'
import { floorAt } from './map.mjs'
import { uploadRange } from './zero-copy.mjs'
import { CROWD_MAX_DIST, CROWD_MIN_DIST, createCrowdSkinningManager } from './crowd-skinning.mjs'
import { createDamageVfxPool, resolveVfxBinding } from './vfx-blocks.mjs'
import { computeDamageState } from './status-registry.mjs'
import { LOD_CULLED, createSphereSlab, isWasmSimdActive } from './wasm-accel.mjs'
import { upgradeGeometryForWebGPU, disableAutoInstanceColor } from './tsl-helpers.mjs'

const WASM_CALLS_KEY=Symbol.for('sdg.arena.wasmCalls')
const SIMD_LOD_THRESHOLD=4
const bumpWasmCalls=()=>{globalThis[WASM_CALLS_KEY]=(globalThis[WASM_CALLS_KEY]||0)+1}

const {damp,clamp,smoothstep}=T.MathUtils
const turn=(a,b,f)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*f
const RIG_BUDGET=[12,18,24]
export const BASE_OPTIC_FOV=54
export const SCOPED_OPTIC_FOV_MAX=30
const BASE_HALF_FOV_TAN=Math.tan((BASE_OPTIC_FOV*Math.PI)/360)
export const MOBILE_RIVAL_MID_DIST=22
const MOBILE_HIGH_LOD_RIVAL_CAP=0
const PROXY_CAP=100

export function opticDistanceScale(fov=BASE_OPTIC_FOV){
  if(!Number.isFinite(fov)||fov<=0||fov>=BASE_OPTIC_FOV)return 1
  return clamp(Math.tan((fov*Math.PI)/360)/BASE_HALF_FOV_TAN,0.04,1)
}

export function selectSuitLod({menu=false,hero=false,quality=2,distance=0,fov=BASE_OPTIC_FOV,coarseMobile=false}={}){
  if(menu)return coarseMobile?1:0
  if(hero)return (quality===0||coarseMobile)?1:0
  const effectiveDist=distance*opticDistanceScale(fov)
  if(coarseMobile){
    if(effectiveDist<=MOBILE_RIVAL_MID_DIST)return quality===0?2:1
    return 3
  }
  return effectiveDist<(quality===2?16:8)?1:effectiveDist<(quality===2?58:42)?2:3
}

/**
 * Bake a compact static flight-pose silhouette geometry directly from the authored
 * Gundam lod[3] mesh so 100-pilot crowd overflow renders real mobile suits in one
 * InstancedMesh draw call (zero skinning, zero geometric placeholder primitives).
 */
export function buildSilhouetteGeometry(asset){
  const src=asset?.lod?.[3]||asset?.lod?.[2]||asset?.lod?.[1]||asset?.lod?.[0]
  const posAttr=src?.getAttribute?.('position')
  if(!posAttr||posAttr.count===0)return new T.BufferGeometry()
  const normAttr=src.getAttribute('normal')
  const colAttr=src.getAttribute('color')
  const skinAttr=src.getAttribute('skinIndex')
  const idxAttr=src.getIndex()

  const links=Array.isArray(asset.links)?asset.links:[]
  const bindPose=asset.poses?.bind||asset.poses?.rest||[]
  const flyPose=asset.poses?.fly||asset.poses?.rest||bindPose
  const bindWorld=[]
  const flyWorld=[]
  const skinMat=[]
  const normMat=[]
  const local=new T.Matrix4()
  const invBind=new T.Matrix4()
  const zeroP=new T.Vector3(0,0,0)
  const idQ=new T.Quaternion()
  const oneS=new T.Vector3(1,1,1)

  for(let i=0;i<links.length;i++){
    const parent=links[i][1]
    const bp=bindPose[i]
    local.compose(bp?.p??zeroP,bp?.q??idQ,bp?.s??oneS)
    const bw=parent>=0&&bindWorld[parent]?bindWorld[parent].clone().multiply(local):local.clone()
    bindWorld[i]=bw

    const fp=flyPose[i]??bp
    local.compose(fp?.p??zeroP,fp?.q??idQ,fp?.s??oneS)
    const fw=parent>=0&&flyWorld[parent]?flyWorld[parent].clone().multiply(local):local.clone()
    flyWorld[i]=fw

    invBind.copy(bw).invert()
    const sm=fw.clone().multiply(invBind)
    skinMat[i]=sm
    normMat[i]=new T.Matrix3().getNormalMatrix(sm)
  }

  const span=(asset.top??3.22)-(asset.bottom??0)
  const scale=span>1e-4?3.22/span:1
  const yLift=-(asset.bottom??0)*scale

  const srcCount=idxAttr?idxAttr.count:posAttr.count
  const remap=new Int32Array(posAttr.count).fill(-1)
  const uniqueSrc=[]
  const rawIdx=new Uint32Array(srcCount)
  for(let i=0;i<srcCount;i++){
    const orig=idxAttr?idxAttr.getX(i):i
    let mapped=remap[orig]
    if(mapped===-1){
      mapped=uniqueSrc.length
      remap[orig]=mapped
      uniqueSrc.push(orig)
    }
    rawIdx[i]=mapped
  }

  const uniqueCount=uniqueSrc.length
  const positions=new Float32Array(uniqueCount*3)
  const normals=new Float32Array(uniqueCount*3)
  const colors=new Uint8Array(uniqueCount*3)
  const v=new T.Vector3()
  const n=new T.Vector3()

  for(let i=0;i<uniqueCount;i++){
    const orig=uniqueSrc[i]
    const o3=i*3
    const boneIdx=skinAttr?skinAttr.getX(orig):0
    const sm=skinMat[boneIdx]
    const nm=normMat[boneIdx]

    v.set(posAttr.getX(orig),posAttr.getY(orig),posAttr.getZ(orig))
    if(sm)v.applyMatrix4(sm)
    positions[o3]=v.x*scale
    positions[o3+1]=v.y*scale+yLift
    positions[o3+2]=v.z*scale

    if(normAttr){
      n.set(normAttr.getX(orig),normAttr.getY(orig),normAttr.getZ(orig))
      if(nm)n.applyMatrix3(nm)
      if(n.lengthSq()>1e-10)n.normalize()
      else n.set(0,1,0)
    }else{
      n.set(0,1,0)
    }
    normals[o3]=n.x
    normals[o3+1]=n.y
    normals[o3+2]=n.z

    if(colAttr){
      colors[o3]=Math.round(clamp(colAttr.getX(orig),0,1)*255)
      colors[o3+1]=Math.round(clamp(colAttr.getY(orig),0,1)*255)
      colors[o3+2]=Math.round(clamp(colAttr.getZ(orig),0,1)*255)
    }else{
      colors[o3]=235
      colors[o3+1]=240
      colors[o3+2]=250
    }
  }

  const out=new T.BufferGeometry()
  out.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  out.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  out.setAttribute('color',new T.BufferAttribute(colors,3,true))
  const indices=uniqueCount<=65535?Uint16Array.from(rawIdx):rawIdx
  out.setIndex(new T.BufferAttribute(indices,1))
  out.computeBoundingSphere()
  return out
}

function distantProxies(scene,asset){
  const geo=buildSilhouetteGeometry(asset)
  const rt=globalThis.__ARENA_WEBGPU_RUNTIME__||null
  let mat
  if(rt){
    const {TSL,WebGPU}=rt
    upgradeGeometryForWebGPU(geo)
    mat=disableAutoInstanceColor(new WebGPU.MeshLambertNodeMaterial({vertexColors:false,emissive:0x0a101a}))
    let icNode=TSL.vec3(1,1,1)
    mat.colorNode=TSL.Fn((builder)=>{
      const c=TSL.attribute('color','vec3')
      const obj=builder.object
      if(obj?.instanceColor){
        const _cst=obj.userData._wgInstColorStorage||(obj.userData._wgInstColorStorage=new WebGPU.StorageBufferAttribute(obj.instanceColor.array,1))
        const cb=TSL.storage(_cst,'float',Math.max(obj.instanceColor.count*3,3)).toReadOnly()
        const bi=TSL.instanceIndex.mul(3)
        icNode=TSL.vec3(cb.element(bi),cb.element(bi.add(1)),cb.element(bi.add(2))).toVarying('vFormInstCol')
      }
      return TSL.pow(TSL.max(TSL.vec3(0.0),c),TSL.vec3(2.18))
    })()
    const nView=TSL.normalize(TSL.normalView)
    const vDir=TSL.normalize(TSL.positionView.negate())
    const crimsonRim=TSL.pow(TSL.max(TSL.float(1).sub(TSL.abs(TSL.dot(nView,vDir))),TSL.float(0)),TSL.float(3.2))
    mat.emissiveNode=TSL.Fn(()=>{
      const isEnemy=TSL.select(icNode.b.lessThan(0.5),TSL.float(1),TSL.float(0))
      return TSL.vec3(0.04,0.06,0.10).add(TSL.vec3(1.15,0.14,0.16).mul(crimsonRim.mul(isEnemy)))
    })()
  }else{
    mat=new T.MeshLambertMaterial({vertexColors:true,emissive:0x0a101a})
    mat.customProgramCacheKey=()=>'gundam-silhouette-rim'
    mat.onBeforeCompile=shader=>{
      shader.vertexShader='varying float vFormEnemy; varying vec3 vFormViewPos;\n'+shader.vertexShader
        .replace('#include <color_vertex>',`
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
          vColor = vec4( 1.0 );
        #endif
        vFormEnemy = 0.0;
        #ifdef USE_INSTANCING_COLOR
          if ( instanceColor.b < 0.5 ) vFormEnemy = 1.0;
        #endif
        #ifdef USE_COLOR
          vColor.rgb = pow( max( vec3( 0.0 ), color.rgb ), vec3( 2.18 ) );
        #endif
      `)
        .replace('#include <project_vertex>',`#include <project_vertex>
          vFormViewPos = -mvPosition.xyz;`)
      shader.fragmentShader='varying float vFormEnemy; varying vec3 vFormViewPos;\n'+shader.fragmentShader
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          if ( vFormEnemy > 0.5 ) {
            float cRim = pow( max( 1.0 - abs( dot( normalize( normal ), normalize( vFormViewPos ) ) ), 0.0 ), 3.2 );
            totalEmissiveRadiance += vec3( 1.15, 0.14, 0.16 ) * cRim;
          }`)
    }
  }
  const mesh=new T.InstancedMesh(geo,mat,PROXY_CAP)
  mesh.name='Distant pilots'
  mesh.userData.noReflection=true
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(PROXY_CAP*3),3).setUsage(T.DynamicDrawUsage)
  mesh.count=0
  mesh.visible=false
  mesh.frustumCulled=false
  scene.add(mesh)
  const dummy=new T.Object3D(),color=new T.Color()
  const allyColor=new T.Color(0xffffff),foeColor=new T.Color(0xff0000)
  let count=0
  return {
    begin(){count=0},
    push(p,enemy){
      if(count>=PROXY_CAP)return
      dummy.position.set(p.x,p.y,p.z)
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
        if(mesh.userData?._wgInstColorStorage)uploadRange(mesh.userData._wgInstColorStorage,count*3)
        else uploadRange(mesh.instanceColor,count*3)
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
  const {root,mesh}=rig
  let gestures=sortiePose(rig,asset)
  const motion=locomotion(rig,asset)
  const motionOpts={hero:false,reduced:false}
  let lastYaw=0,initialized=false,walk=0,air=0,tilt=0,run=0,spin=0,strafe=0,poseParity=0,pendingPoseDt=0,framesSincePose=0
  let damageVfxTimer=0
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
  function step(p,state,events,dt,t,distance,quality,hero,menu,weather,reduced,visible,hidden,coarseMobile=false,fov=BASE_OPTIC_FOV,minLod=0,skipPose=false,allowShadow=true,seatEvents=null){
    if(!p.hp){root.visible=false;initialized=false;poseParity=0;pendingPoseDt=0;framesSincePose=0;return}
    const mat=rig.mat
    let hadEvent=false
    const evList=seatEvents!==undefined&&seatEvents!==null?seatEvents:events
    for(let ei=0;ei<evList.length;ei++){
      const e=evList[ei]
      if(e&&(seatEvents!==null||(e.id===p.id||e.target===p.id))){
        hadEvent=true
        gestures.event(e,p,state.players,reduced)
      }
    }
    // Keep the view pilot's sockets alive behind the first-person camera.
    root.visible=visible
    mesh.visible=!hidden
    if(!visible){gestures.tick(p,dt);initialized=false;poseParity=0;pendingPoseDt=0;framesSincePose=0;return}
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
    const index=Math.max(minLod,selectSuitLod({menu,hero,quality,distance,fov,coarseMobile}))
    mesh.geometry=asset.lod[index]
    const castRigShadow=allowShadow&&(quality===2?(hero||(index<=2&&distance<26)):(coarseMobile?(hero&&menu):(hero||(index<=1&&distance<22))))
    mesh.castShadow=castRigShadow
    mesh.layers.set(0)
    root.userData.noReflection=!hero&&!menu&&(distance>38||p.y>16||(root.parent?.userData?.crowdPilots??0)>18)
    if(castRigShadow){mesh.layers.enable(1);root.layers.enable(1)}
    else{mesh.layers.disable(1);root.layers.disable(1)}
    if(!hero&&!menu&&moving&&wasInitialized){
      if(skipPose){
        framesSincePose++
        pendingPoseDt+=dt
        gestures.tick(p,dt)
        rig.translateOnly(p.x,p.y,p.z)
        return
      }
      if(coarseMobile&&distance>MOBILE_RIVAL_MID_DIST&&!hadEvent){
        poseParity++
        const skip=distance>38?((poseParity+p.id)%3!==0):(((poseParity+p.id)&1)===1)
        if(skip){
          framesSincePose++
          pendingPoseDt+=dt
          gestures.tick(p,dt)
          rig.translateOnly(p.x,p.y,p.z)
          return
        }
      }
    }
    framesSincePose=0
    rig.unfreezePose()
    const poseDt=dt+pendingPoseDt
    pendingPoseDt=0
    const {hit,pulse,glow}=moving
      ?gestures.animate(p,poseDt,t,false,0,0,0,0,0,reduced)
      :gestures.animate(p,poseDt,t,menu,run,tilt,walk,spin,air,reduced)
    if(moving){
      motionOpts.hero=hero
      motionOpts.reduced=reduced
      const wallSkid=motion.update(p,state,poseDt,t,motionOpts)
      if(hero)p.wallSkidScrape=wallSkid?.scrapeCue?wallSkid.intensity:0
      if(wallSkid?.scrapeCue&&!reduced&&rig.root.parent?.userData?.damageVfxPool){
        rig.root.parent.userData.damageVfxPool.spawnSpark(wallSkid.cx,wallSkid.cy,wallSkid.cz,'#ffd166',2)
      }
    }else if(hero&&p.wallSkidScrape){
      p.wallSkidScrape=0
    }
    mat.emissive.setRGB(hit*.87+glow*.03,hit*.38+pulse*.052,glow*.09+(p.invuln||0)*.03+pulse*.14)
    const dmgState=computeDamageState(p.hp??p.maxHp??450,p.maxHp??450,asset?.spec?.damageModel)
    const wear=Number.isFinite(p.damageWear)&&p.damageWear>0?p.damageWear:dmgState.wear
    if(mat.userData.uInstCondition?.value){
      mat.userData.uInstCondition.value.set(Math.min(1,hit),wear,Math.min(1,glow+(p.overdrive>0?0.8:0)),p.cloaked?0.75:0)
    }
    const partSparkActive=(rig.mesh.userData?.gear?.partBreakSubtrees?.sparkTimer??0)>0
    if(dmgState.sparks||dmgState.smoke||partSparkActive){
      damageVfxTimer-=dt
      if(damageVfxTimer<=0&&rig.root.parent?.userData?.damageVfxPool){
        damageVfxTimer=partSparkActive?0.09:0.14
        const poolVfx=rig.root.parent.userData.damageVfxPool
        const vents=asset?.spec?.sockets?.damageVents||['DamageVent0','DamageVent1']
        const ventNode=rig.byName[vents[0]]||rig.byName.Torso||rig.byName['ZGMF-X20A']
        const vx=ventNode?ventNode.matrixWorld.elements[12]:p.x
        const vy=ventNode?ventNode.matrixWorld.elements[13]:(p.y+1.8)
        const vz=ventNode?ventNode.matrixWorld.elements[14]:p.z
        const bind=resolveVfxBinding(asset?.spec,'damage')
        if(dmgState.sparks||partSparkActive)poolVfx.spawnSpark(vx,vy,vz,bind?.color||'#ffba52',partSparkActive?3:2)
        if(dmgState.smoke)poolVfx.spawnSmoke(vx,vy+0.25,vz,0.08)
      }
    }
    gestures.tick(p,dt)
    root.updateMatrixWorld(true)
  }
  function reset(){
    rig.unfreezePose()
    motion?.reset()
    root.visible=initialized=false
    lastYaw=walk=air=tilt=run=spin=strafe=poseParity=pendingPoseDt=framesSincePose=0
    gestures=sortiePose(rig,asset)
    mesh.userData.cue=null
    mesh.userData.gear=null
  }
  return {
    ...rig,step,reset,asset,seat:-1,
    get poseFrozen(){return rig.poseFrozen},
    get framesSincePose(){return framesSincePose},
    get wasInitialized(){return initialized},
    get lodIndex(){return asset.lod?asset.lod.indexOf(mesh.geometry):0},
    get mat(){return rig.mat},
    get enemy(){return rig.enemy},
  }
}

export function formation(scene,assets,options=null){
  // Bounded pool of compiled full skeletal rigs. Distant or overflow visible
  // pilots share a single instanced proxy draw call instead of building 100 rigs.
  const coarseMobile=!!options?.coarseMobile
  const pool=[]
  const bySeat=new Map()
  const crowdSkinning=createCrowdSkinningManager(scene)
  const damageVfxPool=createDamageVfxPool(scene)
  if(scene?.userData)scene.userData.damageVfxPool=damageVfxPool
  const firstAsset=()=>assets?.[0]||assets?.find?.(Boolean)||null
  const proxyByUnit=new Map()
  const ensureProxy=unitId=>{
    const asset=assets?.[unitId]
    const targetAsset=asset||firstAsset()
    if(!targetAsset)return null
    const key=asset?unitId:assets.indexOf(targetAsset)
    let px=proxyByUnit.get(key)
    if(!px){
      px=distantProxies(scene,targetAsset)
      proxyByUnit.set(key,px)
    }
    return px
  }
  const primarySeed=firstAsset()
  if(primarySeed)ensureProxy(Math.max(0,assets.indexOf(primarySeed)))
  const proxies={
    begin(){for(const px of proxyByUnit.values())px.begin()},
    push(p,enemy){
      const unitId=p.unit??0
      if(!assets?.[unitId])options?.ensureUnit?.(unitId)
      ensureProxy(unitId)?.push(p,enemy)
    },
    end(){for(const px of proxyByUnit.values())px.end()},
    clear(){for(const px of proxyByUnit.values())px.clear()},
    dispose(){for(const px of proxyByUnit.values())px.dispose();proxyByUnit.clear()}
  }
  let quality=2
  const view=new T.Frustum(),matrix=new T.Matrix4(),ball=new T.Sphere(new T.Vector3(),5),ndc=new T.Vector3()
  const candidates=[]
  const candidatePool=[]
  const chosen=new Set()
  const posePick=[]
  const posePickPool=[]
  const poseAllowed=new Set()
  const pushPosePick=(id,score)=>{
    const idx=posePick.length
    let slot=posePickPool[idx]
    if(!slot){slot={id:0,score:0};posePickPool[idx]=slot}
    slot.id=id;slot.score=score
    posePick.push(slot)
  }
  const EMPTY_EVENTS=[]
  const seatEventBuckets=Array.from({length:128},()=>[])
  let lastActiveUnitMask=-1
  const activeUnitList=[]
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
    if(cur&&cur.asset===asset){
      if(cur.enemy===enemy)return cur
      if(cur!==pool[0]){
        cur.setEnemy(enemy)
        return cur
      }
    }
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
      // First re-skin any idle rig of the same mobile suit in O(1) without
      // disposing skeletons or shield meshes (searching from the back so
      // pool[0]'s hero coatLights material stays untouched whenever possible).
      for(let i=pool.length-1;i>=0;i--){
        const r=pool[i]
        if(r.seat===-1&&r.asset===asset){
          r.setEnemy(enemy)
          free=r
          break
        }
      }
    }
    if(!free){
      // Fallback only when switching to a different mobile suit asset at full budget.
      let idleIdx=-1
      for(let i=pool.length-1;i>=0;i--){
        if(pool[i].seat===-1){idleIdx=i;break}
      }
      if(idleIdx>=0){
        const protectCoat=idleIdx===0&&scene.userData?.armamentLights
        pool[idleIdx].dispose()
        free=pilot(asset,enemy,coarseMobile)
        if(protectCoat&&!enemy)coatLights(free.mat,scene.userData.armamentLights)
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
    view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem)
    proxies.begin()
    crowdSkinning.begin()
    const players=state.players
    const budget=coarseMobile?Math.min(10,RIG_BUDGET[quality]??18):(RIG_BUDGET[quality]??18)
    const fov=Number.isFinite(camera?.fov)&&camera.fov>0?camera.fov:BASE_OPTIC_FOV
    const fovScale=opticDistanceScale(fov)
    const scopedOptic=!menu&&fov<=SCOPED_OPTIC_FOV_MAX
    let useSeatBuckets=false
    if(events.length>8){
      useSeatBuckets=true
      for(let ei=0;ei<events.length;ei++){
        const e=events[ei]
        if(!e)continue
        const a=e.id,b=e.target
        if(a>=0&&a<128)seatEventBuckets[a].push(e)
        if(b>=0&&b<128&&b!==a)seatEventBuckets[b].push(e)
      }
    }
    const eventsForSeat=id=>!useSeatBuckets?null:(id>=0&&id<128?seatEventBuckets[id]:EMPTY_EVENTS)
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
        const lod1=coarseMobile?MOBILE_RIVAL_MID_DIST:(quality===2?58:42)
        const lod2=120
        slab.cullAndLod(camera.position.x,camera.position.y,camera.position.z,lod0*lod0,lod1*lod1,lod2*lod2)
        bumpWasmCalls()
        const outDistSq=slab.outDistSq
        const outLod=slab.outLod
        for(let s=0;s<activeIndices.length;s++){
          const i=activeIndices[s]
          const p=players[i]
          const distance=Math.sqrt(outDistSq[s])
          const effectiveDist=distance*fovScale
          const hero=me.id===p.id
          const visible=menu||hero||outLod[s]!==LOD_CULLED
          if(!visible&&!hero){
            const existing=bySeat.get(i)
            if(existing)existing.step(p,state,events,dt,t,distance,quality,false,menu,weather,reduced,false,false,coarseMobile,fov,0,false,true,eventsForSeat(p.id))
            continue
          }
          const locked=p.id===me.target
          // Hysteresis keeps rigs from popping between full mesh and proxy at the boundary.
          const held=bySeat.has(p.id)?-8:0
          let rank
          if(hero)rank=-1e9
          else if(locked)rank=-1e6
          else if(scopedOptic){
            ndc.copy(ball.center).project(camera)
            rank=Math.hypot(ndc.x,ndc.y)*250+effectiveDist+held
          }else{
            rank=distance+held
          }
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
        const effectiveDist=distance*fovScale
        const hero=me.id===p.id
        const visible=menu||hero||view.intersectsSphere(ball)
        if(!visible&&!hero){
          const existing=bySeat.get(i)
          if(existing)existing.step(p,state,events,dt,t,distance,quality,false,menu,weather,reduced,false,false,coarseMobile,fov,0,false,true,eventsForSeat(p.id))
          continue
        }
        const locked=p.id===me.target
        // Hysteresis keeps rigs from popping between full mesh and proxy at the boundary.
        const held=bySeat.has(p.id)?-8:0
        let rank
        if(hero)rank=-1e9
        else if(locked)rank=-1e6
        else if(scopedOptic){
          ndc.copy(ball.center).project(camera)
          rank=Math.hypot(ndc.x,ndc.y)*250+effectiveDist+held
        }else{
          rank=distance+held
        }
        pushCandidate(p,distance,hero,visible,rank)
      }
    }
    if(candidates.length>4||(coarseMobile&&candidates.length>2)){
      candidates.sort((a,b)=>a.rank-b.rank)
    }
    chosen.clear()
    const highHz=dt>0&&dt<0.012
    const massiveCrowd=!coarseMobile&&!menu&&candidates.length>16
    const activeBudget=(massiveCrowd&&highHz)?Math.min(budget,12):budget
    const fullCount=Math.min(candidates.length,activeBudget)
    for(let i=0;i<fullCount;i++)chosen.add(candidates[i].p.id)
    for(const [seat,m] of bySeat){
      if(!chosen.has(seat))releaseRig(m)
    }
    if(typeof options?.onActiveUnits==='function'){
      let mask=0,bitCount=0
      const activeUnitCap=coarseMobile?3:8
      const addActiveUnit=uid=>{
        if(uid<0||uid>=31)return
        const bit=1<<uid
        if(mask&bit)return
        mask|=bit
        bitCount++
      }
      addActiveUnit(me?.unit??0)
      for(let i=0;i<fullCount;i++)addActiveUnit(candidates[i].p.unit??0)
      for(const m of bySeat.values()){
        const uid=assets.indexOf(m.asset)
        if(uid>=0)addActiveUnit(uid)
      }
      if(bitCount<activeUnitCap){
        for(let i=0;i<players.length&&bitCount<activeUnitCap;i++){
          const p=players[i]
          if(!p||p.vacant)continue
          addActiveUnit(p.unit??0)
        }
      }
      if(mask!==lastActiveUnitMask){
        lastActiveUnitMask=mask
        activeUnitList.length=0
        for(let u=0;u<31;u++){if(mask&(1<<u))activeUnitList.push(u)}
        options.onActiveUnits(activeUnitList)
      }
    }
    const mobileHighLodCap=scopedOptic?2:MOBILE_HIGH_LOD_RIVAL_CAP
    let mobileHighLodUsed=0
    let desktopLod1Used=0,desktopLod2Used=0,rigShadowsUsed=0
    if(scene?.userData)scene.userData.crowdPilots=menu?0:candidates.length
    const shadowBusy=Boolean(scene.userData?.shadowBusyFrame||scene.userData?.mirrorBusyFrame||scene.userData?.pacerBusyFrame)
    const crowded=!menu&&(highHz?fullCount>2:fullCount>10)
    const maxRivalPoses=coarseMobile?6:(highHz?(shadowBusy?0:2):6)
    poseAllowed.clear()
    if(crowded){
      posePick.length=0
      for(let i=0;i<fullCount;i++){
        const {p,hero,visible}=candidates[i]
        if(hero||!visible)continue
        if(p.id===me.target)continue
        const cur=bySeat.get(p.id)
        const minInterval=highHz?(i<10?1:3):(i<10?0:2)
        if(!cur||!cur.wasInitialized||cur.framesSincePose>=minInterval){
          pushPosePick(p.id,(cur?.wasInitialized?cur.framesSincePose:1000)-i*0.02)
        }
      }
      if(posePick.length>maxRivalPoses){
        posePick.sort((a,b)=>b.score-a.score)
        posePick.length=maxRivalPoses
      }
      for(let k=0;k<posePick.length;k++)poseAllowed.add(posePick[k].id)
    }
    for(let i=0;i<candidates.length;i++){
      const {p,distance,hero,visible}=candidates[i]
      const enemy=p.team!==me.team
      if(i>=fullCount){
        proxies.push(p,enemy)
        continue
      }
      const unitId=p.unit??0
      if(!assets?.[unitId])options?.ensureUnit?.(unitId)
      const asset=assets?.[unitId]||firstAsset()
      if(!asset){proxies.push(p,enemy);continue}
      const m=acquireRig(p.id,asset,enemy,budget)
      if(!m){
        proxies.push(p,enemy)
        continue
      }
      let minLod=(!hero&&!menu)?1:0
      if(coarseMobile&&!hero&&!menu){
        const wantLod=selectSuitLod({menu,hero,quality,distance,fov,coarseMobile})
        if(wantLod<=1){
          if(mobileHighLodUsed<mobileHighLodCap)mobileHighLodUsed++
          else minLod=2
        }else{
          minLod=2
        }
      }else if(massiveCrowd&&!hero){
        if(desktopLod1Used<3)desktopLod1Used++
        else if(desktopLod2Used<4){minLod=2;desktopLod2Used++}
        else minLod=3
      }
      const allowShadow=hero||rigShadowsUsed<(coarseMobile?2:(massiveCrowd?3:5))
      const lockedSkip=Boolean(massiveCrowd&&highHz&&shadowBusy&&p.id===me.target&&m.wasInitialized&&m.framesSincePose<1)
      const skipPose=lockedSkip||Boolean(crowded&&!hero&&p.id!==me.target&&visible&&m.wasInitialized&&!poseAllowed.has(p.id))
      m.step(p,state,events,dt,t,distance,quality,hero,menu,weather,reduced,visible,hero&&hideSelf,coarseMobile,fov,minLod,skipPose,allowShadow,eventsForSeat(p.id))
      if(massiveCrowd&&!hero&&p.id!==me.target&&!p.guard&&i>=6&&distance>28&&m.shields?.length){
        for(let si=0;si<m.shields.length;si++)m.shields[si].visible=false
      }
      if(!hero&&!menu&&visible&&globalThis.__ARENA_WEBGPU_RUNTIME__){
        const effDist=distance*fovScale
        const rigLod=m.lodIndex
        if(effDist>=CROWD_MIN_DIST&&effDist<=CROWD_MAX_DIST&&(rigLod===1||rigLod===2)){
          crowdSkinning.push(m,unitId,enemy,rigLod)
        }
      }
      if(!hero&&m.mesh.castShadow)rigShadowsUsed++
    }
    if(useSeatBuckets){
      for(let si=0;si<128;si++)if(seatEventBuckets[si].length)seatEventBuckets[si].length=0
    }
    proxies.end()
    crowdSkinning.end()
    damageVfxPool.step(dt)
  }
  function prepare(){
    const primary=firstAsset()
    const extraAssets=!coarseMobile?assets.slice(1).filter(Boolean):[]
    const primaryPairs=Math.max(1,5-extraAssets.length)
    for(let i=0;i<primaryPairs;i++){
      if(!primary)break
      const m=pilot(primary,false,coarseMobile)
      m.root.visible=false
      scene.add(m.root)
      pool.push(m)
    }
    for(let i=0;i<primaryPairs;i++){
      if(!primary)break
      const m=pilot(primary,true,coarseMobile)
      m.root.visible=false
      scene.add(m.root)
      pool.push(m)
    }
    for(let a=0;a<extraAssets.length;a++){
      if(extraAssets[a]===primary)continue
      for(const enemy of [false,true]){
        const m=pilot(extraAssets[a],enemy,coarseMobile)
        m.root.visible=false
        scene.add(m.root)
        pool.push(m)
      }
    }
    if(pool[0])coatLights(pool[0].mat,scene.userData.armamentLights)
    return pool[0]||null
  }
  function warmUnitAssets(){
    if(coarseMobile)return 0
    const primary=firstAsset()
    let added=0
    for(let u=0;u<assets.length;u++){
      const a=assets[u]
      if(!a||a===primary)continue
      for(const enemy of [false,true]){
        if(pool.some(r=>r&&r.asset===a&&r.enemy===enemy))continue
        const m=pilot(a,enemy,coarseMobile)
        m.root.visible=false
        scene.add(m.root)
        pool.push(m)
        added++
      }
    }
    return added
  }
  let flightRigsPrewarmed=false
  function prewarmFlightRigs(targetAllyCount=10,targetEnemyCount=0){
    const primary=firstAsset()
    if(flightRigsPrewarmed||coarseMobile||!primary)return []
    flightRigsPrewarmed=true
    const maxBudget=RIG_BUDGET[2]??24
    let curAlly=0,curEnemy=0
    for(let i=0;i<pool.length;i++){
      if(pool[i].asset===primary){
        if(pool[i].enemy===false)curAlly++
        else curEnemy++
      }
    }
    const created=[]
    while(curAlly<targetAllyCount&&pool.length<maxBudget){
      const m=pilot(primary,false,coarseMobile)
      m.root.visible=false
      scene.add(m.root)
      pool.push(m)
      created.push(m.root)
      curAlly++
    }
    while(curEnemy<targetEnemyCount&&pool.length<maxBudget){
      const m=pilot(primary,true,coarseMobile)
      m.root.visible=false
      scene.add(m.root)
      pool.push(m)
      created.push(m.root)
      curEnemy++
    }
    return created
  }
  function reset(){
    // Never discard compiled material variants when a pilot takes a seat
    // or switches modes. Clear match-specific gestures and motion instead.
    bySeat.clear()
    proxies.clear()
    crowdSkinning.clear()
    damageVfxPool.clear()
    for(const m of pool){m.seat=-1;m.reset()}
  }
  function anchor(id,name,out){
    const m=bySeat.get(id),a=m?.anchors[name]
    return a&&m.root.visible?a.getWorldPosition(out??new T.Vector3()):null
  }
  function evictAsset(asset,unitId=-1){
    if(!asset)return 0
    let removed=0
    for(let i=pool.length-1;i>=0;i--){
      const r=pool[i]
      if(r?.asset!==asset||r.seat>=0)continue
      if(i===0&&scene.userData?.armamentLights)continue
      r.dispose?.()
      pool.splice(i,1)
      removed++
    }
    if(unitId>=0&&proxyByUnit.has(unitId)){
      const px=proxyByUnit.get(unitId)
      px?.dispose?.()
      proxyByUnit.delete(unitId)
    }
    crowdSkinning.evictAsset(asset,unitId)
    return removed
  }
  return {
    update,prepare,warmUnitAssets,prewarmFlightRigs,prewarmCrowdMeshes:()=>crowdSkinning.prewarm(assets),
    inspectCrowd:()=>crowdSkinning.inspect(),
    reset,anchor,evictAsset,
    rigs:pool,
    pilot:id=>bySeat.get(id),
    setQuality(q){quality=q},
    clear(){
      bySeat.clear()
      proxies.dispose()
      crowdSkinning.dispose()
      damageVfxPool.dispose()
      for(const p of pool)p?.dispose()
      pool.length=0
    }
  }
}
