import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, InterleavedBuffer,
  InterleavedBufferAttribute, Mesh, Vector3
} from 'three'
import { sites } from './skyline-sites.mjs'
import { surveyDistrictOf } from './survey-registry.mjs'
import { Batch, stride } from './skyline-mesh.mjs'
import { buildingLayout } from './skyline-structure-layout.mjs'
import { closeRoof, closeFacades } from './skyline-structure-near.mjs'

const limits=[9216,28672,65536]
const page=128*2*stride
const radii=[14,28,52]
const maxCache=18*1024*1024
const cell=n=>Math.floor(n/26)
const key=(i,j)=>i+j*4096
const byDist=(a,b)=>a.dist-b.dist

// A lot occupies one bucket. Expand lookups by the largest footprint radius,
// then measure the true distance to each wall. Only outward-facing walls and
// accessible roof decks receive fine geometry. Looking around never rebuilds it.
function nearby(survey,hidden) {
  const bins=new Map()
  let margin=0
  for (let id=0; id<survey.length; ++id) {
    const site=survey[id]
    if (site.lot[4]<0 || site.h-site.ground<1.31) continue
    let r2=0
    for (let j=5; j<site.lot.length; j+=2) {
      r2=Math.max(r2,site.lot[j]**2+site.lot[j+1]**2)
    }
    const r=Math.sqrt(r2)*.1
    const k=key(cell(site.x),cell(site.z))
    if (!bins.has(k)) bins.set(k,[])
    bins.get(k).push({site,id,r,district:surveyDistrictOf(site.lot),layout:null})
    margin=Math.max(margin,r)
  }

  const out=[], pool=[]
  let count=0, qx=0, qy=0, qz=0, qRadius=0, qRadius2=0
  function pushItem(keyValue,dist,layout,band,edge,district) {
    let item=pool[count]
    if (!item) {
      item={key:0,dist:0,layout:null,band:null,edge:0,district:0}
      pool[count]=item
    }
    item.key=keyValue
    item.dist=dist
    item.layout=layout
    item.band=band
    item.edge=edge
    item.district=district
    out[count++]=item
  }

  function walls(layout,band,base,district) {
    const {ring,low,high}=band
    const dy=Math.max(qy-high,low-qy,0)
    if (dy>qRadius || high-Math.max(layout.site.ground+2.22,low)<.51) return
    for (let i=0; i<ring.length; ++i) {
      const a=ring[i], b=ring[(i+1)%ring.length]
      const dx=b.x-a.x, dz=b.y-a.y
      const l2=dx*dx+dz*dz
      if (l2<1.25*1.25) continue
      const u=qx-a.x, v=qz-a.y
      if (u*dz-v*dx < -Math.sqrt(l2)*2.1) continue
      const t=Math.max(0,Math.min(1,(u*dx+v*dz)/l2))
      const dist=(u-t*dx)**2+(v-t*dz)**2+dy*dy
      if (dist<qRadius2) pushItem(base+i,dist,layout,band,i,district)
    }
  }

  function query(p,radius) {
    qx=p.x
    qy=p.y
    qz=p.z
    qRadius=radius
    qRadius2=radius*radius
    count=0
    const range=radius+margin
    const j0=cell(qz-range), j1=cell(qz+range)
    const i0=cell(qx-range), i1=cell(qx+range)
    for (let j=j0; j<=j1; ++j) {
      for (let i=i0; i<=i1; ++i) {
        const bin=bins.get(key(i,j))
        if (!bin) continue
        for (let b=0; b<bin.length; ++b) {
          const entry=bin[b]
          const {site,id,r,district}=entry
          if (district && hidden.has(district)) continue
          const dx=site.x-qx, dz=site.z-qz
          const horizontal=dx*dx+dz*dz
          const reach=radius+r
          if (horizontal>reach*reach || site.h<qy-radius) continue
          const layout=entry.layout??(entry.layout=buildingLayout(site))
          const base=id*64
          if (layout.prominent && qy>site.h-3) {
            const dist=horizontal+(site.h-qy)**2
            if (dist<qRadius2) pushItem(base+63,dist,layout,null,0,district)
          }
          walls(layout,layout.base,base,district)
          if (layout.upper) walls(layout,layout.upper,base+24,district)
        }
      }
    }
    out.length=count
    out.sort(byDist)
    return out
  }

  query.clear=()=>{
    out.length=0
    pool.length=0
    for (const bin of bins.values()) {
      for (let i=0; i<bin.length; ++i) bin[i].layout=null
    }
  }
  return query
}

function stream(group,material) {
  // Every detail is a quad. Reuse a fixed index topology across the city.
  const capacity=limits[2]
  const array=new Float32Array(capacity*2*stride)
  const data=new InterleavedBuffer(array,stride).setUsage(DynamicDrawUsage)
  const index=new Uint32Array(capacity*3)
  for (let i=0,j=0; i<index.length; i+=6,j+=4) {
    index[i]=index[i+3]=j
    index[i+1]=j+1
    index[i+2]=index[i+4]=j+2
    index[i+5]=j+3
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new InterleavedBufferAttribute(data,3,0))
  geometry.setAttribute('normal',new InterleavedBufferAttribute(data,3,3))
  geometry.setAttribute('wall',new InterleavedBufferAttribute(data,4,6))
  geometry.setAttribute('finish',new InterleavedBufferAttribute(data,3,10))
  geometry.setIndex(new BufferAttribute(index,1))
  const mesh=new Mesh(geometry,material)
  mesh.frustumCulled=false
  mesh.name='Close architecture'
  mesh.userData.noReflection=true
  group.add(mesh)
  // Keep existing walls in fixed pages as distance ordering changes.
  // Only entering panels and the few pages that fill holes cross the bus.
  const pages=[], live=new Map()
  const keep=new Set(), free=[], slotPool=[], pagePool=[]
  function evictUnused(slots,vertices) {
    if (keep.has(vertices)) return
    for (let s=0; s<slots.length; ++s) {
      const i=slots[s]
      const entry=pages[i]
      if (entry) {
        entry.slots=null
        pagePool.push(entry)
      }
      pages[i]=null
      free.push(i)
    }
    slots.length=0
    slotPool.push(slots)
    live.delete(vertices)
  }
  return {
    write(parts) {
      keep.clear()
      free.length=0
      for (let p=0; p<parts.length; ++p) keep.add(parts[p])
      let changed=false
      live.forEach(evictUnused)
      for (let p=0; p<parts.length; ++p) {
        const vertices=parts[p]
        if (live.has(vertices)) continue
        const slots=slotPool.length?slotPool.pop():[]
        slots.length=0
        live.set(vertices,slots)
        const total=vertices.length
        for (let k=0; k<total; k+=page) {
          const i=free.length?free.pop():pages.length
          const entry=pagePool.length?pagePool.pop():{slots:null,slot:0}
          entry.slots=slots
          entry.slot=slots.length
          pages[i]=entry
          slots.push(i)
          const count=Math.min(page,total-k)
          const dst=i*page
          if (k===0 && count===total) array.set(vertices,dst)
          else {
            for (let m=0; m<count; ++m) array[dst+m]=vertices[k+m]
          }
          if (count<page) array.fill(0,dst+count,dst+page)
          data.addUpdateRange(dst,page)
          changed=true
        }
      }
      for (let f=0; f<free.length; ++f) {
        const i=free[f]
        while (pages.length && !pages[pages.length-1]) pages.pop()
        if (i>=pages.length) continue
        const tail=pages.pop()
        array.copyWithin(i*page,pages.length*page,(pages.length+1)*page)
        pages[i]=tail
        tail.slots[tail.slot]=i
        data.addUpdateRange(i*page,page)
        changed=true
      }
      if (changed) data.needsUpdate=true
      mesh.visible=!!pages.length
      geometry.setDrawRange(0,pages.length*page/(stride*4)*6)
    },
    dispose() {
      live.clear()
      keep.clear()
      pages.length=0
      free.length=0
      slotPool.length=0
      pagePool.length=0
      mesh.removeFromParent()
      geometry.dispose()
    }
  }
}

export function closeStructures(group,material,survey=sites) {
  const hidden=new Set(), districtOf=new WeakMap()
  const query=nearby(survey,hidden)
  const cache=new Map()
  const last=new Vector3()
  const parts=[]
  let resident=0, quality=-1, cursor=0, used=0, gpu=null, queue=[]
  const scratch=new Batch(0,false)
  function generate(item) {
    const {layout,band,edge,key,district}=item
    let vertices=cache.get(key)
    if (vertices) {
      cache.delete(key)
      cache.set(key,vertices)
      return vertices
    }
    scratch.size=0
    const cut=layout.site.ground
    if (band) closeFacades(scratch,layout,band,cut,edge)
    else closeRoof(scratch,layout,cut)
    vertices=scratch.points.slice(0,scratch.size)
    if (district) districtOf.set(vertices,district)
    resident+=vertices.byteLength
    cache.set(key,vertices)
    while (resident>maxCache || cache.size>768) {
      const first=cache.keys().next().value
      resident-=cache.get(first).byteLength
      cache.delete(first)
    }
    return vertices
  }

  return {
    restore(id) {
      // Force structure rebuild when a hidden district proxy returns
      if (hidden.delete(id)) quality = -1
    },
    onReady(id) {
      if (!id || hidden.has(id)) return
      hidden.add(id)
      let n=0
      for (let i=0; i<parts.length; ++i) {
        const vertices=parts[i]
        if (districtOf.get(vertices)!==id) parts[n++]=vertices
      }
      parts.length=n
      gpu?.write(parts)
      quality=-1
    },
    update(camera,q) {
      const p=camera.position
      const changed=q!==quality || p.distanceToSquared(last)>6.25
      if (changed) {
        quality=q
        last.copy(p)
        queue=query(p,radii[q])
        parts.length=0
        cursor=used=0
      } else if (cursor>=queue.length) return
      // Spread a teleport into a dense neighbourhood over a few frames.
      // On normal flight nearly all panels come from the bounded cache.
      const deadline=performance.now()+.89
      const limit=limits[q]*2*stride
      while (cursor<queue.length) {
        const points=generate(queue[cursor++])
        const padded=Math.ceil(points.length/page)*page
        if (used+padded>limit) {
          cursor=queue.length
          break
        }
        if (points.length) parts.push(points)
        used+=padded
        if (performance.now()>deadline) break
      }
      if (!gpu && parts.length) gpu=stream(group,material)
      gpu?.write(parts)
    },
    dispose() {
      gpu?.dispose()
      cache.clear()
      query.clear()
      parts.length=0
      queue=[]
      gpu=null
    }
  }
}
