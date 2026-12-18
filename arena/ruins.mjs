import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, InterleavedBuffer,
  InterleavedBufferAttribute, Mesh, Vector3
} from 'three'
import { chunkById,chunkNeighbor } from './chunk-layout.mjs'
import { cutSurfaces, down, envelope, neighbors } from './ruins-cut.mjs'
import { Masonry, stride } from './ruins-mesh.mjs'
import { detail, hull } from './ruins-structure.mjs'
import { bearingMask,core } from './ruins-core.mjs'
import { rubble } from './ruins-rubble.mjs'
import { ruinMaterial } from './ruins-light.mjs'

// Two surfaces cover the whole active district. Keep the solid inner faces
// visible in reflections; fine wires and individual flakes are camera-only.
function stream(scene,material,fine) {
  const mesh=new Mesh(new BufferGeometry(),material)
  // Keep the position attribute present for the initial compileAsync.
  // Three otherwise compiles a second shader variant on the first hit.
  mesh.geometry.setAttribute('position',new BufferAttribute(new Float32Array(0),3))
  mesh.name=fine?'Fractured edges':'Exposed structure'
  mesh.userData.noReflection=fine
  mesh.castShadow=!fine
  mesh.frustumCulled=false
  mesh.visible=false
  scene.add(mesh)
  let points,resident=new Set()
  const slots=[],page=(fine?128:32)*stride
  const sizeOf=vertices=>Math.ceil(vertices.length/page)*page
  function reserve(n) {
    const size=Math.max(1024,2**Math.ceil(Math.log2(n/stride)))
    const index=new Uint32Array(size/4*6)
    for (let i=0,j=0;i<index.length;i+=6,j+=4) {
      index[i]=index[i+3]=j
      index[i+1]=j+1
      index[i+2]=index[i+4]=j+2
      index[i+5]=j+3
    }
    points=new InterleavedBuffer(new Float32Array(size*stride),stride).setUsage(DynamicDrawUsage)
    mesh.geometry.dispose()
    const geometry=new BufferGeometry()
    geometry.setAttribute('position',new InterleavedBufferAttribute(points,3,0))
    geometry.setAttribute('surface',new InterleavedBufferAttribute(points,4,3))
    geometry.setIndex(new BufferAttribute(index,1))
    mesh.geometry=geometry
    slots.length=0
    resident.clear()
  }
  function draw(parts) {
    // Keep existing pages in place when cells swap distance order. Only new
    // pages and a displaced tail are uploaded, even after a large collapse.
    const n=parts.reduce((total,item)=>total+sizeOf(item),0)
    mesh.visible=n!==0
    if (!n) {
      resident.clear()
      slots.length=0
      mesh.geometry.setDrawRange(0,0)
      return
    }
    if (!points || points.array.length<n) reserve(n)
    const count=n/page,keep=new Set(parts)
    const free=[],moving=[]
    for (let i=0;i<slots.length;i++) {
      if (!keep.has(slots[i].item)) {
        if (i<count) free.push(i)
      } else if (i>=count) moving.push(slots[i])
    }
    for (let i=slots.length;i<count;i++) free.push(i)
    slots.length=count
    for (const item of parts) {
      if (resident.has(item)) continue
      for (let offset=0;offset<item.length;offset+=page) moving.push({item,offset})
    }
    for (const entry of moving) {
      const {item,offset}=entry
      const i=free.pop(),start=i*page
      const size=Math.min(item.length-offset,page)
      points.array.set(item.subarray(offset,offset+size),start)
      if (size<page) points.array.fill(0,start+size,start+page)
      points.addUpdateRange(start,page)
      slots[i]=entry
    }
    if (moving.length) points.needsUpdate=true
    resident=keep
    mesh.geometry.setDrawRange(0,n/(stride*4)*6)
  }
  return {
    draw,sizeOf,
    // Compile the depth variant in the first real shadow pass. Mirrors
    // suppress shadows, so they must not retire this zero-vertex draw.
    prepare() {
      if (points || !mesh.castShadow) return
      mesh.geometry.setDrawRange(0,0)
      mesh.geometry.setAttribute('surface',new BufferAttribute(new Float32Array(0),4))
      mesh.visible=true
      mesh.userData.noReflection=true
      mesh.onAfterRender=()=>{
        mesh.visible=mesh.geometry.drawRange.count>0
        mesh.userData.noReflection=false
        delete mesh.onAfterRender
      }
    },
    shadows(enabled){mesh.castShadow=enabled},
    dispose(){mesh.geometry.dispose();mesh.removeFromParent()}
  }
}

// Immutable damage rows also change on superficial chipping. Rebuild faces
// only for broken cells and their direct neighbours, never on every shot.
function destroyed(rows,previous) {
  const next=new Map(),added=[]
  for (const [id,value] of rows) {
    const old=previous.get(id)
    const cell=old?.cell??chunkById(id)
    if (!cell || value<cell.hp) continue
    next.set(id,old??{cell})
    if (!old) added.push(id)
  }
  if (next.size-added.length!==previous.size) {
    // A replay seek or a replaced arena may also put cells back.
    for (const row of next.values()) row.mask=undefined
  } else {
    if (!added.length) return previous
    for (const id of added) {
      for (let bit=1;bit<=32;bit*=2) {
        const adjacent=previous.get(chunkNeighbor(id,bit))
        if (adjacent) adjacent.mask=undefined
      }
    }
  }
  return next
}

const closeRadius=[23,45,69],maxRadius=[206,325,465]
const coreRadius=[36,48,64],coreRows=[24,48,96],sides=1|2|16|32
const caps=[32_768,49_152,65_536],pieces=[32_768,65_536,131_072]

export function ruins(scene,skyline) {
  const material=ruinMaterial(skyline)
  const shell=stream(scene,material,false),edges=stream(scene,material,true)
  const last=new Vector3(),scratch=new Masonry()
  const cache=new Map()
  let broken=new Map(),rows,quality=2,dirty=true,pending=false
  const queue=[],coarse=[],near=[],cores=[]

  function plan(position,recheck) {
    const items=[],plans=new Map()
    for (const building of broken.values()) {
      const {cell}=building
      const dist=(cell.x-position.x)**2+(cell.y-position.y)**2+(cell.z-position.z)**2
      if (dist>maxRadius[quality]**2) continue
      const mask=building.mask??=neighbors(cell.id,broken)
      if (!mask && !(cell.faces&down)) continue
      items.push({dist,cell,mask})
    }
    items.sort((a,b)=>a.dist-b.dist)
    const keep=new Set()
    for (let i=0;i<Math.min(384,items.length);i++) {
      const {cell,mask,dist}=items[i]
      const prior=cache.get(cell.id)
      const row=prior?.mask===mask?prior:{mask,cell}
      const extra=i<coreRows[quality] && dist<coreRadius[quality]**2 && !!(mask&sides)
      if (extra && (recheck || row.bearing==null)) {
        const bearing=bearingMask(cell.id,mask,broken)
        if (bearing!==row.bearing) {
          row.bearing=bearing
          row.core=null
        }
      }
      if (!extra) row.bearing=row.core=null
      const fine=dist<closeRadius[quality]**2 && i<48
      if (!fine) row.detail=null
      if (row.shape) plans.set(cell.building,row.shape)
      queue.push({row,fine,extra,plans})
      cache.set(cell.id,row)
      keep.add(cell.id)
    }
    for (const id of cache.keys()) if (!keep.has(id)) cache.delete(id)
  }

  function clear() {
    shell.draw([])
    edges.draw([])
    cache.clear()
    broken.clear()
    rows=null
    dirty=true
    near.length=coarse.length=cores.length=queue.length=0
    pending=false
  }

  function update(t,dt,camera,weather,state) {
    const next=state?.damageChunks
    if (!next?.length) {
      if (rows) clear()
      return
    }
    if (next!==rows) {
      const before=broken
      broken=destroyed(next,broken)
      rows=next
      dirty||=broken!==before
    }
    if (!broken.size) {
      if (coarse.length||near.length) clear()
      return
    }
    const u=material.uniforms
    if (weather?.sun) u.sun.value.copy(weather.sun)
    u.climate.value.set(weather?.cloud??0,weather?.night??0,weather?.lightning??0,weather?.wet??0)
    if (dirty || last.distanceToSquared(camera.position)>4) {
      last.copy(camera.position)
      queue.length=0
      plan(last,dirty)
      dirty=false
    } else if (!pending) return

    // Defer only generation. A close, expensive breach must never blink out
    // a cached section farther down the list, even for a single frame.
    const deadline=performance.now()+1.2
    const maxBase=caps[quality]*stride,maxDetail=pieces[quality]*stride
    let coarseCount=0,nearCount=0,defer=false
    coarse.length=near.length=cores.length=0
    pending=false
    for (const {row,fine,extra,plans} of queue) {
      const {cell,mask}=row
      let built=false
      if (!row.base) {
        if (defer) {pending=true;continue}
        built=true
        row.shape=plans.get(cell.building)??envelope(cell)
        plans.set(cell.building,row.shape)
        row.surface=cutSurfaces(cell,mask,row.shape)
        hull(scratch,row.surface)
        rubble(scratch,row.surface,false)
        row.base=scratch.take()
      }
      coarseCount+=shell.sizeOf(row.base)
      if (coarseCount>maxBase) break
      if (row.base.length) coarse.push(row.base)
      if (extra) {
        if (!row.core && !defer) {
          built=true
          core(scratch,row.surface,row.bearing)
          row.core=scratch.take()
        }
        if (!row.core) pending=true
        else if (row.core.length) cores.push(row.core)
      }
      if (fine && nearCount<maxDetail) {
        if (!row.detail) {
          if (defer) {pending=true;continue}
          built=true
          detail(scratch,row.surface)
          rubble(scratch,row.surface,true)
          row.detail=scratch.take()
        }
        nearCount+=edges.sizeOf(row.detail)
        if (nearCount<=maxDetail && row.detail.length) near.push(row.detail)
      }
      if (built && performance.now()>deadline) defer=true
    }
    // Never evict a real cut, floor or ceiling for decorative structure.
    for (const section of cores) {
      coarseCount+=shell.sizeOf(section)
      if (coarseCount>maxBase) break
      coarse.push(section)
    }
    shell.draw(coarse)
    edges.draw(near)
  }

  return {
    update,clear,prepare:shell.prepare,
    setQuality(q){dirty||=q!==quality;quality=q;shell.shadows(q>0)},
    dispose(){
      clear()
      shell.dispose()
      edges.dispose()
      if (!skyline?.patina) material.uniforms.grain.value.dispose()
      material.dispose()
    }
  }
}
