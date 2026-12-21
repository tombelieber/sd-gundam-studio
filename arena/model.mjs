import * as T from 'three'
import {setSortBounds} from './sort-bounds.mjs'
import fan from '../fans.json' with {type:'json'}
import silhouette from '../parts/silhouette.json' with {type:'json'}
import { layer } from '../stage/effects.js'
import { irises } from '../stage/iris.js'
import {integrateExhibit} from './sortie-enamel.mjs'
import { rigPaint } from './rig-paint.mjs'
import { decodeMotion } from './articulation.mjs'
import { createArenaSlab, dequantizeInt16, viewTypedArray } from './zero-copy.mjs'

export async function readRig(url, signal) {
  const res = await fetch(url, signal ? { signal, priority: 'high' } : { priority: 'high' })
  if (!res.ok) throw Object.assign(Error(`Model unavailable (HTTP ${res.status})`), { status: res.status })
  const data = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const n = new DataView(data).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n)))
  if(head.version!==2&&head.version!==3)throw Error('Model version mismatch')
  let offset = n+4
  const [position,normal,paint,rig,t0,t1,t2,t3,cavityView] = [Int16Array,Int8Array,Uint8Array,Uint8Array,
    Uint32Array,Uint32Array,Uint32Array,Uint32Array,Uint8Array].map((Type,i)=>{
    const start = offset
    offset+=head.counts[i]*Type.BYTES_PER_ELEMENT
    return viewTypedArray(Type,data,start,head.counts[i])
  })
  if(offset!==data.byteLength)throw Error('Incomplete model')
  const vCount = rig.length
  const { views: [posF32, normI8, colors, finish, indices, weights, cavity, s0, s1, s2, s3] } = createArenaSlab([
    [Float32Array, position.length],
    [Int8Array, normal.length],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 4],
    [Uint8Array, vCount * 4],
    [Uint8Array, cavityView.length],
    [Uint32Array, t0.length],
    [Uint32Array, t1.length],
    [Uint32Array, t2.length],
    [Uint32Array, t3.length]
  ])
  dequantizeInt16(position, posF32, 1 / 1024)
  normI8.set(normal)
  cavity.set(cavityView)
  s0.set(t0); s1.set(t1); s2.set(t2); s3.set(t3)
  for (let i = 0, c3 = 0, p6 = 0, k4 = 0; i < vCount; i++, c3 += 3, p6 += 6, k4 += 4) {
    indices[k4] = rig[i]
    weights[k4] = 255
    colors[c3] = paint[p6]
    colors[c3 + 1] = paint[p6 + 1]
    colors[c3 + 2] = paint[p6 + 2]
    finish[c3] = paint[p6 + 3]
    finish[c3 + 1] = paint[p6 + 4]
    finish[c3 + 2] = paint[p6 + 5]
  }
  const attrs={
    ...rigPaint(head,position,rig,paint),
    cavity:new T.BufferAttribute(cavity,1,true),
    position:new T.BufferAttribute(posF32,3),
    normal:new T.BufferAttribute(normI8,3,true),
    color:new T.BufferAttribute(colors,3,true),
    finish:new T.BufferAttribute(finish,3,true),
    skinIndex:new T.BufferAttribute(indices,4),
    skinWeight:new T.BufferAttribute(weights,4,true)
  }
  head.hasFinish=!!head.shellPaint&&head.links.some(([name])=>name==='ZGMF-X20A')
  delete head.shellPaint
  const lod=[s0,s1,s2,s3].map(arr=>{
    const g=new T.BufferGeometry()
    for(const [key,attr] of Object.entries(attrs))g.setAttribute(key,attr)
    g.setIndex(new T.BufferAttribute(arr,1))
    return g
  })
  const poses={}
  for(const [name,pose] of Object.entries(head.poses)){
    poses[name]=pose.map(v=>({
      p:new T.Vector3().fromArray(v),q:new T.Quaternion().fromArray(v,3).normalize(),s:new T.Vector3().fromArray(v,7)
    }))
  }
  return {...head,lod,poses,motion:decodeMotion(head.motion)}
}

// Preserve the per-piece metal, clear lacquer and glowing optics in one rigid
// draw. Only the enemy's cobalt panels change hue for identification.
export function enamel(enemy,coated=false) {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.43,metalness:.45,envMapIntensity:1.25})
  const edgeLight={value:new T.Vector3()}
  mat.userData.edgeLight=edgeLight
  if(coated)mat.userData.paintHero={value:false}
  mat.customProgramCacheKey=()=>enemy?'crimson':coated?'regalia':'cobalt'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.edgeLight=edgeLight
    shader.vertexShader='attribute vec3 finish; attribute float cavity; varying float vis; varying vec3 coat;\n'+shader.vertexShader.replace(
      '#include <color_vertex>', '#include <color_vertex>\ncoat=finish; vis=cavity;')
    shader.fragmentShader='uniform vec3 edgeLight; varying float vis; varying vec3 coat;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 c=diffuseColor.rgb;
        ${enemy?'if (c.b>c.r*1.75 && c.b>c.g*1.23 && c.b>.23 && coat.b<.15) c=vec3(c.b,c.r*.85,c.g*.65);':''}
        diffuseColor.rgb=pow(max(vec3(0.),c),vec3(2.18));
        float occlusion=.27+.73*smoothstep(.05,.97,vis);
        diffuseColor.rgb*=mix(vec3(.92,.96,1.)*occlusion,vec3(1.),.2);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(coat.g*.88,.18,.66);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=coat.r*.78;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=occlusion;
        reflectedLight.indirectSpecular*=.19+.81*occlusion;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (coat.b*6.7+.046);
        float edge=pow(clamp(1.0-dot(normal,normalize(vViewPosition)),0.,1.),3.);
        vec3 eye=normalize(vViewPosition);
        vec3 ray=reflect(-eye,normal);
        float upper=smoothstep(.35,.42,ray.y+.18*ray.x)*(1.-smoothstep(.43,.58,ray.y+.18*ray.x));
        float sheen=pow(max(0.,dot(normal,normalize(eye+vec3(.38,.72,.5)))),86.);
        totalEmissiveRadiance += vec3(.84,.92,1.)*(upper*.077+.19*sheen)*occlusion;
        float side=pow(max(0.,dot(normal,normalize(vec3(.6,.58,-.51)))),4.);
        float bounced=pow(max(0.,-normal.y),2.)*edgeLight.z;
        float lacquer=smoothstep(.16,.58,c.b)*(1.-smoothstep(.12,.46,c.r));
        float ridge=pow(max(0.,dot(normal,normalize(vec3(-.52,.72,-.29)))),3.);
        vec3 wash=mix(vec3(.17,.61,1.),vec3(.95,.42,.18),edgeLight.y);
        totalEmissiveRadiance += (.39*side*vec3(.69,.85,1.)+vec3(.083,.163,.28)*edge
          +edgeLight.x*(vec3(.20,.48,.78)*ridge*(.28+lacquer)+.47*lacquer*diffuseColor.rgb)
          +wash*bounced*(diffuseColor.rgb*.58+.21))*occlusion;`)
    if(coated)integrateExhibit(shader,mat.userData.paintHero)
  }
  return mat
}

export function suit(asset,enemy=false,options=null){
  const mat=enamel(enemy,!enemy&&asset.hasFinish)
  const initialLod=options?.coarseMobile&&asset.lod[1]?asset.lod[1]:asset.lod[0]
  const mesh=new T.SkinnedMesh(initialLod,mat)
  const root=new T.Group()
  const bones=[], byName={}
  const {poses,links}=asset
  for (const [i,[name,parent]] of links.entries()) {
    const bone=new T.Bone()
    bone.name=name
    byName[name]=bone
    bones.push(bone)
    const base=(poses.bind||poses.rest)[i]
    bone.position.copy(base.p)
    bone.quaternion.copy(base.q)
    bone.scale.copy(base.s)
    ;(parent<0?mesh:bones[parent]).add(bone)
  }
  mesh.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  mesh.frustumCulled=false
  setSortBounds(mesh)
  mesh.userData.reflectionGeometry=asset.lod[2]??asset.lod[1]
  // Render shadows with the compact lod[2] index buffer (13K tris vs 254K hero /
  // 63.5K close rival) using the exact same skeleton & vertex buffers.
  const shadowIndex=mesh.userData.reflectionGeometry?.index??null
  if(shadowIndex){
    let savedIndex=null
    mesh.onBeforeShadow=()=>{
      const cur=mesh.geometry?.index
      if(cur&&cur.count>shadowIndex.count){
        savedIndex=cur
        mesh.geometry.index=shadowIndex
      }
    }
    mesh.onAfterShadow=()=>{
      if(savedIndex){
        mesh.geometry.index=savedIndex
        savedIndex=null
      }
    }
  }
  mesh.castShadow=true
  mesh.receiveShadow=true
  const scale=3.22/(asset.top-asset.bottom)
  mesh.scale.setScalar(scale)
  mesh.position.y=-asset.bottom*scale
  root.add(mesh)
  function pose(i,name,weight=1){
    const b=bones[i],value=(poses[name]||poses.rest)[i]
    b.position.lerp(value.p,weight)
    b.quaternion.slerp(value.q,weight)
    b.scale.lerp(value.s,weight)
  }
  const anchors=effectSockets(byName)
  const shields=[]
  const guard=byName['Halo.L'] && byName['Halo.R'] ? irises({nodes:byName},(...args)=>{
    const result=layer(...args)
    result.item.layers.set(0)
    result.item.renderOrder=26
    result.item.userData.noReflection=true
    result.item.material.side=T.DoubleSide
    shields.push(result.item)
    return result
  }) : null
  function dispose(){
    for(const shield of shields){shield.geometry.dispose();shield.material.dispose()}
    root.removeFromParent()
    mesh.skeleton.dispose()
    mat.dispose()
  }
  return {root,mesh,bones,byName,anchors,pose,mat,guard,dispose}
}

// The two original pilots carry exact effect markers in their own units.
// An omitted marker should fall back to the game's local launch pattern,
// never to offsets measured on the Studio body.
export function effectSockets(byName){
  const authored=!!(byName.Kite||byName.Breaker)
  const anchors={}
  for(const side of ['L','R']){
    const sign=side==='L'?1:-1
    const create=(tag,key,x=0,y=0,z=0)=>{
      if(!byName[key])return
      const anchor=new T.Object3D()
      anchor.position.set(x,y,z)
      byName[key].add(anchor)
      anchors[tag+side]=anchor
    }
    if(byName['Muzzle.'+side])create('gun','Muzzle.'+side)
    else if(byName['Slide.'+side])create('gun','Slide.'+side,0,.761,.033)
    else create('gun','Set.'+side,0,3.29,-.29)
    if(authored)create('rail','Rail.'+side)
    else create('rail','Offset.'+side,0,-1.186-silhouette.pendantExtension,silhouette.pendantFace)
    create('shield','Halo.'+side)
    create('edge','Halo.'+side,.99,.021,.02)
    if(authored&&byName['Blade.'+side]&&byName['Saber.'+side]){
      create('blade','Blade.'+side)
      create('tip','Saber.'+side)
    }else{
      create('blade','Bloom.'+side)
      create('tip','Bloom.'+side,0,3.12)
    }
    for(let i=0;i<4;i++){
      if(authored){create('plume'+i,'Port'+i+'.'+side);continue}
      const across=sign*fan.flank[i]*fan.width[i]
      const lip=across*((fan.profile.tip+fan.profile.outside)*.5-fan.offset)
      create('plume'+i,'Plume'+i+'.'+side,lip,fan.length[i]-fan.socket)
    }
    if(byName['Jet.'+side])create('jet','Jet.'+side)
    else if(sign<0)create('jet','Backpack',0,.2,-2.04)
    else create('jet','Backpack',0,-.485,-1.96)
    if(byName['Saber.'+side])create('saber','Saber.'+side)
    else create('saber','Bloom.'+side,0,3.54,0)
    if(byName['Wing.'+side])create('wing','Wing.'+side)
    else create('wing','Fan0.'+side,-sign*.458,4.957,.0047)
  }
  if(authored&&byName.Core){
    byName.Core.add(anchors.chest=new T.Object3D())
  }else if(byName['ZGMF-X20A']){
    const tip=anchors.chest=new T.Object3D()
    tip.position.set(0,-.413,1.18)
    byName['ZGMF-X20A'].add(tip)
  }
  return anchors
}
