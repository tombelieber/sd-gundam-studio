import { BufferAttribute, BufferGeometry, Mesh, Quaternion, Vector3, Vector4 } from 'three'
import { landmarks } from './landmarks.mjs'
import { orientation } from './lm-survey.mjs'
import { compressBay } from './demolition-effects-slab.mjs'
import { surveyDistrictOf, surveyLandmarkOf } from './survey-registry.mjs'
import { pageSize } from './survey-pages.mjs'

// Landmark profiles are labelled by surfaceClass in their district mesh.
// Normal Hong Kong buildings extract a zero-copy index-only BufferGeometry
// directly from their containing resident district mesh, sharing all vertex
// buffers and the district atlas texture (0 extra VRAM). Up to 12 concurrent
// collapsing towers (including multi-bay wide structures & partial wings)
// render with real photogrammetry via 3D sub-bay matching and AABB clipping.
const profiles = [null,['ifc',2,6],['icc',8,10],['bank',10,9]]
const upAxis=new Vector3(0,1,0)
const profileMeta=profiles.map(entry=>{
  if(!entry) return null
  const [key,districtId,kind]=entry
  const site=landmarks.find(s=>s.key===key)
  const {cos,sin}=orientation(site)
  return {
    districtId,kind,site,
    bearing:new Quaternion().setFromAxisAngle(upAxis,-Math.atan2(sin,cos))
  }
})
const limit=32
const maxSlots=12
const maxCache=24
const maxGroups=64
const BAY_VEC4_OFFSET=maxSlots*limit*4
const BAY_FLOAT_OFFSET=BAY_VEC4_OFFSET*4
const TOTAL_STORAGE_VEC4=maxSlots*limit*5
const TOTAL_STORAGE_FLOATS=TOTAL_STORAGE_VEC4*4
const footprintPad=.35
const floorPad=.5
const roofPad=3.2

const vertex=/* glsl */`
  uniform vec4 dropPose[128];
  uniform vec4 dropBay[32];
  uniform vec4 dropLimit;
  uniform int dropCount;
  varying vec3 fallState;
  varying vec2 bayOrigin;
  vec3 turnTier(vec4 q,vec3 v) {
    return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);
  }
  ${compressBay}
`
const identify=/* glsl */`
  #include <beginnormal_vertex>
  vec3 restPoint = (modelMatrix * vec4(position,1.)).xyz;
  int band=0;
  int bayIdx=0;
  float bestScore=1e20;
  for(int j=0;j<32;j++) {
    if (j>=dropCount) break;
    float lowY=dropPose[j*4].w;
    float highY=dropPose[j*4+2].x;
    vec4 b=dropBay[j];
    float dy=max(0.,max(lowY-restPoint.y,restPoint.y-highY));
    float dx=max(0.,abs(restPoint.x-b.x)-b.z);
    float dz=max(0.,abs(restPoint.z-b.y)-b.w);
    float score=dy*100.+dx*dx+dz*dz;
    if (score<bestScore) {
      bestScore=score;
      band=j*4;
      bayIdx=j;
    }
  }
  vec4 target=dropPose[band], rotation=dropPose[band+1];
  vec4 section=dropPose[band+2], shape=dropPose[band+3];
  bayOrigin=dropBay[bayIdx].xy;
  objectNormal=turnTier(rotation,objectNormal);
  fallState=vec3(clamp(-section.z,0.,1.),section.w,
    restPoint.y>section.x+.01 && section.x<dropLimit.w-.15 ? 0. : 1.);
`
const position=/* glsl */`
  vec3 arm=vPoint-vec3(bayOrigin.x,section.y,bayOrigin.y);
  vec3 folded=turnTier(rotation,arm*shape.w);
  if(section.z< -1.) folded=compressBay(folded,-1.-section.z,arm/shape.xyz,section.w);
  transformed=(target.xyz+folded-modelMatrix[3].xyz)/modelMatrix[0].x;
  #include <project_vertex>
`
const torn=/* glsl */`
  if(vPoint.y<dropLimit.y || vPoint.y>dropLimit.w || fallState.z<.51) discard;
  float shearEdge=0.;
  if(dropClipMin.w>.5) {
    if(vPoint.x<dropClipMin.x || vPoint.x>dropClipMax.x || vPoint.z<dropClipMin.z || vPoint.z>dropClipMax.z) discard;
    float ex=min(vPoint.x-dropClipMin.x,dropClipMax.x-vPoint.x);
    float ez=min(vPoint.z-dropClipMin.z,dropClipMax.z-vPoint.z);
    shearEdge=1.-smoothstep(0.,.95,min(ex,ez));
  }
  float vertEdge=1.-smoothstep(0.,.85,min(vPoint.y-dropLimit.y,dropLimit.w-vPoint.y));
  float seamMask=max(shearEdge,vertEdge*clamp(fallState.x*2.+fallState.y,0.,1.));
  vec3 cell=floor(vPoint*vec3(1.63,1.22,1.63));
  vec3 noise=fract(cell*vec3(.1031,.1099,.1379));
  noise+=dot(noise,noise.zyx+19.19);
  float paneLoss=fract((noise.x+noise.y)*noise.z);
  float strain=smoothstep(.24,1.,fallState.x);
  float fissure=abs(sin(.91*vPoint.y+2.87*(vPoint.x+.35*vPoint.z)+.21*paneLoss));
  float broken=strain*(.15+.14*(1.-fissure))+fallState.y*.39;
  if(paneLoss<broken*.18 || (fallState.y>.62 && paneLoss<smoothstep(.62,1.,fallState.y))) discard;
  #include <alphatest_fragment>
`

function wrapSharedGeometry(attributes,ids,parts) {
  if(!parts.length) return null
  const g=new BufferGeometry()
  for(const name of Object.keys(attributes)) g.setAttribute(name,attributes[name])
  g.setIndex(new BufferAttribute(new ids.constructor(parts),1))
  return g
}

function disposeSkinGeometry(geometry) {
  if(!geometry) return
  for(const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name)
  geometry.dispose()
}

// Retain the source's interleaved attributes. Only this short index belongs
// to the detached skin. No re-packing, UV projection or texture duplication.
function skinGeometry(source,kind) {
  const {attributes,index}=source.geometry
  const tags=attributes.surfaceClass
  if(!tags || !index) return null
  const ids=index.array, values=tags.data?.array
  const stride=tags.data?.stride??1, offset=tags.offset??0
  const parts=[]
  for(let i=0;i<ids.length;i+=3) {
    if((values ? values[ids[i]*stride+offset] : tags.getX(ids[i]))!==kind) continue
    parts.push(ids[i],ids[i+1],ids[i+2])
  }
  return wrapSharedGeometry(attributes,ids,parts)
}

// Extract a zero-copy index-only skin for any normal Hong Kong building (or
// non-profile surveyed landmark) from its resident district mesh.
function skinGeometryByFootprint(source,grid) {
  const {attributes,index}=source.geometry
  const pos=attributes.position
  if(!pos || !index) return null
  if(source.matrixAutoUpdate) source.updateMatrix()
  const ids=index.array
  const tags=attributes.surfaceClass
  const tagValues=tags?.data?.array
  const tagStride=tags?.data?.stride??1, tagOffset=tags?.offset??0
  const excludeHero=!grid.landmark
  const width=grid.nx*grid.cw, depth=grid.nz*grid.cd
  const minX=grid.left-footprintPad, maxX=grid.left+width+footprintPad
  const minZ=grid.back-footprintPad, maxZ=grid.back+depth+footprintPad
  const minY=grid.ground-floorPad, maxY=grid.ground+grid.ny*grid.ch+roofPad
  const slabs=grid.slabs && grid.slabs.length>1 ? grid.slabs : null
  const m=source.matrix.elements
  const parts=[]

  const posArr=pos.data?.array
  const uniformScale=pos.normalized && posArr instanceof Uint16Array &&
    m[1]===0 && m[2]===0 && m[4]===0 && m[6]===0 && m[8]===0 && m[9]===0 &&
    m[0]>0 && Math.abs(m[0]-m[5])<1e-6 && Math.abs(m[0]-m[10])<1e-6
  if(uniformScale) {
    const scale=m[0], invScale=65535/scale
    const ox=m[12], oy=m[13], oz=m[14]
    const qx0=(minX-ox)*invScale, qx1=(maxX-ox)*invScale
    const qy0=(minY-oy)*invScale, qy1=(maxY-oy)*invScale
    const qz0=(minZ-oz)*invScale, qz1=(maxZ-oz)*invScale
    if(qx1<0 || qx0>65535 || qy1<0 || qy0>65535 || qz1<0 || qz0>65535) return null
    const posStride=pos.data.stride, posOffset=pos.offset
    const pages=source.geometry.userData?.surveyPages
    const numPages=pages ? pages.length/6 : 1
    const scaleOver65535=scale/65535
    for(let p=0;p<numPages;p++) {
      if(pages) {
        const o=p*6
        if(pages[o+3]<qx0 || pages[o]>qx1 ||
           pages[o+4]<qy0 || pages[o+1]>qy1 ||
           pages[o+5]<qz0 || pages[o+2]>qz1) continue
      }
      const start=pages ? p*pageSize : 0
      const end=pages ? Math.min(ids.length,start+pageSize) : ids.length
      for(let i=start;i<end;i+=3) {
        const a=ids[i], b=ids[i+1], c=ids[i+2]
        if(tags) {
          const k=tagValues ? tagValues[a*tagStride+tagOffset] : tags.getX(a)
          if(k===0 || (excludeHero && (k===6 || k===9 || k===10))) continue
        }
        const ka=a*posStride+posOffset, kb=b*posStride+posOffset, kc=c*posStride+posOffset
        const cx=(posArr[ka]+posArr[kb]+posArr[kc])*(1/3)
        if(cx<qx0 || cx>qx1) continue
        const cz=(posArr[ka+2]+posArr[kb+2]+posArr[kc+2])*(1/3)
        if(cz<qz0 || cz>qz1) continue
        const cy=(posArr[ka+1]+posArr[kb+1]+posArr[kc+1])*(1/3)
        if(cy<qy0 || cy>qy1) continue
        if(slabs) {
          const wx=ox+cx*scaleOver65535, wz=oz+cz*scaleOver65535
          let hit=false
          for(let s=0;s<slabs.length;s++) {
            const sl=slabs[s]
            if(Math.abs(wx-sl.x)<=sl.w*.5+footprintPad &&
               Math.abs(wz-sl.z)<=sl.d*.5+footprintPad) {
              hit=true
              break
            }
          }
          if(!hit) continue
        }
        parts.push(a,b,c)
      }
    }
  } else {
    for(let i=0;i<ids.length;i+=3) {
      const a=ids[i], b=ids[i+1], c=ids[i+2]
      if(tags) {
        const k=tagValues ? tagValues[a*tagStride+tagOffset] : tags.getX(a)
        if(k===0 || (excludeHero && (k===6 || k===9 || k===10))) continue
      }
      const px=(pos.getX(a)+pos.getX(b)+pos.getX(c))*(1/3)
      const py=(pos.getY(a)+pos.getY(b)+pos.getY(c))*(1/3)
      const pz=(pos.getZ(a)+pos.getZ(b)+pos.getZ(c))*(1/3)
      const wx=m[0]*px+m[4]*py+m[8]*pz+m[12]
      if(wx<minX || wx>maxX) continue
      const wz=m[2]*px+m[6]*py+m[10]*pz+m[14]
      if(wz<minZ || wz>maxZ) continue
      const wy=m[1]*px+m[5]*py+m[9]*pz+m[13]
      if(wy<minY || wy>maxY) continue
      if(slabs) {
        let hit=false
        for(let s=0;s<slabs.length;s++) {
          const sl=slabs[s]
          if(Math.abs(wx-sl.x)<=sl.w*.5+footprintPad &&
             Math.abs(wz-sl.z)<=sl.d*.5+footprintPad) {
            hit=true
            break
          }
        }
        if(!hit) continue
      }
      parts.push(a,b,c)
    }
  }
  return wrapSharedGeometry(attributes,ids,parts)
}

function sortAscending(indices,count,data) {
  // Sort by ascending rest elevation so ring-buffer wrap preserves the survey skin.
  for(let j=1;j<count;j++) {
    const idx=indices[j], low=data[idx*16+13]
    let k=j-1
    while(k>=0 && data[indices[k]*16+13]>low) {
      indices[k+1]=indices[k]
      k--
    }
    indices[k+1]=idx
  }
  for(let j=1;j<count;j++) {
    if(data[indices[j]*16+13]<=data[indices[j-1]*16+13]) return false
  }
  return true
}

function sortBays(indices,count,data) {
  // Stable sort by ascending rest elevation (allows equal-height multi-bay
  // sub-sections on wide buildings so real photogrammetry never swaps to boxes).
  for(let j=1;j<count;j++) {
    const idx=indices[j], low=data[idx*16+13]
    let k=j-1
    while(k>=0 && data[indices[k]*16+13]>low) {
      indices[k+1]=indices[k]
      k--
    }
    indices[k+1]=idx
  }
  return count>0
}

export function fallingSurvey(scene,light,sources) {
  const allFrames=new Float32Array(TOTAL_STORAGE_FLOATS)
  let sharedDropStorage=null, protoPaint=null
  const slots=Array.from({length:maxSlots},(_,index)=>{
    const frames=allFrames.subarray(index*limit*16,(index+1)*limit*16)
    const bays=allFrames.subarray(BAY_FLOAT_OFFSET+index*limit*4,BAY_FLOAT_OFFSET+(index+1)*limit*4)
    return {
      index,
      frames,
      bays,
      dropPose:{value:frames},
      dropBay:{value:bays},
      dropLimit:{value:new Vector4()},
      dropClipMin:{value:new Vector4()},
      dropClipMax:{value:new Vector4()},
      dropCount:{value:0},
      paint:null,
      mesh:null,
      source:null,
      districtId:0,
      cacheKey:0,
      buildingKey:0
    }
  })
  const groups=Array.from({length:maxGroups},()=>({
    key:0,buildingId:0,profile:0,grid:null,full:false,
    count:0,indices:new Uint8Array(limit),overflow:false,slot:-1
  }))
  const legacyOrder=new Uint8Array(limit)
  const slotUsed=new Uint8Array(maxSlots)
  let covered=new Uint8Array(128)
  const cache=new Map()
  const placeholderGeometry=new BufferGeometry()
  let placeholderMap=null, hideDirty=false
  const turn=new Quaternion(), bearing=new Quaternion()

  function defineWebGpuDropProps(mat,slot) {
    Object.defineProperties(mat,{
      dropBase:{value:slot.index*limit*4,writable:true,configurable:true,enumerable:false},
      dropBayBase:{value:BAY_VEC4_OFFSET+slot.index*limit,writable:true,configurable:true,enumerable:false},
      dropLimit:{value:slot.dropLimit.value,writable:true,configurable:true,enumerable:false},
      dropClipMin:{value:slot.dropClipMin.value,writable:true,configurable:true,enumerable:false},
      dropClipMax:{value:slot.dropClipMax.value,writable:true,configurable:true,enumerable:false},
      dropCount:{value:slot.dropCount.value,writable:true,configurable:true,enumerable:false}
    })
  }

  function cloneWebGpuPaint(proto,slot,map) {
    const saved=proto.userData
    proto.userData={}
    let paint
    try {
      paint=proto.clone()
    } finally {
      proto.userData=saved
    }
    paint.map=map
    paint.customProgramCacheKey=proto.customProgramCacheKey
    paint.positionNode=proto.positionNode
    paint.normalNode=proto.normalNode
    paint.colorNode=proto.colorNode
    paint.emissiveNode=proto.emissiveNode
    if(proto.opacityNode!==undefined) paint.opacityNode=proto.opacityNode
    if(proto.alphaTestNode!==undefined) paint.alphaTestNode=proto.alphaTestNode
    paint.alphaTest=proto.alphaTest
    paint.side=proto.side
    paint.fog=proto.fog
    defineWebGpuDropProps(paint,slot)
    paint.userData={
      ...saved,
      uniforms:{...(saved?.uniforms||{}),dropPose:slot.dropPose,dropBay:slot.dropBay,dropLimit:slot.dropLimit,dropClipMin:slot.dropClipMin,dropClipMax:slot.dropClipMax,dropCount:slot.dropCount}
    }
    slot._wgFramesStorage=sharedDropStorage
    slot.paint=paint
    return paint
  }

  function createPaint(slot,map) {
    const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
    if (rt && protoPaint) {
      return cloneWebGpuPaint(protoPaint,slot,map)
    }
    const paint=light.material(map)
    if (rt) {
      const { TSL } = rt
      const prevKey = paint.customProgramCacheKey?.() ?? ''
      paint.customProgramCacheKey = () => prevKey + '|released'
      // All 12 collapse slots share ONE compiled WGSL pipeline via customProgramCacheKey,
      // slicing a single shared StorageBufferAttribute by non-enumerable per-material
      // dropBase/dropBayBase/dropLimit/dropClipMin/dropClipMax/dropCount.
      if (!sharedDropStorage) sharedDropStorage = new rt.WebGPU.StorageBufferAttribute(allFrames, 4)
      slot._wgFramesStorage = sharedDropStorage
      defineWebGpuDropProps(paint,slot)
      const uDropPose = TSL.storage(sharedDropStorage, 'vec4', TOTAL_STORAGE_VEC4).toReadOnly()
      const uDropBase = TSL.materialReference('dropBase', 'int')
      const uDropBayBase = TSL.materialReference('dropBayBase', 'int')
      const uDropLimit = TSL.materialReference('dropLimit', 'vec4')
      const uDropClipMin = TSL.materialReference('dropClipMin', 'vec4')
      const uDropClipMax = TSL.materialReference('dropClipMax', 'vec4')
      const uDropCount = TSL.materialReference('dropCount', 'float')
      const turnTier = (q, v) => v.add(TSL.cross(q.xyz, TSL.cross(q.xyz, v).add(v.mul(q.w))).mul(2.0))
      const compressBayNode = (rigidOffset, clearance, localUV, t) => {
        const u = TSL.clamp(t, 0, 1)
        const c = TSL.max(clearance, 1e-4)
        const h = TSL.max(rigidOffset.y.add(c), 0)
        const front = c.mul(2.48).mul(u).mul(TSL.float(1.6).sub(u.mul(u.mul(0.4).add(0.2))))
        const comp = TSL.mix(0.16, 0.06, u)
        const drop = TSL.float(1).sub(comp).mul(TSL.min(h, front))
        const cAmt = TSL.smoothstep(0, c.mul(0.35), front.sub(h))
        const anchor = TSL.smoothstep(0, c.mul(0.15), h)
        const fold = TSL.sin(localUV.y.mul(18.85).add(localUV.x.mul(3.14)))
        const dir = rigidOffset.xz.div(TSL.max(TSL.length(rigidOffset.xz), c.mul(0.25)))
        const splay = dir.mul(cAmt.mul(anchor).mul(fold.mul(0.035).add(0.045)).mul(c))
        return TSL.vec3(rigidOffset.x.add(splay.x), TSL.max(c.negate(), rigidOffset.y.sub(drop)), rigidOffset.z.add(splay.y))
      }
      const vPoint = TSL.modelWorldMatrix.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz.toVarying('vSfPoint')
      const vFallState = TSL.varyingProperty('vec3', 'vSfState')
      const vFallRot = TSL.varyingProperty('vec4', 'vSfRot')
      paint.positionNode = TSL.Fn(() => {
        const rest = TSL.modelWorldMatrix.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz
        const band = TSL.int(0).toVar()
        const bayIdx = TSL.int(0).toVar()
        const bestScore = TSL.float(1e20).toVar()
        TSL.Loop({ start: 0, end: limit, type: 'int', condition: '<' }, ({ i }) => {
          TSL.If(TSL.float(i).lessThan(uDropCount), () => {
            const pRow = uDropPose.element(uDropBase.add(i.mul(4)))
            const sRow = uDropPose.element(uDropBase.add(i.mul(4)).add(2))
            const bRow = uDropPose.element(uDropBayBase.add(i))
            const dy = TSL.max(0.0, TSL.max(pRow.w.sub(rest.y), rest.y.sub(sRow.x)))
            const dx = TSL.max(0.0, TSL.abs(rest.x.sub(bRow.x)).sub(bRow.z))
            const dz = TSL.max(0.0, TSL.abs(rest.z.sub(bRow.y)).sub(bRow.w))
            const score = dy.mul(100.0).add(dx.mul(dx)).add(dz.mul(dz))
            TSL.If(score.lessThan(bestScore), () => {
              bestScore.assign(score)
              band.assign(i.mul(4))
              bayIdx.assign(i)
            })
          })
        })
        const baseBand = uDropBase.add(band)
        const target = uDropPose.element(baseBand)
        const rotation = uDropPose.element(baseBand.add(1))
        const section = uDropPose.element(baseBand.add(2))
        const shape = uDropPose.element(baseBand.add(3))
        const bay = uDropPose.element(uDropBayBase.add(bayIdx))
        vFallRot.assign(rotation)
        vFallState.assign(TSL.vec3(TSL.clamp(section.z.negate(), 0, 1), section.w, TSL.select(rest.y.greaterThan(section.x.add(0.01)).and(section.x.lessThan(uDropLimit.w.sub(0.15))), 0.0, 1.0)))
        const arm = rest.sub(TSL.vec3(bay.x, section.y, bay.y))
        const folded = turnTier(rotation, arm.mul(shape.w)).toVar()
        TSL.If(section.z.lessThan(-1.0), () => {
          folded.assign(compressBayNode(folded, TSL.float(-1.0).sub(section.z), arm.div(TSL.max(shape.xyz, TSL.vec3(1e-4))), section.w))
        })
        const mPos = TSL.modelWorldMatrix.element(3).xyz
        const mScale = TSL.max(TSL.modelWorldMatrix.element(0).x, 1e-4)
        return target.xyz.add(folded).sub(mPos).div(mScale)
      })()
      const vm3 = TSL.mat3(TSL.modelViewMatrix.element(0).xyz, TSL.modelViewMatrix.element(1).xyz, TSL.modelViewMatrix.element(2).xyz)
      paint.normalNode = TSL.normalize(vm3.mul(turnTier(vFallRot, TSL.normalGeometry)))
      const baseColor = paint.colorNode || TSL.materialReference('map', 'texture')
      const baseEm = paint.emissiveNode || TSL.vec3(0)
      const SfOut = TSL.struct({ col: 'vec4', dim: 'float' })
      const sfEval = TSL.Fn(() => {
        const c = TSL.vec4(baseColor).toVar()
        TSL.If(vPoint.y.lessThan(uDropLimit.y).or(vPoint.y.greaterThan(uDropLimit.w)).or(vFallState.z.lessThan(0.51)), () => { TSL.Discard() })
        const shearEdge = TSL.float(0.0).toVar()
        TSL.If(uDropClipMin.w.greaterThan(0.5), () => {
          TSL.If(
            vPoint.x.lessThan(uDropClipMin.x).or(vPoint.x.greaterThan(uDropClipMax.x))
              .or(vPoint.z.lessThan(uDropClipMin.z)).or(vPoint.z.greaterThan(uDropClipMax.z)),
            () => { TSL.Discard() }
          )
          const ex = TSL.min(vPoint.x.sub(uDropClipMin.x), uDropClipMax.x.sub(vPoint.x))
          const ez = TSL.min(vPoint.z.sub(uDropClipMin.z), uDropClipMax.z.sub(vPoint.z))
          shearEdge.assign(TSL.float(1.0).sub(TSL.smoothstep(0.0, 0.95, TSL.min(ex, ez))))
        })
        const vertEdge = TSL.float(1.0).sub(TSL.smoothstep(0.0, 0.85, TSL.min(vPoint.y.sub(uDropLimit.y), uDropLimit.w.sub(vPoint.y))))
        const seamMask = TSL.max(shearEdge, vertEdge.mul(TSL.clamp(vFallState.x.mul(2.0).add(vFallState.y), 0.0, 1.0)))
        const cell = TSL.floor(vPoint.mul(TSL.vec3(1.63, 1.22, 1.63)))
        const noise = TSL.fract(cell.mul(TSL.vec3(0.1031, 0.1099, 0.1379))).toVar()
        noise.addAssign(TSL.dot(noise, noise.zyx.add(19.19)))
        const paneLoss = TSL.fract(noise.x.add(noise.y).mul(noise.z))
        const strain = TSL.smoothstep(0.24, 1.0, vFallState.x)
        const fissure = TSL.abs(TSL.sin(vPoint.y.mul(0.91).add(vPoint.x.add(vPoint.z.mul(0.35)).mul(2.87)).add(paneLoss.mul(0.21))))
        const broken = strain.mul(TSL.float(0.15).add(TSL.float(1).sub(fissure).mul(0.14))).add(vFallState.y.mul(0.39))
        TSL.If(paneLoss.lessThan(broken.mul(0.18)).or(vFallState.y.greaterThan(0.62).and(paneLoss.lessThan(TSL.smoothstep(0.62, 1.0, vFallState.y)))), () => { TSL.Discard() })
        const slabBand = TSL.step(TSL.fract(vPoint.y.mul(0.85)), 0.18)
        const rawEdge = TSL.mix(TSL.vec3(0.06, 0.055, 0.05), TSL.vec3(0.34, 0.31, 0.27), slabBand)
        const dim = TSL.float(1).sub(TSL.smoothstep(0.0, broken.add(0.045), TSL.max(0.0, broken.mul(1.4).sub(paneLoss))).mul(0.93))
          .mul(TSL.float(1).sub(strain.mul(0.29)).sub(vFallState.y.mul(0.47)))
        const shaded = TSL.mix(c.rgb.mul(dim), rawEdge.mul(TSL.float(1).sub(vFallState.y.mul(0.4))), seamMask.mul(0.82))
        return SfOut(TSL.vec4(shaded, c.a), dim)
      })()
      paint.colorNode = sfEval.get('col')
      paint.emissiveNode = TSL.vec3(baseEm).mul(sfEval.get('dim'))
      paint.userData.uniforms = { ...(paint.userData.uniforms || {}), dropPose: slot.dropPose, dropBay: slot.dropBay, dropLimit: slot.dropLimit, dropClipMin: slot.dropClipMin, dropClipMax: slot.dropClipMax, dropCount: slot.dropCount }
      protoPaint = paint
      slot.paint = paint
      return paint
    }
    const compile=paint.onBeforeCompile, key=paint.customProgramCacheKey()
    paint.customProgramCacheKey=()=>key+'|released'
    paint.onBeforeCompile=(shader,renderer)=>{
      compile.call(paint,shader,renderer)
      Object.assign(shader.uniforms,{
        dropPose:slot.dropPose,
        dropBay:slot.dropBay,
        dropLimit:slot.dropLimit,
        dropClipMin:slot.dropClipMin,
        dropClipMax:slot.dropClipMax,
        dropCount:slot.dropCount
      })
      shader.vertexShader=vertex+shader.vertexShader
        .replace('#include <beginnormal_vertex>',identify)
        .replace('#include <project_vertex>',position)
      shader.fragmentShader='uniform vec4 dropLimit,dropClipMin,dropClipMax; varying vec3 fallState;\n'+shader.fragmentShader
        .replace('#include <alphatest_fragment>',torn)
        .replace('#include <opaque_fragment>',`
          float slabBand=step(fract(vPoint.y*.85),.18);
          vec3 rawEdge=mix(vec3(.06,.055,.05),vec3(.34,.31,.27),slabBand);
          outgoingLight*=1.-.93*smoothstep(.0,.045+broken,max(.0,broken*1.4-paneLoss));
          outgoingLight*=1.-.29*strain-.47*fallState.y;
          outgoingLight=mix(outgoingLight,rawEdge*(1.-.4*fallState.y),seamMask*.82);
          #include <opaque_fragment>`)
    }
    slot.paint=paint
    return paint
  }

  function prepare(sample) {
    placeholderMap=sample.material?.map??null
    const paint=createPaint(slots[0],placeholderMap)
    if(globalThis.__ARENA_WEBGPU_RUNTIME__) {
      for(let s=1;s<maxSlots;s++) {
        if(!slots[s].paint) createPaint(slots[s],placeholderMap)
      }
    }
    const sampleMesh=new Mesh(sample.geometry,paint)
    sampleMesh.name='Released survey facade'
    sampleMesh.receiveShadow=true
    sampleMesh.frustumCulled=false
    sample.add(sampleMesh)
  }

  function detachSlot(slot) {
    if(slot.mesh) {
      slot.mesh.visible=false
      slot.mesh.geometry=placeholderGeometry
    }
    if(slot.paint) slot.paint.map=placeholderMap
    slot.source=null
    slot.districtId=0
    slot.cacheKey=0
    slot.buildingKey=0
  }

  function inUseGeometry(geometry) {
    if(!geometry) return false
    for(let s=0;s<maxSlots;s++) {
      if(slots[s].mesh?.geometry===geometry) return true
    }
    return false
  }

  function getCached(cacheKey,districtId,source,kind,grid) {
    const existing=cache.get(cacheKey)
    if(existing) {
      if(existing.source===source) {
        cache.delete(cacheKey)
        cache.set(cacheKey,existing)
        return existing.geometry
      }
      cache.delete(cacheKey)
      for(let s=0;s<maxSlots;s++) {
        if(slots[s].mesh?.geometry===existing.geometry) detachSlot(slots[s])
      }
      disposeSkinGeometry(existing.geometry)
    }
    const geometry=kind ? skinGeometry(source,kind) : skinGeometryByFootprint(source,grid)
    if(cache.size>=maxCache) {
      for(const [oldKey,oldEntry] of cache) {
        if(inUseGeometry(oldEntry.geometry)) continue
        cache.delete(oldKey)
        disposeSkinGeometry(oldEntry.geometry)
        break
      }
    }
    cache.set(cacheKey,{key:cacheKey,districtId,source,geometry})
    return geometry
  }

  function invalidate(staleSource) {
    if(!staleSource) return
    for(let s=0;s<maxSlots;s++) {
      if(slots[s].source===staleSource) detachSlot(slots[s])
    }
    for(const [key,entry] of cache) {
      if(entry.source===staleSource) {
        cache.delete(key)
        disposeSkinGeometry(entry.geometry)
      }
    }
  }

  function sweepStaleSources() {
    for(let s=0;s<maxSlots;s++) {
      const slot=slots[s]
      if(slot.source && sources(slot.districtId)!==slot.source) detachSlot(slot)
    }
    for(const [key,entry] of cache) {
      if(sources(entry.districtId)!==entry.source) {
        cache.delete(key)
        for(let s=0;s<maxSlots;s++) {
          if(slots[s].mesh?.geometry===entry.geometry) detachSlot(slots[s])
        }
        disposeSkinGeometry(entry.geometry)
      }
    }
  }

  function mountSlot(slot,districtId,cacheKey,source,geometry) {
    if(!slot.paint) createPaint(slot,source.material.map)
    slot.paint.map=source.material.map
    slot.paint.dropCount=slot.dropCount.value
    if(!slot.mesh) {
      slot.mesh=new Mesh(geometry,slot.paint)
      slot.mesh.name='Released survey facade'
      slot.mesh.matrixAutoUpdate=false
      slot.mesh.frustumCulled=false
      slot.mesh.receiveShadow=true
      scene.add(slot.mesh)
    } else if(slot.mesh.geometry!==geometry) {
      slot.mesh.geometry=geometry
    }
    if(source.matrixAutoUpdate) source.updateMatrix()
    slot.mesh.matrix.copy(source.matrix)
    slot.mesh.matrixWorldNeedsUpdate=true
    slot.mesh.visible=true
    slot.source=source
    slot.districtId=districtId
    slot.cacheKey=cacheKey
    slot.buildingKey=cacheKey
  }

  function fillFrame(frames,dst,data,src,low,high,w,d) {
    frames[dst]=data[src]
    frames[dst+1]=data[src+1]
    frames[dst+2]=data[src+2]
    frames[dst+3]=low
    turn.fromArray(data,src+4).multiply(bearing).toArray(frames,dst+4)
    frames[dst+8]=high
    frames[dst+9]=(low+high)*.5
    frames[dst+10]=data[src+11]
    frames[dst+11]=data[src+15]
    frames[dst+12]=w
    frames[dst+13]=high-low
    frames[dst+14]=d
    frames[dst+15]=data[src+9]/Math.max(.01,high-low)
  }

  function fillBay(bays,j,rx,rz,hw,hd) {
    const o=j*4
    bays[o]=rx
    bays[o+1]=rz
    bays[o+2]=hw
    bays[o+3]=hd
  }

  function bindProfile(slot,profile,indices,count,data,meta=null) {
    const info=profileMeta[profile]
    if(!info) return false
    const {districtId,kind,site,bearing:profileBearing}=info
    const source=sources(districtId)
    if(!source) return false
    const cacheKey=-profile
    const geometry=getCached(cacheKey,districtId,source,kind,null)
    if(!geometry) return false
    const {x,z,w,d,h}=site
    bearing.copy(profileBearing)
    let minLow=Infinity,maxHigh=-Infinity
    for(let j=0;j<count;j++) {
      const s=indices[j]*16
      if(data[s+13]<minLow) minLow=data[s+13]
      if(data[s+14]>maxHigh) maxHigh=data[s+14]
    }
    slot.dropLimit.value.set(x,minLow*h,z,maxHigh>.999?h+3:maxHigh*h)
    slot.dropClipMin.value.set(-1e9,-1e9,-1e9,0)
    slot.dropClipMax.value.set(1e9,1e9,1e9,0)
    slot.dropCount.value=count
    if (slot.paint) slot.paint.dropCount = count
    for(let j=0;j<count;j++) {
      const idx=indices[j], src=idx*16, dst=j*16, low=data[src+13]*h, high=data[src+14]*h
      const m=meta?.[idx]
      fillFrame(slot.frames,dst,data,src,low,high,w,d)
      fillBay(slot.bays,j,m?.restW>0?m.restX:x,m?.restD>0?m.restZ:z,(m?.restW>0?m.restW:w)*.5,(m?.restD>0?m.restD:d)*.5)
    }
    if (slot._wgFramesStorage) slot._wgFramesStorage.needsUpdate = true
    mountSlot(slot,districtId,cacheKey,source,geometry)
    return true
  }

  function bindGrid(slot,cacheKey,grid,indices,count,data,meta=null,full=true) {
    const districtId=grid.districtId??(grid.landmark?surveyLandmarkOf(grid.landmark.key):surveyDistrictOf(grid.site?.lot))
    if(!districtId) return false
    const source=sources(districtId)
    if(!source) return false
    const geometry=getCached(cacheKey,districtId,source,0,grid)
    if(!geometry) return false
    const lm=grid.landmark
    const gridW=grid.nx*grid.cw, gridD=grid.nz*grid.cd
    const x=lm?lm.x:grid.left+gridW*.5
    const z=lm?lm.z:grid.back+gridD*.5
    const w=lm?lm.w:gridW
    const d=lm?lm.d:gridD
    const ground=grid.ground??0
    const spanH=Math.max(.01,grid.ny*grid.ch)
    const topY=ground+spanH
    if(lm) {
      const {cos,sin}=orientation(lm)
      bearing.setFromAxisAngle(upAxis,-Math.atan2(sin,cos))
    } else {
      bearing.identity()
    }
    let lowFrac=Infinity,topFrac=-Infinity
    for(let j=0;j<count;j++) {
      const s=indices[j]*16
      if(data[s+13]<lowFrac) lowFrac=data[s+13]
      if(data[s+14]>topFrac) topFrac=data[s+14]
    }
    const lowLimit=lowFrac<=.001?ground-floorPad:ground+lowFrac*spanH
    const highLimit=topFrac>.999?topY+roofPad:ground+topFrac*spanH
    slot.dropLimit.value.set(x,lowLimit,z,highLimit)
    let cMinX=Infinity,cMaxX=-Infinity,cMinZ=Infinity,cMaxZ=-Infinity,hasClip=false
    if(!full && meta) {
      for(let j=0;j<count;j++) {
        const m=meta[indices[j]]
        if(m && m.clipMaxX>m.clipMinX && m.clipMaxZ>m.clipMinZ) {
          if(m.clipMinX<cMinX) cMinX=m.clipMinX
          if(m.clipMaxX>cMaxX) cMaxX=m.clipMaxX
          if(m.clipMinZ<cMinZ) cMinZ=m.clipMinZ
          if(m.clipMaxZ>cMaxZ) cMaxZ=m.clipMaxZ
          hasClip=true
        }
      }
    }
    if(hasClip) {
      slot.dropClipMin.value.set(cMinX-footprintPad,lowLimit,cMinZ-footprintPad,1)
      slot.dropClipMax.value.set(cMaxX+footprintPad,highLimit,cMaxZ+footprintPad,0)
    } else {
      slot.dropClipMin.value.set(-1e9,-1e9,-1e9,0)
      slot.dropClipMax.value.set(1e9,1e9,1e9,0)
    }
    slot.dropCount.value=count
    if (slot.paint) slot.paint.dropCount = count
    for(let j=0;j<count;j++) {
      const idx=indices[j], src=idx*16, dst=j*16
      const low=ground+data[src+13]*spanH
      const high=ground+data[src+14]*spanH
      const m=meta?.[idx]
      fillFrame(slot.frames,dst,data,src,low,high,w,d)
      fillBay(slot.bays,j,m?.restW>0?m.restX:x,m?.restD>0?m.restZ:z,(m?.restW>0?m.restW:w)*.5,(m?.restD>0?m.restD:d)*.5)
    }
    if (slot._wgFramesStorage) slot._wgFramesStorage.needsUpdate = true
    mountSlot(slot,districtId,cacheKey,source,geometry)
    return true
  }

  function bindGroup(slot,grp,data,meta) {
    return grp.profile
      ? bindProfile(slot,grp.profile,grp.indices,grp.count,data,meta)
      : bindGrid(slot,grp.key,grp.grid,grp.indices,grp.count,data,meta,grp.full)
  }

  function clearHideAttr(hideAttr) {
    if(!hideAttr || !hideDirty) return
    hideAttr.array.fill(0)
    hideAttr.clearUpdateRanges()
    hideAttr.addUpdateRange(0,hideAttr.count)
    hideAttr.needsUpdate=true
    hideDirty=false
  }

  function clear() {
    for(let s=0;s<maxSlots;s++) {
      if(slots[s].mesh) slots[s].mesh.visible=false
      slots[s].buildingKey=0
    }
  }

  function update({mesh,data,meta}) {
    sweepStaleSources()
    for(let s=0;s<maxSlots;s++) {
      if(slots[s].mesh) slots[s].mesh.visible=false
    }
    const count=mesh.geometry.instanceCount
    const hideAttr=mesh.geometry.attributes?.hide
    if(!count || !slots[0].paint) {
      for(let s=0;s<maxSlots;s++) slots[s].buildingKey=0
      clearHideAttr(hideAttr)
      return
    }
    // Legacy 2-field signature ({ mesh, data } without metadata): preserve exact
    // single-atlas behavior including mixed-collapse fallback.
    if(!meta) {
      for(let s=0;s<maxSlots;s++) slots[s].buildingKey=0
      clearHideAttr(hideAttr)
      const profile=data[12]
      if(count>limit || !profiles[profile]) return
      for(let j=0;j<count;j++) {
        if(data[j*16+12]!==profile) return
        legacyOrder[j]=j
      }
      if(!sortAscending(legacyOrder,count,data)) return
      if(!bindProfile(slots[0],profile,legacyOrder,count,data)) return
      mesh.visible=false
      return
    }

    if(count>covered.length) covered=new Uint8Array(count)
    covered.fill(0,0,count)
    slotUsed.fill(0)

    let groupCount=0
    for(let i=0;i<count;i++) {
      const m=meta[i]
      const profile=data[i*16+12]
      const bId=m?.buildingId??0
      const key=profiles[profile] ? -profile : (bId>0 && m?.grid ? bId : 0)
      if(!key) continue
      let grp=null
      for(let g=0;g<groupCount;g++) {
        if(groups[g].key===key) { grp=groups[g]; break }
      }
      if(!grp) {
        if(groupCount>=groups.length) continue
        grp=groups[groupCount++]
        grp.key=key
        grp.buildingId=bId
        grp.profile=profiles[profile]?profile:0
        grp.grid=m?.grid??null
        grp.full=!!m?.full
        grp.count=0
        grp.overflow=false
        grp.slot=-1
      } else if(!m?.full) {
        grp.full=false
      }
      if(grp.count<limit) grp.indices[grp.count++]=i
      else grp.overflow=true
    }

    // Keep already-bound buildings on their existing slots first (zero flicker).
    for(let g=0;g<groupCount;g++) {
      const grp=groups[g]
      if(grp.overflow || !grp.count || !sortBays(grp.indices,grp.count,data)) {
        grp.count=0
        continue
      }
      for(let s=0;s<maxSlots;s++) {
        if(!slotUsed[s] && slots[s].buildingKey===grp.key) {
          if(bindGroup(slots[s],grp,data,meta)) {
            slotUsed[s]=1
            grp.slot=s
          }
          break
        }
      }
    }

    // Assign newly arriving buildings to free slots (landmarks first, then normal buildings).
    for(let pass=0;pass<2;pass++) {
      for(let g=0;g<groupCount;g++) {
        const grp=groups[g]
        if(!grp.count || grp.slot>=0) continue
        if(pass===0 ? !grp.profile : !!grp.profile) continue
        let free=-1
        for(let s=0;s<maxSlots;s++) {
          if(!slotUsed[s]) { free=s; break }
        }
        if(free<0) break
        if(bindGroup(slots[free],grp,data,meta)) {
          slotUsed[free]=1
          grp.slot=free
        }
      }
    }

    for(let s=0;s<maxSlots;s++) {
      if(!slotUsed[s]) slots[s].buildingKey=0
    }

    let coveredCount=0
    for(let g=0;g<groupCount;g++) {
      const grp=groups[g]
      if(grp.slot<0) continue
      for(let j=0;j<grp.count;j++) {
        covered[grp.indices[j]]=1
        coveredCount++
      }
    }

    if(coveredCount===count) {
      mesh.visible=false
      clearHideAttr(hideAttr)
    } else if(coveredCount===0) {
      mesh.visible=true
      clearHideAttr(hideAttr)
    } else {
      mesh.visible=true
      if(hideAttr) {
        for(let i=0;i<count;i++) hideAttr.array[i]=covered[i]
        hideAttr.clearUpdateRanges()
        hideAttr.addUpdateRange(0,count)
        hideAttr.needsUpdate=true
        hideDirty=true
      } else {
        for(let i=0;i<count;i++) {
          if(covered[i]) {
            const off=i*16
            data[off+8]=0
            data[off+9]=0
            data[off+10]=0
          }
        }
      }
    }
  }

  function dispose() {
    for(let s=0;s<maxSlots;s++) {
      const slot=slots[s]
      if(slot.mesh) {
        slot.mesh.removeFromParent()
        slot.mesh.geometry=placeholderGeometry
        slot.mesh=null
      }
      if(slot.paint) {
        slot.paint.map=placeholderMap
        slot.paint.dispose()
        slot.paint=null
      }
      slot.source=null
      slot.districtId=0
      slot.cacheKey=0
      slot.buildingKey=0
    }
    protoPaint=null
    for(const entry of cache.values()) disposeSkinGeometry(entry.geometry)
    cache.clear()
    placeholderGeometry.dispose()
  }

  return {prepare,update,clear,invalidate,dispose}
}

// Deterministic Q16.16 hinge-topple pose encoder matching Rust `TowerStructureState` (60 B = 15 x i32).
// Writes 16 floats into `out` at `offset` with zero heap allocation and zero NodeMaterial mutation.
const TOWER_Q16_INV = 1 / 65536
export function writeTopplePose(out, offset, tower) {
  const cx = tower.cx ?? 0
  const cy = tower.cy ?? 0
  const cz = tower.cz ?? 0
  const hw = tower.hw ?? 4
  const hd = tower.hd ?? 4
  const h = tower.h ?? 20
  const yaw = tower.toppleYaw ?? 0
  const angle = tower.toppleAngle ?? 0
  const sy = Math.sin(yaw)
  const cyw = Math.cos(yaw)
  // Rotate local +Y toward horizontal fall vector (sy, 0, cyw) by `angle`:
  // hinge axis = (cyw, 0, -sy).
  const half = angle * 0.5
  const sh = Math.sin(half)
  const ch = Math.cos(half)
  const qx = cyw * sh
  const qy = 0
  const qz = -sy * sh
  const qw = ch
  // Mid-height pivot center: base + rotated up * (h * 0.5).
  const st = Math.sin(angle)
  const ct = Math.cos(angle)
  const mid = h * 0.5
  out[offset] = cx + sy * st * mid
  out[offset + 1] = cy + ct * mid
  out[offset + 2] = cz + cyw * st * mid
  out[offset + 3] = Math.max(hw, hd)
  out[offset + 4] = qx
  out[offset + 5] = qy
  out[offset + 6] = qz
  out[offset + 7] = qw
  out[offset + 8] = hw * 2
  out[offset + 9] = h
  out[offset + 10] = hd * 2
  out[offset + 11] = (tower.flags & 4) ? -1 : 0
  out[offset + 12] = 0
  out[offset + 13] = 0
  out[offset + 14] = 1
  out[offset + 15] = Math.min(1, Math.max(0, angle / (Math.PI * 0.5)))
  return out
}

const _tmpTower = {
  towerId: 0, cx: 0, cy: 0, cz: 0, hw: 4, hd: 4, h: 20,
  toppleYaw: 0, toppleAngle: 0, flags: 0
}

// Convert zero-copy WASM Int32Array view (`count * 15` i32s) into instanced tower topple rows.
export function syncWasmTowers(towerI32, count, outData, maxRows = 16) {
  if (!towerI32 || !outData || !(count > 0)) return 0
  let written = 0
  const limitRows = Math.min(count, maxRows)
  for (let i = 0; i < limitRows; i++) {
    const o = i * 15
    if (o + 14 >= towerI32.length) break
    const flags = towerI32[o + 14] & 0xff
    if ((flags & 1) === 0 || (flags & (2 | 4 | 8)) === 0) continue
    _tmpTower.towerId = towerI32[o] >>> 0
    _tmpTower.cx = towerI32[o + 2] * TOWER_Q16_INV
    _tmpTower.cy = towerI32[o + 3] * TOWER_Q16_INV
    _tmpTower.cz = towerI32[o + 4] * TOWER_Q16_INV
    _tmpTower.hw = towerI32[o + 5] * TOWER_Q16_INV
    _tmpTower.hd = towerI32[o + 6] * TOWER_Q16_INV
    _tmpTower.h = towerI32[o + 7] * TOWER_Q16_INV
    _tmpTower.toppleYaw = towerI32[o + 8] * TOWER_Q16_INV
    _tmpTower.toppleAngle = towerI32[o + 9] * TOWER_Q16_INV
    _tmpTower.flags = flags
    writeTopplePose(outData, written * 16, _tmpTower)
    written++
  }
  return written
}
