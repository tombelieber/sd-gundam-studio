import * as T from 'three'
import fan from '../fans.json' with {type:'json'}
import { radiatorBatch } from '../photons.js'
import { ribbons } from '../stage/ribbons.js'
import { applyMotion } from './articulation.mjs'
import { lightRig } from './armament-optics-material.mjs'
import { sightMask } from './armament-sight.mjs'
import { resolveUnitCapabilities } from './unit-kit-resolver.mjs'

function hasWingOptics(pilot){
  const nodes=pilot?.byName
  if(!nodes)return false
  const caps=pilot.asset?.spec?.capabilities||resolveUnitCapabilities(pilot.mesh?.userData?.gear?.unitId??0)
  const wingNodes=caps?.wingEmission?.nodes
  if(Array.isArray(wingNodes)&&wingNodes.length){
    for(let i=0;i<wingNodes.length;i++)if(nodes[wingNodes[i]]&&/^Veil/.test(wingNodes[i]))return true
  }
  return Boolean(nodes['Veil0.L']&&nodes['Veil0.R'])
}

// The stage attaches four optical layers to each Veil hinge. Retain the
// meshes between respawns and copy the live matrices. The effects need no
// second skinned model, materials, layer switch on the main camera or GLB.
// Batched Wings of Light radiator slot: packs all 8 real Blender Veil0..3.L/R
// layers into 2 InstancedMeshes (+ optional merged stardust & fragments).
function vanes(scene,groupName='Pilot light',{lowLod=false,includeParticles=true}={}){
  const rig=lightRig(scene,groupName)
  const wings=[]
  for(const side of [-1,1]){
    for(let i=0;i<4;i++){
      const name='Veil'+i+(side>0?'.L':'.R')
      wings.push({name,side,i})
    }
  }
  const lamps=radiatorBatch(wings,new T.PerspectiveCamera(),{lowLod,includeParticles})
  for(const layer of lamps.meshes)rig.group.add(layer)
  rig.connect()
  const sight=sightMask()
  // Attach sightMask to ALL layers (sheet, spine, stardust, fragments)
  // so Wings of Light never obscure the reticle in any view.
  for(const layer of lamps.meshes){
    if(layer?.material?.uniforms)sight.attach(layer.material)
  }
  function clear(){lamps.clear()}
  function show(nodes,time,shock,quiet,aimed,aspect){
    sight.update(time,aimed,aspect)
    lamps.sample(time,nodes,quiet?0:shock,true,quiet)
    rig.gain.value=quiet?.65:.986
  }
  function dispose(){
    for(const layer of lamps.meshes)if(layer.isInstancedMesh)layer.dispose()
    rig.dispose()
  }
  return {show,clear,reset:sight.reset,dispose}
}

// The gallery samples whole clips. A live battle only needs the previous
// 0.226 s, even when a player joins mid-combo. Restrict the sampler to the
// two blade and eight carrier parent chains and keep it off the live bones.
function sampler(asset){
  const {links,motion,poses}=asset
  const needed=new Set(),bones=[],nodes={},clips={}
  for(const [i,[name]] of links.entries()){
    if(!/^(Bloom\.|Plume[0-3]\.)/.test(name))continue
    for(let j=i;j>=0;j=links[j][1]){
      needed.add(j)
      if(links[j][1]<0)break
    }
  }
  for(const [i,[name,parent]] of links.entries()){
    if(!needed.has(i))continue
    bones[i]=nodes[name]=new T.Object3D()
    bones[parent]?.add(bones[i])
  }
  for(const clip of ['Rose','Aurora']){
    const source=motion[clip]
    if(source)clips[clip]={...source,channels:source.channels.filter(c=>needed.has(c.i))}
  }
  function sample(clip,t){
    for(const i of needed){
      const b=bones[i],rest=poses.rest[i]
      b.position.copy(rest.p)
      b.quaternion.copy(rest.q)
      b.scale.copy(rest.s)
    }
    applyMotion(clips,bones,clip,t)
  }
  return {nodes,clips,sample}
}

// A pilot can lean or raise a wrist while a prerecorded trail is playing.
// Match the newest section to the posed attachment, then blend the change
// into the sampled ribbon, leaving its historical arc intact.
function seat(group,nodes,clip){
  const blade=clip==='Rose',point=new T.Vector3(),delta=new T.Vector3()
  for(const [i,mesh] of group.children.entries()){
    if(!mesh.visible)continue
    const side=i%2?'.L':'.R',row=i>>1
    const node=nodes[(blade?'Bloom':'Plume'+row)+side]
    if(!node)continue
    const pos=mesh.geometry.attributes.position
    const mid=(i%2?1:-1)*fan.flank[row]*fan.width[row]*(fan.profile.heelCentre-fan.offset)
    for(let edge=0;edge<2;edge++){
      if(blade)point.set(0,edge?3.12:.06,0)
      else point.set(mid+(edge?.094:-.094),fan.profile.heel,0)
      point.applyMatrix4(node.matrixWorld)
      delta.fromBufferAttribute(pos,edge).sub(point)
      for(let j=edge;j<pos.count;j+=2){
        const u=(j-edge)/(pos.count-2)
        point.fromBufferAttribute(pos,j).addScaledVector(delta,-((1-u)**2))
        pos.setXYZ(j,point.x,point.y,point.z)
      }
    }
  }
}

export function wingPool(scene,maxCount=4){
  const slots=Array.from({length:maxCount},()=>vanes(scene,'Remote wing light',{lowLod:true,includeParticles:false}))
  let used=0
  function clear(){
    for(let i=0;i<slots.length;i++)slots[i].clear()
    used=0
  }
  function draw(pilot,time,aimed=false,aspect=1){
    if(used>=slots.length||!pilot?.mesh.visible||!hasWingOptics(pilot))return false
    const cue=pilot.mesh.userData.cue
    const shock=Math.max(
      cue?.clip==='Aurora'?.864*Math.exp(-(((cue.time-1.156)/.087)**2)):
        cue?.clip==='Corona'?.64*Math.exp(-(((cue.time-1.297)/.083)**2)):0,
      pilot.mesh.userData.gear?.wol?.shock||0
    )
    slots[used++].show(pilot.byName,time,shock,true,aimed,aspect)
    return true
  }
  function dispose(){
    for(const s of slots)s.dispose()
  }
  return {clear,draw,dispose}
}

export function rigOptics(scene){
  const wings=vanes(scene),rig=lightRig(scene)
  const actor={}
  const strokes=ribbons(rig.group,null,actor)
  rig.connect()
  let asset,reader,epoch=0
  const edits={pathKey:()=>String(epoch),pose(){},release(){}}
  function clear(){
    wings.clear()
    strokes.draw('',0)
  }
  // Match the short pressure accents from the stage. Holding every
  // fragment at full flash would bleach the indigo folds between pulses.
  function pressure(cue){
    if(!cue)return 0
    const bell=(c,w)=>Math.exp(-(((cue.time-c)/w)**2))
    if(cue.clip==='Aurora')return .864*bell(1.156,.087)+.614*bell(3.08,.093)
    if(cue.clip==='Corona')return .64*bell(1.297,.083)+.674*bell(2.475,.096)+.284*bell(3.025,.079)
    return 0
  }
  function draw(pilot,time,quiet,cockpit,aimed,aspect,lowDetail=false){
    const nodes=pilot?.byName
    if(!pilot?.mesh.visible||!hasWingOptics(pilot)||cockpit){
      clear()
      return
    }
    const isHero=pilot.mesh.userData.isHero===true
    const budget=quiet||lowDetail||(!isHero&&pilot.mesh.geometry===pilot.asset.lod[1])
    const cue=pilot.mesh.userData.cue
    const wolShock=pilot.mesh.userData.gear?.wol?.shock||0
    wings.show(nodes,time,Math.max(pressure(cue),wolShock),budget,aimed,aspect)
    const clip=cue?.clip
    if(clip!=='Rose'||!pilot.asset.motion?.[clip]||quiet){
      strokes.draw('',0)
      return
    }
    if(asset!==pilot.asset){
      asset=pilot.asset
      reader=sampler(asset)
      epoch++
    }
    Object.assign(actor,reader)
    const action=actor.clips?.[clip]
    if(!action){
      strokes.draw('',0)
      return
    }
    const t=T.MathUtils.clamp(cue.time,0,action.duration)
    strokes.prepare(clip,t,edits)
    actor.nodes=nodes
    strokes.draw(clip,t)
    seat(rig.group,nodes,clip)
  }
  function dispose(){
    rig.dispose()
    wings.dispose()
  }
  return {clear,draw,reset:wings.reset,dispose}
}
