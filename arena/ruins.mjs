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
import { crossSection, lining } from './ruins-section.mjs'
import { damageRow } from './impact-body.mjs'
import { sectionLost } from './impact-support.mjs'

// Two surfaces cover the whole active district. Keep the solid inner faces
// visible in reflections; fine wires and individual flakes are camera-only.
function stream(scene,material,fine) {
  const initBuf=new InterleavedBuffer(new Float32Array(4*stride),stride).setUsage(DynamicDrawUsage)
  const initGeo=new BufferGeometry()
  initGeo.setAttribute('position',new InterleavedBufferAttribute(initBuf,3,0))
  initGeo.setAttribute('surface',new InterleavedBufferAttribute(initBuf,4,3))
  initGeo.setIndex(new BufferAttribute(new Uint32Array([0,1,2,0,2,3]),1))
  initGeo.setDrawRange(0,0)
  const mesh=new Mesh(initGeo,material)
  mesh.name=fine?'Fractured edges':'Exposed structure'
  mesh.userData.noReflection=fine
  mesh.castShadow=!fine
  mesh.frustumCulled=false
  mesh.visible=false
  scene.add(mesh)
  let points,resident=new Set(),nextResident=new Set()
  const slots=[],free=[],moving=[],entryPool=[],page=(fine?128:32)*stride
  const sizeOf=vertices=>Math.ceil(vertices.length/page)*page
  function clearSlots() {
    for (let i=0;i<slots.length;++i) {
      const entry=slots[i]
      if (entry) {
        entry.item=null
        entryPool.push(entry)
      }
    }
    slots.length=0
  }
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
    clearSlots()
    resident.clear()
  }
  function draw(parts) {
    // Keep existing pages in place when cells swap distance order. Only new
    // pages and a displaced tail are uploaded, even after a large collapse.
    let n=0
    for (let p=0;p<parts.length;++p) n+=sizeOf(parts[p])
    mesh.visible=n!==0
    if (!n) {
      resident.clear()
      nextResident.clear()
      clearSlots()
      mesh.geometry.setDrawRange(0,0)
      return
    }
    if (!points || points.array.length<n) reserve(n)
    const count=n/page
    const keep=nextResident
    keep.clear()
    for (let p=0;p<parts.length;++p) keep.add(parts[p])
    free.length=0
    moving.length=0
    for (let i=0;i<slots.length;++i) {
      const entry=slots[i]
      if (!keep.has(entry.item)) {
        slots[i]=null
        entry.item=null
        entryPool.push(entry)
        if (i<count) free.push(i)
      } else if (i>=count) moving.push(entry)
    }
    for (let i=slots.length;i<count;++i) free.push(i)
    slots.length=count
    for (let p=0;p<parts.length;++p) {
      const item=parts[p]
      if (resident.has(item)) continue
      for (let offset=0;offset<item.length;offset+=page) {
        const entry=entryPool.length?entryPool.pop():{item:null,offset:0}
        entry.item=item
        entry.offset=offset
        moving.push(entry)
      }
    }
    const dstArr=points.array
    for (let m=0;m<moving.length;++m) {
      const entry=moving[m]
      const {item,offset}=entry
      const i=free.pop(),start=i*page
      const total=item.length
      const size=Math.min(total-offset,page)
      if (offset===0 && size===total) dstArr.set(item,start)
      else {
        for (let k=0;k<size;++k) dstArr[start+k]=item[offset+k]
      }
      if (size<page) dstArr.fill(0,start+size,start+page)
      points.addUpdateRange(start,page)
      slots[i]=entry
    }
    if (moving.length) points.needsUpdate=true
    nextResident=resident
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
      mesh.visible=true
      mesh.userData.noReflection=true
      mesh.onAfterRender=()=>{
        mesh.visible=mesh.geometry.drawRange.count>0
        mesh.userData.noReflection=false
        delete mesh.onAfterRender
      }
    },
    shadows(enabled){mesh.castShadow=enabled},
    dispose(){
      clearSlots()
      resident.clear()
      nextResident.clear()
      free.length=moving.length=entryPool.length=0
      mesh.geometry.dispose()
      mesh.removeFromParent()
    }
  }
}

// Immutable damage rows also change on superficial chipping. Rebuild faces
// only for broken cells and their direct neighbours, never on every shot.
function destroyed(rows,previous,erased) {
  const next=new Map(),nextErased=new Set(),added=[],changedErased=[]
  let changed=false
  for (const [id,value,list] of rows) {
    const old=previous.get(id)
    const cell=old?.cell??chunkById(id)
    if (!cell || value<cell.hp || cell.kind==='tree') continue
    let effectiveList=list
    if (list && !cell.cover && !cell.staticProp && !cell.dynamic && sectionLost(cell,list)) {
      let cur=chunkNeighbor(id,4)
      while (cur) {
        const curRow=damageRow(rows,cur)
        const curCell=curRow ? chunkById(cur) : null
        if (!curCell || curRow[1]<curCell.hp) break
        if (!curRow[2]) { effectiveList=undefined; break }
        if (!sectionLost(curCell,curRow[2])) break
        cur=chunkNeighbor(cur,4)
      }
    }
    if (old && old.list!==effectiveList) {
      changed=true
      if (Boolean(old.list)!==Boolean(effectiveList)) changedErased.push(id)
    }
    next.set(id,old && old.list===effectiveList ? old : {cell,list:effectiveList})
    if (!effectiveList) nextErased.add(id)
    if (!old) added.push(id)
  }
  if (next.size-added.length!==previous.size) {
    // A replay seek or a replaced arena may also put cells back.
    for (const row of next.values()) row.mask=undefined
  } else {
    if (!added.length && !changed) return {broken:previous,erased}
    for (const id of added) {
      for (let bit=1;bit<=32;bit*=2) {
        const adjacent=next.get(chunkNeighbor(id,bit))
        if (adjacent) adjacent.mask=undefined
      }
    }
    for (const id of changedErased) {
      for (let bit=1;bit<=32;bit*=2) {
        const adjacent=next.get(chunkNeighbor(id,bit))
        if (adjacent) adjacent.mask=undefined
      }
    }
  }
  return {broken:next,erased:nextErased}
}

const closeRadius=[23,45,69],maxRadius=[206,325,465]
const coreRadius=[36,48,64],coreRows=[24,48,96],sides=1|2|16|32
const caps=[32_768,49_152,65_536],pieces=[32_768,65_536,131_072]
const EMPTY=[]
const byDist=(a,b)=>a.dist-b.dist

export function ruins(scene,skyline) {
  const material=ruinMaterial(skyline)
  material.defines=material.defines||{}
  material.defines.BREACH_INTERIOR=1
  scene.userData.breachField?.patch(material,'point')
  const shell=stream(scene,material,false),edges=stream(scene,material,true)
  const last=new Vector3(),scratch=new Masonry()
  const cache=new Map(),plans=new Map(),keep=new Set()
  let broken=new Map(),erased=new Set(),rows,quality=2,dirty=true,pending=false
  const queue=[],coarse=[],near=[],cores=[]
  const planItems=[],itemPool=[],queuePool=[]
  let px=0,py=0,pz=0,maxR2=0,itemCount=0

  function collectBroken(building) {
    const {cell}=building
    const dist=(cell.x-px)**2+(cell.y-py)**2+(cell.z-pz)**2
    if (dist>maxR2) return
    const mask=building.mask??=neighbors(cell.id,building.list?broken:erased)
    if (!mask && !(cell.faces&down)) return
    let item=itemPool[itemCount]
    if (!item) {
      item={dist:0,cell:null,mask:0}
      itemPool[itemCount]=item
    }
    item.dist=dist
    item.cell=cell
    item.list=building.list
    item.mask=mask
    planItems[itemCount++]=item
  }

  function pruneCache(_row,id) {
    if (!keep.has(id)) cache.delete(id)
  }

  function plan(position,recheck) {
    px=position.x
    py=position.y
    pz=position.z
    maxR2=maxRadius[quality]**2
    itemCount=0
    plans.clear()
    broken.forEach(collectBroken)
    planItems.length=itemCount
    planItems.sort(byDist)
    keep.clear()
    const limit=Math.min(384,itemCount)
    const coreLim=coreRows[quality],coreR2=coreRadius[quality]**2,closeR2=closeRadius[quality]**2
    for (let i=0;i<limit;i++) {
      const {cell,mask,dist,list}=planItems[i]
      const prior=cache.get(cell.id)
      const row=prior?.mask===mask && prior.list===list ? prior : {mask,cell,list}
      const extra=!list && i<coreLim && dist<coreR2 && !!(mask&sides)
      if (extra && (recheck || row.bearing==null)) {
        const bearing=bearingMask(cell.id,mask,erased)
        if (bearing!==row.bearing) {
          row.bearing=bearing
          row.core=null
        }
      }
      if (!extra) row.bearing=row.core=null
      const fine=dist<closeR2 && i<48
      if (!fine) row.detail=null
      if (row.shape) plans.set(cell.building,row.shape)
      let entry=queuePool[i]
      if (!entry) {
        entry={row:null,fine:false,extra:false}
        queuePool[i]=entry
      }
      entry.row=row
      entry.fine=fine
      entry.extra=extra
      queue[i]=entry
      cache.set(cell.id,row)
      keep.add(cell.id)
    }
    queue.length=limit
    cache.forEach(pruneCache)
  }

  function clear() {
    shell.draw(EMPTY)
    edges.draw(EMPTY)
    cache.clear()
    broken.clear()
    erased.clear()
    plans.clear()
    keep.clear()
    rows=null
    dirty=true
    near.length=coarse.length=cores.length=queue.length=0
    planItems.length=itemPool.length=queuePool.length=0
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
      const updated=destroyed(next,broken,erased)
      broken=updated.broken
      erased=updated.erased
      rows=next
      dirty||=broken!==before
    }
    if (!broken.size) {
      if (coarse.length||near.length) clear()
      return
    }
    const u=material.uniforms||material.userData?.tslUniforms
    if (u) {
      if (weather?.sun) u.sun.value.copy(weather.sun)
      u.climate.value.set(weather?.cloud??0,weather?.night??0,weather?.lightning??0,weather?.wet??0)
    }
    if (dirty || last.distanceToSquared(camera.position)>4) {
      last.copy(camera.position)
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
    for (let q=0;q<queue.length;++q) {
      const {row,fine,extra}=queue[q]
      const {cell,mask}=row
      let built=false
      if (!row.base) {
        if (defer) {pending=true;continue}
        built=true
        row.shape=plans.get(cell.building)??envelope(cell)
        plans.set(cell.building,row.shape)
        const section=crossSection(cell,row.shape)
        row.section=section || row.shape
        row.surface=cutSurfaces(cell,mask,row.section)
        hull(scratch,row.surface)
        if(row.list) lining(scratch,cell,row.list,row.section,false)
        else rubble(scratch,row.surface,false)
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
          if(row.list) lining(scratch,cell,row.list,row.section,true)
          else {
            detail(scratch,row.surface)
            rubble(scratch,row.surface,true)
          }
          row.detail=scratch.take()
        }
        nearCount+=edges.sizeOf(row.detail)
        if (nearCount<=maxDetail && row.detail.length) near.push(row.detail)
      }
      if (built && performance.now()>deadline) defer=true
    }
    // Never evict a real cut, floor or ceiling for decorative structure.
    for (let c=0;c<cores.length;++c) {
      const section=cores[c]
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
      const u=material.uniforms||material.userData?.tslUniforms
      if (!skyline?.patina) u?.grain?.value?.dispose?.()
      material.dispose()
    }
  }
}
