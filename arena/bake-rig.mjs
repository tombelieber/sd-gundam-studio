// Only the game-specific, quantized rigid mesh is distributed. Source GLBs,
// animation tracks, textures, review annotations and scene metadata stay local.
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
import { occlusion } from './occlusion.mjs'
import { padJsonHeader } from './zero-copy.mjs'
import { bakeActions } from './bake-motion.mjs'
import { bakePaint } from './bake-paint.mjs'
import { puppet } from '../motion-player.js'

const rigid = /^(ZGMF-X20A|Kite|Breaker|Helmet|Pelvis|Backpack|Shoulder|Upper arm|Elbow|Wrist|Set|Thigh|Knee|Ankle|Dorsal|Leaf\d|Fan\d|Skirt|Binder|Plume\d|Muzzle|Jet|Wing|Slide|Drone|Turbine|Saber|Blade|Petal|Bloom|Halo|Trim|Offset|Clasp|Guard)(\.[LR])?$/
const socket = /^(Core|(?:Port[0-3]|Rail)\.[LR])$/
const nameOf = o => o.userData?.name ?? o.name
const array = v => v.toArray().map(x => +x.toFixed(6))
function gather(model,animations) {
  // Include every keyed pivot, even the little linkage between a leaf and
  // its individual fins. Bone tracks use the loader's unique node names.
  const keyed=new Set(animations.flatMap(c=>c.tracks.map(t=>T.PropertyBinding.parseTrackName(t.name).nodeName)))
  const links = [], primitives = []
  function walk(o, parent) {
    if (o === model || ((rigid.test(nameOf(o))||socket.test(nameOf(o))||keyed.has(o.name)) && !o.isMesh)) {
      const link = {id: links.length, name: nameOf(o), parent, o}
      links.push(link)
      parent = link
    }
    if (o.isMesh && !o.material.name.startsWith('Light ')) {
      const stowed=Math.abs(o.matrixWorld.determinant())<1e-7
      primitives.push({node:o,id:parent.id,stowed})
    }
    for (const child of o.children) walk(child, parent)
  }
  walk(model, null)
  if (links.length > 254 || links.length < 4) throw Error('Unexpected joint count')
  return {links,primitives}
}
function frame(links) {
  return links.map(({o,parent})=>{
    if(o.parent===parent?.o)return [...array(o.position),...array(o.quaternion),...array(o.scale)]
    const mat = parent ? parent.o.matrixWorld.clone().invert().multiply(o.matrixWorld) : o.matrixWorld
    const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3()
    mat.decompose(p,q,s)
    if (!Number.isFinite(q.w))q.identity()
    return [...array(p),...array(q),...array(s)]
  })
}
function paint(m) {
  const color = m.color.clone().convertLinearToSRGB()
  const light = /Sensor|Optic|Core|Emitter|Lens|Beacon|LED|Glow|^Rose$|^Peach$/i.test(m.name) ? 1.5 :
    T.MathUtils.clamp(Math.max(...m.emissive.toArray()) * m.emissiveIntensity,0,2)
  return [...color.toArray().map(x=>Math.round(Math.min(x,1)*255)),Math.round(m.metalness*255),
    Math.round(m.roughness*255),Math.round(light*120)]
}
// Collapse seams only within a material and a single mechanical link.
// Keep normals at shared angular creases and keep tiny coloured details at full resolution.
function geometry(primitives) {
  const positions = [], normals = [], colors = [], joints = [], indices = [], hidden=[]
  let top=-Infinity,bottom=Infinity
  for (const {node,id,stowed} of primitives) {
    const g = node.geometry.clone().applyMatrix4(node.matrixWorld)
    const {position:p,normal:n} = g.attributes
    const finish=paint(node.material)
    const first = joints.length
    for(let i=0;i<p.count;i++){
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i)
      if(!stowed){top=Math.max(top,y);bottom=Math.min(bottom,y)}
      if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>=31.99)throw Error('Model outside packing range')
      positions.push(x,y,z)
      normals.push(Math.round(n.getX(i)*127),Math.round(n.getY(i)*127),Math.round(n.getZ(i)*127))
      colors.push(...finish)
      joints.push(id)
      hidden.push(+stowed)
    }
    if(g.index)for(const index of g.index.array)indices.push(first+index)
    else for(let i=0;i<p.count;i++)indices.push(first+i)
  }
  const xyz = Float32Array.from(positions)
  const src = Uint32Array.from(indices)
  const [mid] = MeshoptSimplifier.simplify(src,xyz,3,Math.floor(src.length*.25/3)*3,.003,['Permissive','Prune'])
  const [far] = MeshoptSimplifier.simplify(src,xyz,3,Math.floor(src.length*.052/3)*3,.018,['Permissive','Prune'])
  const [remote] = MeshoptSimplifier.simplify(src,xyz,3,Math.floor(src.length*.02/3)*3,.035,['Permissive','Prune'])
  // Never weld across two independently animated rigid regions. Such
  // triangles stretch apart when a far-away pilot moves an arm or wing.
  for(const tier of [mid,far,remote]){
    for(let i=0;i<tier.length;i+=3){
      if(joints[tier[i]]!==joints[tier[i+1]]||joints[tier[i]]!==joints[tier[i+2]])throw Error('Cross-joint face at '+i)
    }
  }
  const buffers=[Int16Array.from(xyz,x=>Math.round(x*1024)),Int8Array.from(normals),Uint8Array.from(colors),
    Uint8Array.from(joints),src,mid,far,remote.length ? remote : far,occlusion(xyz,normals,src,hidden)]
  return {bottom,top,buffers}
}

export async function bakeRig(path) {
  await MeshoptSimplifier.ready
  const {scene,animations} = await new GLTFLoader().parseAsync(new Uint8Array(fs.readFileSync(path)).buffer,'')
  const shellPaint=bakePaint(scene)
  const actor=puppet(scene,animations)
  actor.sample('Crosslight',0)
  const {links,primitives}=gather(scene,animations)
  const rest=frame(links)
  // Bind both weapons at full size. The actual clip scales the inactive
  // mount down to a point, which is unsuitable as an inverse bind matrix.
  const mounts=links.filter(({o})=>Math.abs(o.scale.x*o.scale.y*o.scale.z)<1e-7)
    .map(({o})=>[o,o.scale.clone()])
  for(const [o] of mounts)o.scale.setScalar(1)
  scene.updateMatrixWorld(true)
  const poses={rest,bind:frame(links)}
  const {top,bottom,buffers}=geometry(primitives)
  for(const [o,scale] of mounts)o.scale.copy(scale)
  for(const [label,clip,t] of [['aim','Crosslight',1.22],['fly','Comet',1.21],['idle','Float',0],['guard','Aegis',1.64],
    ['ready','Rose',3.31],['draw','Rose',.835],['right','Rose',1.035],['follow','Rose',1.26],
    ['check','Rose',2.08],['left','Rose',2.295],['counter','Rose',2.535],['burst','Corona',2.555],['rescue','Rescue',1.21],['recoil','Crosslight',1.30]]){
    if(!actor.clips[clip])continue
    actor.sample(clip,t)
    const pose=frame(links)
    if(!pose.every(p=>p.every(Number.isFinite)))throw Error('Invalid bind at '+clip)
    poses[label]=pose
  }
  const motion=bakeActions(actor,()=>frame(links),rest,links.map(l=>l.parent?.id??-1))
  const manifest={version:3,shellPaint,top,bottom,poses,motion,links:links.map(l=>[l.name,l.parent?.id??-1]),counts:buffers.map(b=>b.length)}
  const header=Buffer.from(padJsonHeader(JSON.stringify(manifest)))
  const len=Buffer.alloc(4)
  len.writeUInt32LE(header.length)
  const data=Buffer.concat([len,header,...buffers.map(b=>Buffer.from(b.buffer))])
  const packed=gzipSync(data,{level:6})
  console.log('Arena rig',links.length,'joints',manifest.counts.slice(4,8).map(n=>n/3),'triangles',packed.length,'bytes')
  return packed
}
